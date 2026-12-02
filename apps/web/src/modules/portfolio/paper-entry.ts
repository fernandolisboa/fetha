import {
  B3_DEFAULT_COST_MODEL,
  optionRightSchema,
  quantitySchema,
  sessionDateSchema,
  tickerSchema,
  type ContemplatedLeg,
  type DecimalString,
  type Instant,
  type Quantity,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";
import { engine } from "@fetha/engine";

import type { Database } from "@/db/client";
import { nowInstant } from "@/lib/instant";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import {
  buildOperationMarketView,
  latestCandle,
  latestSessionOnOrBefore,
  optionSeriesForFills,
  seriesKey,
  tradingSessionForDate,
} from "@/modules/market-data";

import type { ResolveFillInstrumentInput } from "./fill-validation";
import type { AssetClass, FillSide } from "./schema";

// The sessions a paper fill may carry (docs/adr/0083 item 8): the latest closed session, whose
// close is the reference price, or today once today's session has opened. Past sessions belong to
// backdated simulation (#406).
export interface PaperEntryWindow {
  latestClosed: { date: SessionDate; close: Instant };
  today: SessionDate | null;
}

export async function paperEntryWindow(
  db: Database,
  now: Date = new Date(),
): Promise<PaperEntryWindow | null> {
  const latestClosed = await latestSessionOnOrBefore(db, now);
  if (!latestClosed) return null;
  const today = todaySaoPauloDate(now);
  const todaySession = today === latestClosed.date ? null : await tradingSessionForDate(db, today);
  return {
    latestClosed: {
      date: sessionDateSchema.parse(latestClosed.date),
      close: nowInstant(latestClosed.close),
    },
    today: todaySession && new Date(todaySession.open) <= now ? today : null,
  };
}

export function isPaperEntrySession(window: PaperEntryWindow, session: SessionDate): boolean {
  return session === window.latestClosed.date || session === window.today;
}

export interface PaperInstrument {
  underlying: Ticker;
  role: ContemplatedLeg["role"];
  assetClass: AssetClass;
}

// A ticker the reference data knows on `session`: a listed option series, or a stock with a daily
// candle (ADR-0021 item 8's own rule for manual entry).
export async function paperInstrument(
  db: Database,
  ticker: Ticker,
  session: SessionDate,
): Promise<PaperInstrument | null> {
  const series = (await optionSeriesForFills(db, [{ ticker, session }])).get(
    seriesKey(ticker, session),
  );
  if (series) {
    return {
      underlying: tickerSchema.parse(series.underlying),
      role: optionRightSchema.parse(series.right),
      assetClass: "option",
    };
  }
  return (await latestCandle(db, ticker))
    ? { underlying: ticker, role: "stock", assetClass: "stock" }
    : null;
}

export type PaperLegPrice = ResolveFillInstrumentInput;

export function paperFillCosts(
  assetClass: AssetClass,
  price: DecimalString,
  quantity: Quantity,
): number {
  return engine.fillCosts({ costModel: B3_DEFAULT_COST_MODEL, assetClass, price, quantity });
}

// Each leg at the reference close of the latest closed session, as the engine reads it
// (`priceOperation` at that close: the newest close visible then, carried forward when a series
// did not trade), with the default cost model's charge for the fill (ADR-0040). Null when any leg
// has no price to start from.
export async function paperLegPrices(
  db: Database,
  underlying: Ticker,
  legs: readonly Pick<ContemplatedLeg, "role" | "side" | "ticker" | "quantity">[],
  at: Instant,
): Promise<PaperLegPrice[] | null> {
  const view = await buildOperationMarketView(db, underlying, at);
  const pricing = await engine.priceOperation({
    view,
    at,
    legs: legs.map((leg) => ({
      role: leg.role,
      side: leg.side,
      ticker: leg.ticker,
      quantity: leg.quantity,
    })),
  });
  if (!pricing.ok) return null;
  const prices: PaperLegPrice[] = [];
  for (const [index, leg] of legs.entries()) {
    const price = pricing.value.legs[index]?.price ?? null;
    if (price === null) return null;
    prices.push({
      ticker: leg.ticker,
      side: leg.side,
      quantity: leg.quantity,
      price,
      costsCentavos: paperFillCosts(leg.role === "stock" ? "stock" : "option", price, leg.quantity),
    });
  }
  return prices;
}

export interface PaperFillDefaults {
  session: SessionDate;
  price: DecimalString;
  costsCentavos: number;
}

export type PaperFillDefaultsResult =
  | { ok: true; defaults: PaperFillDefaults; assetClass: AssetClass }
  | { ok: false; reason: "no_session" | "unknown_instrument" | "unpriced" };

// One paper fill's defaults: the reference close and the cost model's costs at the given size.
export async function paperFillDefaults(
  db: Database,
  input: { ticker: Ticker; side: FillSide; quantity: number },
  window: PaperEntryWindow,
): Promise<PaperFillDefaultsResult> {
  const session = window.latestClosed.date;
  const instrument = await paperInstrument(db, input.ticker, session);
  if (!instrument) return { ok: false, reason: "unknown_instrument" };
  const priced = await paperLegPrices(
    db,
    instrument.underlying,
    [
      {
        role: instrument.role,
        side: input.side,
        ticker: input.ticker,
        quantity: quantitySchema.parse(input.quantity),
      },
    ],
    window.latestClosed.close,
  );
  const [leg] = priced ?? [];
  if (!leg) return { ok: false, reason: "unpriced" };
  return {
    ok: true,
    defaults: { session, price: leg.price, costsCentavos: leg.costsCentavos },
    assetClass: instrument.assetClass,
  };
}
