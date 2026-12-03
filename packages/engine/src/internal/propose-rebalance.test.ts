import { describe, expect, it } from "vitest";
import type { CostModel } from "@fetha/contracts";
import type { ProposeRebalanceInput, RebalanceAsset, RebalanceProposal, Result } from "../api";
import { centavos, decimalString, quantity } from "../test/support";
import { codeUnitCompare, proposeRebalance } from "./propose-rebalance";

const provenanceBase = {
  engineVersion: "0.1.0",
  pricingModel: "bsm_continuous_yield" as const,
  dataVersion: null,
  datasetNotes: [],
};

const costModel: CostModel = {
  b3FeeRate: decimalString("0.0003"),
  brokerage: { stockPerOrder: centavos(250), optionPerOrder: centavos(250) },
  optionSlippageRate: decimalString("0"),
  incomeTaxRate: decimalString("0.15"),
  monthlyStockSalesExemption: centavos(2_000_000),
};

const freeCostModel: CostModel = {
  ...costModel,
  b3FeeRate: decimalString("0"),
  brokerage: { stockPerOrder: centavos(0), optionPerOrder: centavos(0) },
};

function asset(
  ticker: string,
  held: number,
  price: string,
  targetWeight: string,
  roundLot = 100,
): RebalanceAsset {
  return {
    ticker,
    held,
    price: decimalString(price),
    roundLot: quantity(roundLot),
    targetWeight: decimalString(targetWeight),
  };
}

const referenceInput: ProposeRebalanceInput = {
  assets: [
    asset("ITUB4", 300, "32.50", "0.30"),
    asset("PETR4", 500, "38.00", "0.35"),
    asset("WEGE3", 0, "41.20", "0.30"),
  ],
  cash: centavos(1_000_000),
  cashWeight: decimalString("0.05"),
  policy: {
    band: decimalString("0.05"),
    minimumTrade: centavos(10_000),
    mode: "sell_and_buy",
    lots: "round_lot_and_fractional",
  },
  costModel,
};

function value(result: Result<RebalanceProposal>): RebalanceProposal {
  if (!result.ok) throw new Error(`expected a proposal, got ${JSON.stringify(result.error)}`);
  return result.value;
}

function run(input: ProposeRebalanceInput): RebalanceProposal {
  return value(proposeRebalance(input, provenanceBase));
}

function withPolicy(
  input: ProposeRebalanceInput,
  policy: Partial<ProposeRebalanceInput["policy"]>,
): ProposeRebalanceInput {
  return { ...input, policy: { ...input.policy, ...policy } };
}

function errorOf(input: ProposeRebalanceInput): { path: string; message: string } {
  const result = proposeRebalance(input, provenanceBase);
  if (result.ok || result.error.code !== "invalid_input") {
    throw new Error(`expected invalid_input, got ${JSON.stringify(result)}`);
  }
  return { path: result.error.path, message: result.error.message };
}

