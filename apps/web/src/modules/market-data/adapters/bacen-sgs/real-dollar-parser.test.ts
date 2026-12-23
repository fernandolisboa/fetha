import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it, vi } from "vitest";

import { fetchRealDollarIndex } from "./fetch";
import { RealDollarIndexParseError, parseRealDollarIndex } from "./real-dollar-parser";

const RECORDED = readFileSync(
  path.join(import.meta.dirname, "fixtures", "sgs-real-dollar-sample.json"),
  "utf8",
);

describe("parseRealDollarIndex", () => {
  it("reads the recorded sample as first-of-month points", () => {
    const points = parseRealDollarIndex(JSON.parse(RECORDED));

    expect(points[0]?.month).toBe("2026-06-01");
    expect(points.at(-1)).toEqual({ month: "2026-09-01", value: "130.47" });
  });

  it.each([
    ["a date past the first of the month", [{ data: "02/09/2026", valor: "130.47" }]],
    ["an impossible month", [{ data: "01/13/2026", valor: "130.47" }]],
    ["a zero value", [{ data: "01/09/2026", valor: "0" }]],
    ["a negative value", [{ data: "01/09/2026", valor: "-1.5" }]],
    ["an empty value", [{ data: "01/09/2026", valor: "" }]],
    ["a value that is text", [{ data: "01/09/2026", valor: "secret provider text" }]],
    ["another shape", { erro: "secret provider text" }],
    ["no point", []],
  ])("refuses %s without quoting the provider", (_, body) => {
    let thrown: unknown;
    try {
      parseRealDollarIndex(body);
    } catch (error) {
      thrown = error;
    }

    expect(thrown).toBeInstanceOf(RealDollarIndexParseError);
    expect((thrown as Error).message).not.toContain("secret");
  });
});

describe("fetchRealDollarIndex", () => {
  it("asks for the whole series since 1999 in one request", async () => {
    const fetchImpl = vi.fn<typeof fetch>(() => Promise.resolve(new Response(RECORDED)));

    await fetchRealDollarIndex("2026-12-23", fetchImpl, 0);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const url = new URL(fetchImpl.mock.calls[0]?.[0] as string);
    expect(url.pathname).toBe("/dados/serie/bcdata.sgs.11753/dados");
    expect(url.searchParams.get("dataInicial")).toBe("01/01/1999");
    expect(url.searchParams.get("dataFinal")).toBe("23/12/2026");
  });
});
