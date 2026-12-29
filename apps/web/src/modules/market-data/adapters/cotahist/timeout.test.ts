import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { CotahistFetchError, fetchCotahist } from "./fetch";
import { fetchCashLinesBySession } from "./yearly";

const TIMEOUT_MS = 100;

let server: Server | null = null;

afterEach(async () => {
  server?.closeAllConnections();
  await new Promise<void>((resolve) => {
    if (server)
      server.close(() => {
        resolve();
      });
    else resolve();
  });
  server = null;
});

async function fetchFrom(listener: RequestListener): Promise<typeof fetch> {
  const started = createServer(listener);
  server = started;
  await new Promise<void>((resolve) => started.listen(0, "127.0.0.1", resolve));
  const { port } = started.address() as AddressInfo;
  return (_input, init) => fetch(`http://127.0.0.1:${String(port)}/`, init);
}

const neverAnswers: RequestListener = () => undefined;

const stallsInTheBody: RequestListener = (_request, response) => {
  response.writeHead(200, { "content-type": "application/zip" });
  // A deflate local file header and the first bytes of its data, then silence.
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50, 0);
  header.writeUInt16LE(8, 8);
  response.write(Buffer.concat([header, Buffer.from([0x00, 0x05, 0x00, 0xfa, 0xff, 0x30])]));
};

describe.each([
  ["accepts and never answers", neverAnswers],
  ["sends headers and stalls in the body", stallsInTheBody],
])("a B3 server that %s", (_name, listener) => {
  it("times out the daily file, naming the session", async () => {
    const attempt = fetchCotahist("2026-09-08", await fetchFrom(listener), TIMEOUT_MS);
    await expect(attempt).rejects.toThrow(
      new CotahistFetchError("COTAHIST download for 2026-09-08 timed out"),
    );
  });

  it("times out the yearly file, naming the year", async () => {
    const attempt = fetchCashLinesBySession(
      2025,
      { from: "2025-01-01", to: "2025-12-31" },
      await fetchFrom(listener),
      TIMEOUT_MS,
    );
    await expect(attempt).rejects.toThrow(
      new CotahistFetchError("COTAHIST download for 2025 timed out"),
    );
  });
});

describe("a network failure", () => {
  const refused: typeof fetch = () => Promise.reject(new TypeError("fetch failed: secret detail"));

  it("is named as one, without the raw text", async () => {
    await expect(fetchCotahist("2026-09-08", refused)).rejects.toThrow(
      new CotahistFetchError("COTAHIST download for 2026-09-08 failed with a network error"),
    );
    await expect(
      fetchCashLinesBySession(2025, { from: "2025-01-01", to: "2025-12-31" }, refused),
    ).rejects.toThrow(
      new CotahistFetchError("COTAHIST download for 2025 failed with a network error"),
    );
  });
});
