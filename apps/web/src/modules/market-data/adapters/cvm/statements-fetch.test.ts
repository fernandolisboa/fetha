import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";

import { CvmFetchError } from "./fetch";
import { fetchCompanyStatements, statementsFileUrl } from "./statements-fetch";

const LAST_MODIFIED = "Sun, 29 Nov 2026 11:05:52 GMT";

function fixtureEntries(directory: string): Record<string, Uint8Array> {
  const folder = path.join(import.meta.dirname, "fixtures", "statements", directory);
  return Object.fromEntries(
    readdirSync(folder).map((name) => [
      name,
      new Uint8Array(readFileSync(path.join(folder, name))),
    ]),
  );
}

// Streams the body in small chunks, the way a real download arrives, so a
// line or a deflate block split across chunks is exercised.
function chunkedBody(bytes: Uint8Array, chunkSize = 997): ReadableStream<Uint8Array> {
  let offset = 0;
  return new ReadableStream({
    pull(controller) {
      if (offset >= bytes.byteLength) {
        controller.close();
        return;
      }
      controller.enqueue(bytes.slice(offset, offset + chunkSize));
      offset += chunkSize;
    },
  });
}

interface Recorded {
  fetchImpl: typeof fetch;
  requests: { url: string; ifModifiedSince: string | null }[];
}

function fetchReturning(response: () => Response): Recorded {
  const requests: Recorded["requests"] = [];
  const fetchImpl = ((input: string, init?: RequestInit) => {
    requests.push({
      url: input,
      ifModifiedSince: new Headers(init?.headers).get("if-modified-since"),
    });
    return Promise.resolve(response());
  }) as unknown as typeof fetch;
  return { fetchImpl, requests };
}

function zipResponse(entries: Record<string, Uint8Array>, headers: HeadersInit = {}): Response {
  return new Response(chunkedBody(zipSync(entries)), { status: 200, headers });
}

describe("statementsFileUrl", () => {
  it("points at the yearly DFP and ITR zips", () => {
    expect(statementsFileUrl("itr", 2025)).toBe(
      "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/ITR/DADOS/itr_cia_aberta_2025.zip",
    );
    expect(statementsFileUrl("dfp", 2025)).toBe(
      "https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/DFP/DADOS/dfp_cia_aberta_2025.zip",
    );
  });
});

