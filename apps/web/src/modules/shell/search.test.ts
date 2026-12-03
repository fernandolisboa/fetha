import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import { matchExchangeRates } from "@/modules/market-data/client";

import {
  instrumentHref,
  matchForexModule,
  mergeSearchOutcomes,
  optionSeriesHref,
  optionSeriesSummary,
  strategyHref,
  type OptionSeriesSearchHit,
} from "./search";

const series: OptionSeriesSearchHit = {
  ticker: "PETRJ400",
  underlying: "PETR4",
  right: "call",
  strike: "40" as DecimalString,
  expiry: "2026-10-16",
};

const throttled = { status: "error", error: "rate_limited" } as const;

describe("mergeSearchOutcomes", () => {
  it("merges three ok outcomes into one result set", () => {
    const merged = mergeSearchOutcomes({
      instruments: { status: "ok", results: [{ ticker: "PETR4" }] },
      optionSeries: { status: "ok", results: [series] },
      strategies: { status: "ok", results: [{ id: "s1", name: "Estratégia" }] },
    });
    expect(merged).toEqual({
      kind: "ok",
      instruments: [{ ticker: "PETR4" }],
      optionSeries: [series],
      strategies: [{ id: "s1", name: "Estratégia" }],
      throttled: false,
    });
  });

  it("keeps the other results and reports throttled when only the instrument search was throttled", () => {
    const merged = mergeSearchOutcomes({
      instruments: throttled,
      optionSeries: { status: "ok", results: [series] },
      strategies: { status: "ok", results: [{ id: "s1", name: "Estratégia" }] },
    });
    expect(merged).toEqual({
      kind: "ok",
      instruments: [],
      optionSeries: [series],
      strategies: [{ id: "s1", name: "Estratégia" }],
      throttled: true,
    });
  });

  it("keeps the other results and reports throttled when only the series search was throttled", () => {
    const merged = mergeSearchOutcomes({
      instruments: { status: "ok", results: [{ ticker: "PETR4" }] },
      optionSeries: throttled,
      strategies: { status: "ok", results: [] },
    });
    expect(merged).toEqual({
      kind: "ok",
      instruments: [{ ticker: "PETR4" }],
      optionSeries: [],
      strategies: [],
      throttled: true,
    });
  });

  it("keeps the other results and reports throttled when only the strategy search was throttled", () => {
    const merged = mergeSearchOutcomes({
      instruments: { status: "ok", results: [{ ticker: "PETR4" }] },
      optionSeries: { status: "ok", results: [] },
      strategies: throttled,
    });
    expect(merged).toEqual({
      kind: "ok",
      instruments: [{ ticker: "PETR4" }],
      optionSeries: [],
      strategies: [],
      throttled: true,
    });
  });

  it("stays ok when two of the three searches were throttled", () => {
    const merged = mergeSearchOutcomes({
      instruments: throttled,
      optionSeries: { status: "ok", results: [series] },
      strategies: throttled,
    });
    expect(merged).toEqual({
      kind: "ok",
      instruments: [],
      optionSeries: [series],
      strategies: [],
      throttled: true,
    });
  });

  it("is rate_limited when all three searches were throttled", () => {
    const merged = mergeSearchOutcomes({
      instruments: throttled,
      optionSeries: throttled,
      strategies: throttled,
    });
    expect(merged).toEqual({ kind: "rate_limited" });
  });
});

describe("instrumentHref", () => {
  it("builds the instrument page href", () => {
    expect(instrumentHref("PETR4")).toBe("/ativos/PETR4");
  });

  it("encodes characters unsafe in a URL segment", () => {
    expect(instrumentHref("PE R4")).toBe("/ativos/PE%20R4");
  });
});

describe("optionSeriesHref", () => {
  it("builds the option series page href", () => {
    expect(optionSeriesHref("PETRJ400")).toBe("/opcoes/PETRJ400");
  });

  it("encodes characters unsafe in a URL segment", () => {
    expect(optionSeriesHref("PE/RJ 400")).toBe("/opcoes/PE%2FRJ%20400");
  });
});

describe("strategyHref", () => {
  it("builds the strategy page href", () => {
    expect(strategyHref("abc-123")).toBe("/estrategias/abc-123");
  });

  it("encodes characters unsafe in a URL segment", () => {
    expect(strategyHref("id/with slash")).toBe("/estrategias/id%2Fwith%20slash");
  });
});

describe("optionSeriesSummary", () => {
  it("names the underlying, right, strike and expiry in pt-BR", () => {
    expect(optionSeriesSummary(series)).toBe("PETR4 · Call · 40,00 · 16/10/2026");
  });

  it("shows an index option's strike in points, not reais", () => {
    expect(
      optionSeriesSummary({ ...series, underlying: "IBOV", strike: "183000" as DecimalString }),
    ).toBe("IBOV · Call · 183.000,00 · 16/10/2026");
  });

  it("labels a put and keeps the strike's decimals", () => {
    expect(optionSeriesSummary({ ...series, right: "put", strike: "38.47" as DecimalString })).toBe(
      "PETR4 · Put · 38,47 · 16/10/2026",
    );
  });
});

describe("matchForexModule", () => {
  const pairs = ["EURUSD", "USDBRL"];

  it("offers Forex for its names, accent- and case-insensitively, by prefix", () => {
    for (const query of ["forex", "FX", "câmbio", "cambio", "Moedas", "for", "camb"]) {
      expect(matchForexModule(query, pairs)).toEqual([{ href: "/forex" }]);
    }
  });

  it("offers Forex for a six-letter pair in the user's list, with or without the slash", () => {
    expect(matchForexModule("eurusd", pairs)).toEqual([{ href: "/forex" }]);
    expect(matchForexModule("EUR/USD", pairs)).toEqual([{ href: "/forex" }]);
    expect(matchForexModule("gbpusd", pairs)).toEqual([]);
  });

  it("offers nothing for an unrelated, one-letter or blank query", () => {
    expect(matchForexModule("PETR4", pairs)).toEqual([]);
    expect(matchForexModule("f", pairs)).toEqual([]);
    expect(matchForexModule("  ", pairs)).toEqual([]);
  });

  it("shows beside the exchange rates' own match: both for USDBRL, only Câmbio for 'dólar'", () => {
    expect(matchExchangeRates("usdbrl")).toEqual([{ pair: "USDBRL" }]);
    expect(matchForexModule("usdbrl", pairs)).toEqual([{ href: "/forex" }]);
    expect(matchExchangeRates("dólar")).toEqual([{ pair: "USDBRL" }]);
    expect(matchForexModule("dólar", pairs)).toEqual([]);
    expect(matchExchangeRates("câmbio")).toEqual([]);
  });
});