describe("proposeRebalance reference fixture (ADR-0086 worked example)", () => {
  const proposal = run(referenceInput);

  it("sells PETR4's excess in a round lot plus the fractional remainder, then buys by largest underweight", () => {
    expect(proposal.trades).toEqual([
      {
        ticker: "PETR4",
        side: "sell",
        market: "round_lot",
        quantity: 100,
        price: "38.00",
        value: 380_000,
        costs: 364,
      },
      {
        ticker: "PETR4",
        side: "sell",
        market: "fractional",
        quantity: 43,
        price: "38.00",
        value: 163_400,
        costs: 299,
      },
      {
        ticker: "WEGE3",
        side: "buy",
        market: "round_lot",
        quantity: 200,
        price: "41.20",
        value: 824_000,
        costs: 497,
      },
      {
        ticker: "WEGE3",
        side: "buy",
        market: "fractional",
        quantity: 82,
        price: "41.20",
        value: 337_840,
        costs: 351,
      },
      {
        ticker: "ITUB4",
        side: "buy",
        market: "fractional",
        quantity: 57,
        price: "32.50",
        value: 185_250,
        costs: 306,
      },
    ]);
  });

  it("reports totals and the cash left", () => {
    expect(proposal.outsideBand).toBe(true);
    expect(proposal.valueBefore).toBe(3_875_000);
    expect(proposal.valueAfter).toBe(3_873_183);
    expect(proposal.costs).toBe(1_817);
    expect(proposal.cash).toEqual({
      targetWeight: "0.050000",
      before: 1_000_000,
      after: 194_493,
      weightBefore: "0.258065",
      weightAfter: "0.050215",
      driftBefore: "0.208065",
      driftAfter: "0.000215",
      outsideBand: true,
    });
  });

  it("reports every asset's weights and drift before and after, sorted by ticker", () => {
    expect(proposal.assets).toEqual([
      {
        ticker: "ITUB4",
        targetWeight: "0.300000",
        heldBefore: 300,
        heldAfter: 357,
        weightBefore: "0.251613",
        weightAfter: "0.299560",
        driftBefore: "-0.048387",
        driftAfter: "-0.000440",
        outsideBand: false,
      },
      {
        ticker: "PETR4",
        targetWeight: "0.350000",
        heldBefore: 500,
        heldAfter: 357,
        weightBefore: "0.490323",
        weightAfter: "0.350255",
        driftBefore: "0.140323",
        driftAfter: "0.000255",
        outsideBand: true,
      },
      {
        ticker: "WEGE3",
        targetWeight: "0.300000",
        heldBefore: 0,
        heldAfter: 282,
        weightBefore: "0.000000",
        weightAfter: "0.299970",
        driftBefore: "-0.300000",
        driftAfter: "-0.000030",
        outsideBand: true,
      },
    ]);
  });

  it("stamps the provenance it was handed", () => {
    expect(proposal.provenance).toEqual({ ...provenanceBase, truncated: [] });
  });
});

describe("proposeRebalance band", () => {
  it("proposes nothing when every asset and cash are within the band", () => {
    const proposal = run(withPolicy(referenceInput, { band: decimalString("0.30") }));
    expect(proposal.outsideBand).toBe(false);
    expect(proposal.trades).toEqual([]);
    expect(proposal.costs).toBe(0);
    expect(proposal.cash.after).toBe(proposal.cash.before);
    expect(proposal.assets.map((line) => line.heldAfter)).toEqual([300, 500, 0]);
    expect(proposal.assets.map((line) => line.weightAfter)).toEqual(
      proposal.assets.map((line) => line.weightBefore),
    );
  });

  it("treats a drift exactly at the band as inside it", () => {
    const proposal = run({
      assets: [asset("BOVA11", 60, "100.00", "0.50", 1)],
      cash: centavos(400_000),
      cashWeight: decimalString("0.50"),
      policy: { ...referenceInput.policy, band: decimalString("0.10") },
      costModel,
    });
    expect(proposal.assets[0]?.driftBefore).toBe("0.100000");
    expect(proposal.outsideBand).toBe(false);
    expect(proposal.trades).toEqual([]);
  });

  it("compares the drift as published, so a drift reported equal to the band is inside it", () => {
    const proposal = run({
      assets: [asset("BOVA11", 1_250_000, "1.00", "0", 1)],
      cash: centavos(2_374_999_900),
      cashWeight: decimalString("1"),
      policy: { ...referenceInput.policy, band: decimalString("0.05") },
      costModel: freeCostModel,
    });
    expect(proposal.assets[0]?.driftBefore).toBe("0.050000");
    expect(proposal.assets[0]?.outsideBand).toBe(false);
    expect(proposal.outsideBand).toBe(false);
    expect(proposal.trades).toEqual([]);
  });

  it("is triggered by cash alone, e.g. after a contribution, and invests it", () => {
    const proposal = run({
      assets: [asset("BOVA11", 50, "100.00", "0.50", 1), asset("IVVB11", 50, "100.00", "0.50", 1)],
      cash: centavos(200_000),
      cashWeight: decimalString("0"),
      policy: { ...referenceInput.policy, band: decimalString("0.10"), mode: "buy_only" },
      costModel: freeCostModel,
    });
    expect(proposal.assets.map((line) => line.outsideBand)).toEqual([false, false]);
    expect(proposal.cash.before).toBe(200_000);
    expect(proposal.cash.outsideBand).toBe(true);
    expect(proposal.outsideBand).toBe(true);
    expect(proposal.trades.map((t) => [t.ticker, t.side, t.market, t.quantity])).toEqual([
      ["BOVA11", "buy", "round_lot", 10],
      ["IVVB11", "buy", "round_lot", 10],
    ]);
    expect(proposal.cash.after).toBe(0);
  });

  it("rebalances every asset to target once triggered, with band 0 as a calendar-only policy", () => {
    const proposal = run({
      assets: [asset("BOVA11", 51, "100.00", "0.50", 1), asset("IVVB11", 49, "100.00", "0.50", 1)],
      cash: centavos(0),
      cashWeight: decimalString("0"),
      policy: { ...referenceInput.policy, band: decimalString("0"), minimumTrade: centavos(0) },
      costModel: freeCostModel,
    });
    expect(proposal.trades.map((t) => [t.ticker, t.side, t.quantity])).toEqual([
      ["BOVA11", "sell", 1],
      ["IVVB11", "buy", 1],
    ]);
    expect(proposal.assets.map((line) => line.driftAfter)).toEqual(["0.000000", "0.000000"]);
  });
});

