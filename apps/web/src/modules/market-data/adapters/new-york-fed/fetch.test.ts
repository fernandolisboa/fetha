import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { EFFR_URL, NewYorkFedFetchError, fetchUsOvernightRate } from "./fetch";

const RECORDED = readFileSync(
  path.join(import.meta.dirname, "fixtures", "effr-last-1.json"),
  "utf8",
);

function answering(...responses: Array<() => Response>) {
  const fetchImpl = vi.fn<typeof fetch>();
  for (const response of responses) {
    fetchImpl.mockImplementationOnce(() => Promise.resolve(response()));
  }
  return fetchImpl;
}

function bodyWith(point: Record<string, unknown>): string {
  return JSON.stringify({
    refRates: [{ effectiveDate: "2026-12-22", type: "EFFR", percentRate: 4.14, ...point }],
  });
}

describe("fetchUsOvernightRate", () => {
  it("reads the recorded answer and stores the rate as a fraction", async () => {
    const fetchImpl = answering(() => new Response(RECORDED));

    await expect(fetchUsOvernightRate(fetchImpl, 0)).resolves.toEqual({
      date: "2026-12-22",
      annualRate: "0.04140000",
    });
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(EFFR_URL);
  });

  it.each([
    ["another rate type", bodyWith({ type: "SOFR" })],
    ["a rate above 50", bodyWith({ percentRate: 50.01 })],
    ["a rate below -5", bodyWith({ percentRate: -5.01 })],
    ["a rate sent as text", bodyWith({ percentRate: "4.14" })],
    ["a number too large to be finite", bodyWith({}).replace("4.14", "1e999")],
    ["a date that is not a date", bodyWith({ effectiveDate: "22/12/2026" })],
    ["no point", JSON.stringify({ refRates: [] })],
    ["a body that is not JSON", "<html>secret provider text</html>"],
  ])("refuses %s without quoting the provider", async (_, body) => {
    const failure = fetchUsOvernightRate(
      answering(() => new Response(body)),
      0,
    );

    await expect(failure).rejects.toBeInstanceOf(NewYorkFedFetchError);
    await expect(failure).rejects.toThrow(
      "New York Fed returned an unexpected response for EFFR (HTTP 200, text/plain)",
    );
  });

  it("retries once after a server error", async () => {
    const fetchImpl = answering(
      () => new Response("", { status: 503 }),
      () => new Response(RECORDED),
    );

    await expect(fetchUsOvernightRate(fetchImpl, 0)).resolves.toMatchObject({
      annualRate: "0.04140000",
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });

  it("does not retry a client error", async () => {
    const fetchImpl = answering(() => new Response("", { status: 404 }));

    await expect(fetchUsOvernightRate(fetchImpl, 0)).rejects.toMatchObject({ status: 404 });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("classifies two network failures", async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.reject(new TypeError("fetch failed")));

    await expect(fetchUsOvernightRate(fetchImpl, 0)).rejects.toThrow(
      "New York Fed request failed for EFFR (network error)",
    );
    expect(fetchImpl).toHaveBeenCalledTimes(2);
  });
});
