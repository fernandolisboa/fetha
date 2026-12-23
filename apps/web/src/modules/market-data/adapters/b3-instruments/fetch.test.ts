import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { InstrumentsFetchError, fetchInstrumentsRegistry } from "./fetch";

const fixture = readFileSync(
  path.join(import.meta.dirname, "fixtures", "instruments-sample.json"),
  "utf8",
);

function answering(status: number, body: string): typeof fetch {
  return () => Promise.resolve(new Response(body, { status }));
}

describe("fetchInstrumentsRegistry", () => {
  it("posts one InstrumentsEquities export for the session, with a timeout, and parses it", async () => {
    const requests: Array<[RequestInfo | URL, RequestInit | undefined]> = [];
    const fetchImpl: typeof fetch = (input, init) => {
      requests.push([input, init]);
      return Promise.resolve(new Response(fixture));
    };

    const result = await fetchInstrumentsRegistry("2026-09-08", fetchImpl);

    expect(result.series).toHaveLength(13);
    expect(result.skipped).toBe(0);
    expect(requests).toHaveLength(1);
    const [url, init] = requests[0] ?? [];
    expect(url).toBe("https://arquivos.b3.com.br/bdi/table/export");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({ "content-type": "application/json" });
    expect(JSON.parse(init?.body as string)).toEqual({
      Name: "InstrumentsEquities",
      Date: "2026-09-08",
      FinalDate: "2026-09-08",
      ClientId: "",
      Filters: {},
    });
    expect(init?.signal).toBeInstanceOf(AbortSignal);
  });

  it("throws InstrumentsFetchError on a non-ok status", async () => {
    const result = fetchInstrumentsRegistry("2026-09-08", answering(500, ""));
    await expect(result).rejects.toThrow(InstrumentsFetchError);
    await expect(fetchInstrumentsRegistry("2026-09-08", answering(500, ""))).rejects.toMatchObject({
      message: "instruments registry download failed for 2026-09-08",
      status: 500,
    });
  });

  it("throws InstrumentsFetchError on an empty table, a session B3 has not published", async () => {
    const empty = JSON.stringify({ columns: [{ name: "RptDt" }], values: [] });
    const result = fetchInstrumentsRegistry("2026-09-06", answering(200, empty));
    await expect(result).rejects.toThrow(InstrumentsFetchError);
    await expect(fetchInstrumentsRegistry("2026-09-06", answering(200, empty))).rejects.toThrow(
      "instruments registry has no rows for 2026-09-06",
    );
  });

  it("fails with one short error when B3 changes the shape of the cells", async () => {
    const rows = Array.from({ length: 500 }, () => [{ value: "2026-09-08T00:00:00" }]);
    const body = JSON.stringify({ columns: [{ name: "RptDt" }], values: rows });
    const failure = await fetchInstrumentsRegistry("2026-09-08", answering(200, body)).catch(
      (error: unknown) => error,
    );
    expect(String(failure)).toContain("unreadable row");
    expect(String(failure).length).toBeLessThan(500);
  });

  it("fails the whole read when a row is of another session", async () => {
    await expect(fetchInstrumentsRegistry("2026-09-09", answering(200, fixture))).rejects.toThrow(
      InstrumentsFetchError,
    );
  });
});