describe("proposeRebalance modes and lots", () => {
  it("never sells in buy_only and spends only the cash above its own target", () => {
    const proposal = run(withPolicy(referenceInput, { mode: "buy_only" }));
    expect(proposal.trades.every((trade) => trade.side === "buy")).toBe(true);
    expect(proposal.cash.after).toBeGreaterThanOrEqual(193_750);
    expect(proposal.trades.map((t) => [t.ticker, t.market, t.quantity])).toEqual([
      ["WEGE3", "round_lot", 100],
      ["WEGE3", "fractional", 95],
    ]);
    expect(proposal.cash.after).toBe(195_859);
  });

  it("trades whole round lots only under round_lot_only", () => {
    const proposal = run(withPolicy(referenceInput, { lots: "round_lot_only" }));
    expect(proposal.trades.every((trade) => trade.market === "round_lot")).toBe(true);
    expect(proposal.trades.map((t) => [t.ticker, t.side, t.quantity])).toEqual([
      ["PETR4", "sell", 100],
      ["WEGE3", "buy", 200],
    ]);
  });

  it("places a single round-lot trade for an instrument whose round lot is one unit", () => {
    const proposal = run({
      assets: [asset("HGLG11", 0, "160.00", "0.90", 1)],
      cash: centavos(1_000_000),
      cashWeight: decimalString("0.10"),
      policy: referenceInput.policy,
      costModel: freeCostModel,
    });
    expect(proposal.trades).toEqual([
      {
        ticker: "HGLG11",
        side: "buy",
        market: "round_lot",
        quantity: 56,
        price: "160.00",
        value: 896_000,
        costs: 0,
      },
    ]);
  });

  it("sells a whole holding whose target weight is zero, round lots plus the fractional rest", () => {
    const proposal = run({
      assets: [asset("ABEV3", 150, "12.00", "0"), asset("ITUB4", 0, "30.00", "0.90")],
      cash: centavos(0),
      cashWeight: decimalString("0.10"),
      policy: { ...referenceInput.policy, minimumTrade: centavos(0) },
      costModel: freeCostModel,
    });
    expect(proposal.trades.map((t) => [t.ticker, t.side, t.market, t.quantity])).toEqual([
      ["ABEV3", "sell", "round_lot", 100],
      ["ABEV3", "sell", "fractional", 50],
      ["ITUB4", "buy", "fractional", 54],
    ]);
    expect(proposal.assets[0]?.heldAfter).toBe(0);
  });
});

