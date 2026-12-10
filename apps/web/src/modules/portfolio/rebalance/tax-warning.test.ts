import { describe, expect, it } from "vitest";
import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";

import { MONTHLY_SHARE_SALES_EXEMPTION_CENTAVOS, shareSalesWarning } from "./tax-warning";

const shares = new Set(["ITUB4", "PETR4"]);
const isShare = (ticker: string) => shares.has(ticker);

function fill(
  ticker: string,
  side: "buy" | "sell",
  session: string,
  quantity: number,
  price: string,
) {
  return {
    ticker: tickerSchema.parse(ticker),
    side,
    session: sessionDateSchema.parse(session),
    quantity,
    price: decimalStringSchema.parse(price),
  };
}

function trade(ticker: string, side: "buy" | "sell", value: number) {
  return { ticker: tickerSchema.parse(ticker), side, value };
}

describe("shareSalesWarning", () => {
  it("sums this month's share sells and the proposal's share sells only", () => {
    const warning = shareSalesWarning({
      month: "2026-12",
      fills: [
        fill("ITUB4", "sell", "2026-12-02", 100, "30.00"),
        fill("ITUB4", "sell", "2026-11-30", 1_000, "30.00"),
        fill("PETR4", "buy", "2026-12-02", 100, "38.00"),
        fill("BOVA11", "sell", "2026-12-03", 100, "120.00"),
      ],
      trades: [
        trade("PETR4", "sell", 500_000),
        trade("HGLG11", "sell", 900_000),
        trade("ITUB4", "buy", 1),
      ],
      isShare,
    });
    expect(warning).toEqual({
      monthSales: 300_000,
      proposalSales: 500_000,
      total: 800_000,
      exceeds: false,
    });
  });

  it("warns only above R$ 20.000,00", () => {
    const at = (value: number) =>
      shareSalesWarning({
        month: "2026-12",
        fills: [],
        trades: [trade("PETR4", "sell", value)],
        isShare,
      });
    expect(at(MONTHLY_SHARE_SALES_EXEMPTION_CENTAVOS).exceeds).toBe(false);
    expect(at(MONTHLY_SHARE_SALES_EXEMPTION_CENTAVOS + 1).exceeds).toBe(true);
  });
});
