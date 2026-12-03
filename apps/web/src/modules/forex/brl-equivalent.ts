import type {
  DecimalString,
  ForexAccountCurrency,
  ForexInstrument,
  ForexPair,
  ForexUnits,
  Instant,
  SessionDate,
} from "@fetha/contracts";
import { engine, type AccountMoney, type MarketView, type Side } from "@fetha/engine";

import type { Database } from "@/db/client";
import {
  exchangeRatePairSchema,
  latestExchangeRateAt,
  type ExchangeRatePair,
} from "@/modules/market-data";

const PTAX_PAIRS = ["USDBRL", "EURBRL"] as const satisfies readonly ExchangeRatePair[];

export type ForexBrlRisk =
  | { status: "not_needed" }
  | { status: "missing" }
  | { status: "ok"; risk: AccountMoney; rate: DecimalString; asOf: SessionDate; stale: boolean };

export type PriceForexBrlRiskInput = {
  db: Database;
  view: MarketView;
  pair: ForexPair;
  at: Instant;
  side: Side;
  units: ForexUnits;
  entry: DecimalString;
  stop: DecimalString;
  target?: DecimalString;
  instrument: ForexInstrument;
  accountCurrency: ForexAccountCurrency;
};

// docs/adr/0090 section 7: every USDBRL/EURBRL candle is removed from the BRL view, unless that
// pair is the idea's own (its candles stay, exactly as the card's own view carried them).
export function keepsCandleInBrlView(ticker: string, ownPair: ForexPair): boolean {
  const isPtaxPair = exchangeRatePairSchema.safeParse(ticker).success;
  return !isPtaxPair || ticker === ownPair;
}

// docs/adr/0090 section 7: the card's view with every USDBRL/EURBRL candle removed (unless that
// pair is the idea's own) and the latest PTAX point of each at or before `at` added as a `Quote`,
// read through the market-data entry point the way the market bar already does (ADR-0061).
async function ptaxRows(
  db: Database,
  until: Date,
): Promise<{ pair: ExchangeRatePair; date: SessionDate; asOf: Date; rate: DecimalString }[]> {
  const rows = await Promise.all(
    PTAX_PAIRS.map(async (pair) => {
      const row = await latestExchangeRateAt(db, pair, until);
      return row === undefined ? null : { pair, date: row.date, asOf: row.asOf, rate: row.rate };
    }),
  );
  return rows.filter((row): row is NonNullable<typeof row> => row !== null);
}

// docs/adr/0090 section 7: the BRL risk is the same operation (units, entry, stop, target, at)
// priced a second time in a BRL account over PTAX rows; a BRL account itself never prices twice.
export async function priceForexBrlRisk(input: PriceForexBrlRiskInput): Promise<ForexBrlRisk> {
  if (input.accountCurrency === "BRL") return { status: "not_needed" };

  const rows = await ptaxRows(input.db, new Date(input.at));
  const candles = input.view.candles.filter((candle) =>
    keepsCandleInBrlView(candle.ticker, input.pair),
  );
  const quotes = rows.map((row) => ({
    ticker: row.pair,
    asOf: row.asOf.toISOString(),
    last: row.rate,
    bid: null,
    ask: null,
  }));
  const view: MarketView = { ...input.view, candles, quotes: [...input.view.quotes, ...quotes] };

  const priced = await engine.priceForexOperation({
    view,
    at: input.at,
    account: { currency: "BRL" },
    instrument: input.instrument,
    side: input.side,
    size: { kind: "units", units: input.units },
    entry: input.entry,
    stop: input.stop,
    ...(input.target === undefined ? {} : { target: input.target }),
  });
  if (!priced.ok || priced.value.risk === null) return { status: "missing" };

  // A pair quoted in BRL already (the idea's own USDBRL or EURBRL) needs no conversion at all:
  // the risk lands in BRL directly, with no PTAX rate to show.
  if (priced.value.conversion.length === 0) {
    return {
      status: "ok",
      risk: priced.value.risk,
      rate: "1" as DecimalString,
      asOf: sessionOf(input.at),
      stale: false,
    };
  }

  const ptaxStep = priced.value.conversion.findLast((step) =>
    (PTAX_PAIRS as readonly string[]).includes(step.pair),
  );
  const row = rows.find((candidate) => candidate.pair === ptaxStep?.pair);
  if (ptaxStep === undefined || row === undefined) return { status: "missing" };

  return {
    status: "ok",
    risk: priced.value.risk,
    rate: ptaxStep.price,
    asOf: row.date,
    stale: ptaxStep.stale !== null,
  };
}

function sessionOf(at: Instant): SessionDate {
  return at.slice(0, 10);
}