describe("proposeRebalance cash, costs and minimum trade", () => {
  it("falls back to the fractional market when a round lot is unaffordable, and cuts the next buy to the cash left after costs", () => {
    const proposal = run({
      assets: [
        asset("VALE3", 0, "60.00", "0.50"),
        asset("BBAS3", 0, "25.00", "0.49"),
        asset("BOVA11", 150, "100.00", "0"),
      ],
      cash: centavos(500_000),
      cashWeight: decimalString("0.01"),
      policy: { ...referenceInput.policy, minimumTrade: centavos(0), mode: "buy_only" },
      costModel,
    });
    expect(proposal.trades.map((t) => [t.ticker, t.market, t.quantity, t.costs])).toEqual([
      ["VALE3", "fractional", 79, 392],
      ["BBAS3", "fractional", 2, 252],
    ]);
    expect(proposal.cash.after).toBe(20_356);
  });

  it("strands sale proceeds in cash when the lot rule blocks reinvestment, a steady state that a re-run leaves alone", () => {
    const stranded: ProposeRebalanceInput = {
      assets: [asset("ITUB4", 300, "60.00", "0.40"), asset("PETR4", 600, "38.00", "0.30")],
      cash: centavos(1_748_571),
      cashWeight: decimalString("0.30"),
      policy: { ...referenceInput.policy, lots: "round_lot_only" },
      costModel,
    };
    const proposal = run(stranded);
    expect(proposal.trades.map((t) => [t.ticker, t.side, t.market, t.quantity])).toEqual([
      ["PETR4", "sell", "round_lot", 100],
    ]);
    expect(proposal.cash.after).toBe(2_128_207);
    expect(proposal.cash.driftBefore).toBe("0.000000");
    expect(proposal.cash.driftAfter).toBe("0.065156");

    const rerun = run({
      ...stranded,
      assets: stranded.assets.map((a) => ({
        ...a,
        held: proposal.assets.find((line) => line.ticker === a.ticker)?.heldAfter ?? a.held,
      })),
      cash: proposal.cash.after,
    });
    expect(rerun.outsideBand).toBe(true);
    expect(rerun.trades).toEqual([]);
  });

  it("drops a trade whose value is below the minimum trade", () => {
    const proposal = run(withPolicy(referenceInput, { minimumTrade: centavos(200_000) }));
    expect(proposal.trades.map((t) => [t.ticker, t.side, t.market, t.quantity])).toEqual([
      ["PETR4", "sell", "round_lot", 100],
      ["WEGE3", "buy", "round_lot", 200],
      ["WEGE3", "buy", "fractional", 82],
    ]);
  });

  it("drops a sale whose costs would eat its whole value", () => {
    const proposal = run({
      assets: [asset("OIBR3", 3, "0.50", "0")],
      cash: centavos(0),
      cashWeight: decimalString("1"),
      policy: { ...referenceInput.policy, minimumTrade: centavos(0) },
      costModel,
    });
    expect(proposal.outsideBand).toBe(true);
    expect(proposal.trades).toEqual([]);
  });

  it("keeps the order of the inputs out of the result", () => {
    const reversed = { ...referenceInput, assets: [...referenceInput.assets].reverse() };
    expect(run(reversed)).toEqual(run(referenceInput));
  });

  it("accepts an empty target that is all cash", () => {
    const proposal = run({
      assets: [],
      cash: centavos(100),
      cashWeight: decimalString("1"),
      policy: referenceInput.policy,
      costModel,
    });
    expect(proposal.trades).toEqual([]);
    expect(proposal.cash.weightBefore).toBe("1.000000");
  });
});

describe("codeUnitCompare", () => {
  it("orders tickers by UTF-16 code unit, independent of locale", () => {
    expect(codeUnitCompare("ITUB4", "PETR4")).toBe(-1);
    expect(codeUnitCompare("PETR4", "ITUB4")).toBe(1);
    expect(codeUnitCompare("PETR4", "PETR4")).toBe(0);
    expect(["b", "B", "a"].sort(codeUnitCompare)).toEqual(["B", "a", "b"]);
  });
});