describe("fetchCompanyStatements", () => {
  it("streams the needed entries out of the zip and keeps its Last-Modified", async () => {
    const { fetchImpl, requests } = fetchReturning(() =>
      zipResponse(
        { ...fixtureEntries("itr-2025"), "itr_cia_aberta_DMPL_con_2025.csv": new Uint8Array(10) },
        { "last-modified": LAST_MODIFIED },
      ),
    );

    const result = await fetchCompanyStatements("itr", 2025, null, fetchImpl);

    expect(requests).toEqual([{ url: statementsFileUrl("itr", 2025), ifModifiedSince: null }]);
    expect(result.status).toBe("read");
    if (result.status !== "read") {
      return;
    }
    expect(result.lastModified).toBe(LAST_MODIFIED);
    expect(result.parsed.statements).toHaveLength(10);
    expect(result.parsed.skipped).toBe(0);
    expect(
      result.parsed.statements.find((statement) => statement.cnpj === "33000167000101")
        ?.companyName,
    ).toBe("PETROLEO BRASILEIRO S.A. PETROBRAS");
  });

  it("asks only for a file newer than the one last read, and reads nothing on 304", async () => {
    const { fetchImpl, requests } = fetchReturning(() => new Response(null, { status: 304 }));

    const result = await fetchCompanyStatements("dfp", 2025, LAST_MODIFIED, fetchImpl);

    expect(result).toEqual({ status: "unchanged" });
    expect(requests[0]?.ifModifiedSince).toBe(LAST_MODIFIED);
  });

  it("discards the body when the server ignores the condition but the file is the same", async () => {
    const { fetchImpl } = fetchReturning(() =>
      zipResponse(fixtureEntries("dfp-2025"), { "last-modified": LAST_MODIFIED }),
    );

    await expect(fetchCompanyStatements("dfp", 2025, LAST_MODIFIED, fetchImpl)).resolves.toEqual({
      status: "unchanged",
    });
  });

  it("reports a year CVM has not generated yet as absent", async () => {
    const { fetchImpl } = fetchReturning(() => new Response("not found", { status: 404 }));

    await expect(fetchCompanyStatements("itr", 2027, null, fetchImpl)).resolves.toEqual({
      status: "absent",
    });
  });

  it("fails on any other error status", async () => {
    const { fetchImpl } = fetchReturning(() => new Response("down", { status: 503 }));

    await expect(fetchCompanyStatements("itr", 2025, null, fetchImpl)).rejects.toMatchObject({
      name: "CvmFetchError",
      status: 503,
    });
  });

  it("refuses a zip whose declared size is over the cap before reading it", async () => {
    const { fetchImpl } = fetchReturning(
      () =>
        new Response(chunkedBody(new Uint8Array(10)), {
          status: 200,
          headers: { "content-length": String(65 * 1024 * 1024) },
        }),
    );

    await expect(fetchCompanyStatements("itr", 2025, null, fetchImpl)).rejects.toThrow(
      CvmFetchError,
    );
  });

  it("stops reading a body that grows past the cap", async () => {
    const megabyte = new Uint8Array(1024 * 1024);
    let sent = 0;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent += 1;
        controller.enqueue(megabyte);
        if (sent > 70) {
          controller.close();
        }
      },
    });
    const { fetchImpl } = fetchReturning(() => new Response(body, { status: 200 }));

    await expect(fetchCompanyStatements("itr", 2025, null, fetchImpl)).rejects.toThrow(/too large/);
    expect(sent).toBeLessThanOrEqual(66);
  });

  it("stops inflating an entry that grows past the cap, whatever its header declares", async () => {
    const index = "itr_cia_aberta_2025.csv";
    const zip = zipSync({ [index]: new Uint8Array(2 * 1024 * 1024).fill(59) });
    // The first local header's uncompressed size (offset 22) understates the
    // entry, so only the count of inflated bytes can catch it.
    new DataView(zip.buffer, zip.byteOffset).setUint32(22, 10, true);
    const { fetchImpl } = fetchReturning(
      () => new Response(chunkedBody(zip, 64 * 1024), { status: 200 }),
    );

    await expect(
      fetchCompanyStatements("itr", 2025, null, fetchImpl, { maxEntryBytes: 1024 * 1024 }),
    ).rejects.toThrow(/too large/);
  });

  it("refuses a zip that repeats a needed entry", async () => {
    const index = "itr_cia_aberta_2025.csv";
    const decoy = "itr_cia_aberta_2025.cs_";
    const entries = fixtureEntries("itr-2025");
    const zip = zipSync({ ...entries, [decoy]: entries[index] ?? new Uint8Array() });
    const decoyBytes = new TextEncoder().encode(decoy);
    for (let offset = 0; offset + decoyBytes.length <= zip.length; offset += 1) {
      if (decoyBytes.every((byte, position) => zip[offset + position] === byte)) {
        zip[offset + decoyBytes.length - 1] = "v".charCodeAt(0);
      }
    }
    const { fetchImpl } = fetchReturning(() => new Response(chunkedBody(zip), { status: 200 }));

    await expect(fetchCompanyStatements("itr", 2025, null, fetchImpl)).rejects.toThrow(
      /repeats entry/,
    );
  });

  it("fails on a zip without the document index", async () => {
    const entries = fixtureEntries("itr-2025");
    delete entries["itr_cia_aberta_2025.csv"];
    const { fetchImpl } = fetchReturning(() => zipResponse(entries));

    await expect(fetchCompanyStatements("itr", 2025, null, fetchImpl)).rejects.toThrow(
      /no document index/,
    );
  });
});
