import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ProventosFetchError, fetchIssuerDistributions, listedSupplementCompanyUrl } from "./fetch";

function readFixture(name: string): string {
  return readFileSync(path.join(import.meta.dirname, "fixtures", name), "utf-8");
}

const petrFixture = readFixture("petr.json");

function fakeFetch(status: number, body: string, contentType?: string): typeof fetch {
  return () =>
    Promise.resolve(
      new Response(body, {
        status,
        headers: contentType === undefined ? {} : { "content-type": contentType },
      }),
    );
}

type Reply = Error | { status: number; body: string };

function scriptedFetch(replies: Reply[]): { fetchImpl: typeof fetch; calls: () => number } {
  let calls = 0;
  const fetchImpl: typeof fetch = () => {
    const reply = replies[Math.min(calls, replies.length - 1)];
    calls += 1;
    if (reply === undefined || reply instanceof Error) {
      return Promise.reject(reply ?? new Error("no scripted reply"));
    }
    return Promise.resolve(new Response(reply.body, { status: reply.status }));
  };
  return { fetchImpl, calls: () => calls };
}

async function rejectionOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error("expected a rejection");
    },
    (error: unknown) => error,
  );
}

describe("listedSupplementCompanyUrl", () => {
  it("builds the GetListedSupplementCompany URL from the base64 of the exact request JSON", () => {
    const expected = Buffer.from(
      JSON.stringify({ issuingCompany: "PETR", language: "pt-br" }),
      "utf8",
    ).toString("base64");
    expect(listedSupplementCompanyUrl("PETR")).toBe(
      `https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/GetListedSupplementCompany/${expected}`,
    );
  });
});

describe("fetchIssuerDistributions", () => {
  it("parses the response through the cash dividends parser", async () => {
    const result = await fetchIssuerDistributions("PETR", fakeFetch(200, petrFixture));
    expect(result.rows.length).toBeGreaterThan(0);
    expect(result.malformed).toBe(0);
  });

  it("throws ProventosFetchError on a non-ok response", async () => {
    await expect(fetchIssuerDistributions("PETR", fakeFetch(503, ""), 0)).rejects.toThrow(
      ProventosFetchError,
    );
  });

  it("throws ProventosFetchError on a non-JSON body", async () => {
    await expect(
      fetchIssuerDistributions("PETR", fakeFetch(200, "<html>nope</html>", "text/html"), 0),
    ).rejects.toThrow(ProventosFetchError);
  });

  it("retries a network failure once and parses the second answer", async () => {
    const { fetchImpl, calls } = scriptedFetch([
      new TypeError("fetch failed"),
      { status: 200, body: petrFixture },
    ]);

    const result = await fetchIssuerDistributions("PETR", fetchImpl, 0);

    expect(result.rows.length).toBeGreaterThan(0);
    expect(calls()).toBe(2);
  });

  it("retries a 5xx once and parses the second answer", async () => {
    const { fetchImpl, calls } = scriptedFetch([
      { status: 503, body: "" },
      { status: 200, body: petrFixture },
    ]);

    const result = await fetchIssuerDistributions("PETR", fetchImpl, 0);

    expect(result.rows.length).toBeGreaterThan(0);
    expect(calls()).toBe(2);
  });

  it("fails as a typed network error after the one retry also fails", async () => {
    const { fetchImpl, calls } = scriptedFetch([new TypeError("fetch failed")]);

    const error = await rejectionOf(fetchIssuerDistributions("PETR", fetchImpl, 0));

    expect(error).toBeInstanceOf(ProventosFetchError);
    expect(calls()).toBe(2);
  });

  it("does not retry an error that is not a network failure", async () => {
    const { fetchImpl, calls } = scriptedFetch([new RangeError("bad input")]);

    await expect(fetchIssuerDistributions("PETR", fetchImpl, 0)).rejects.toThrow(RangeError);
    expect(calls()).toBe(1);
  });

  it("answers an unknown issuer with zero rows, not an error", async () => {
    const result = await fetchIssuerDistributions(
      "ZZZZ",
      fakeFetch(200, '[{"code":"","cashDividends":[]}]'),
    );
    expect(result).toEqual({ rows: [], malformed: 0, skipped: 0 });
  });
});