describe("proposeRebalance validation", () => {
  it.each<[string, ProposeRebalanceInput, string]>([
    [
      "weights that do not sum to one",
      { ...referenceInput, cashWeight: decimalString("0.06") },
      "assets",
    ],
    [
      "a cash weight finer than six places, which would break the exact sum at 20 digits",
      {
        ...referenceInput,
        assets: [asset("ITUB4", 0, "10.00", "1")],
        cashWeight: decimalString("0.00000000000000000000001"),
      },
      "cashWeight",
    ],
    [
      "a target weight finer than six places",
      {
        ...referenceInput,
        assets: [asset("ITUB4", 0, "10.00", "0.9499995"), asset("PETR4", 0, "10.00", "0.0000005")],
      },
      "assets[0].targetWeight",
    ],
    [
      "a band finer than six places",
      withPolicy(referenceInput, { band: decimalString("0.0500001") }),
      "policy.band",
    ],
    [
      "a negative target weight",
      {
        ...referenceInput,
        assets: [asset("ITUB4", 0, "10.00", "-0.10"), asset("PETR4", 0, "10.00", "1.05")],
      },
      "assets[0].targetWeight",
    ],
    [
      "a cash weight above one",
      { ...referenceInput, assets: [], cashWeight: decimalString("1.5") },
      "cashWeight",
    ],
    [
      "a duplicated ticker",
      {
        ...referenceInput,
        assets: [asset("ITUB4", 0, "10.00", "0.50"), asset("ITUB4", 0, "10.00", "0.45")],
      },
      "assets[1].ticker",
    ],
    [
      "a fractional held quantity",
      { ...referenceInput, assets: [asset("ITUB4", 1.5, "10.00", "0.95")] },
      "assets[0].held",
    ],
    [
      "a negative held quantity",
      { ...referenceInput, assets: [asset("ITUB4", -1, "10.00", "0.95")] },
      "assets[0].held",
    ],
    [
      "a zero price",
      { ...referenceInput, assets: [asset("ITUB4", 0, "0", "0.95")] },
      "assets[0].price",
    ],
    [
      "a price finer than a centavo",
      { ...referenceInput, assets: [asset("ITUB4", 0, "10.001", "0.95")] },
      "assets[0].price",
    ],
    [
      "a round lot below one",
      { ...referenceInput, assets: [asset("ITUB4", 0, "10.00", "0.95", 0)] },
      "assets[0].roundLot",
    ],
    ["negative cash", { ...referenceInput, cash: centavos(-1) }, "cash"],
    ["fractional cash", { ...referenceInput, cash: centavos(0.5) }, "cash"],
    [
      "a band above one",
      withPolicy(referenceInput, { band: decimalString("1.01") }),
      "policy.band",
    ],
    [
      "a negative minimum trade",
      withPolicy(referenceInput, { minimumTrade: centavos(-1) }),
      "policy.minimumTrade",
    ],
    [
      "a portfolio worth nothing",
      {
        ...referenceInput,
        assets: [asset("ITUB4", 0, "10.00", "0.95")],
        cash: centavos(0),
      },
      "cash",
    ],
    [
      "a holding worth more than a safe integer of centavos",
      {
        ...referenceInput,
        assets: [asset("ITUB4", Number.MAX_SAFE_INTEGER, "10.00", "0.95")],
      },
      "assets[0].held",
    ],
    [
      "a total worth more than a safe integer of centavos",
      {
        ...referenceInput,
        assets: [asset("ITUB4", 2 ** 52, "0.01", "0.50"), asset("PETR4", 2 ** 52, "0.01", "0.45")],
      },
      "assets",
    ],
  ])("refuses %s as invalid_input", (_name, input, path) => {
    expect(errorOf(input).path).toBe(path);
  });
});
