import { engine, type Leg, type LegInput, type MarketView, type Quote } from "@fetha/engine";
import type { DecimalString, Instant, SessionDate, Ticker } from "@fetha/contracts";

export interface TypedPrice {
  ticker: Ticker;
  price: DecimalString;
}

export interface ReadPrice {
  ticker: Ticker;
  price: DecimalString | null;
  origin: "typed" | "estimated" | "close";
  close: { price: DecimalString; session: SessionDate } | null;
}

export type TypedOverlay =
  | {
      status: "ok";
      view: MarketView;
      volatilities: Map<Ticker, DecimalString>;
      prices: ReadPrice[];
      comparable: boolean;
    }
  | { status: "unavailable" | "option_price_needed" | "other_prices_needed" };

export function legInputs(
  legs: readonly Leg[],
  volatilities: ReadonlyMap<Ticker, DecimalString>,
): LegInput[] {
  return legs.map(({ role, side, ticker, quantity }) => {
    const volatility = role === "stock" ? undefined : volatilities.get(ticker);
    return { role, side, ticker, quantity, ...(volatility ? { volatility } : {}) };
  });
}

function withQuotes(view: MarketView, at: Instant, prices: readonly TypedPrice[]): MarketView {
  const replaced = new Set(prices.map((price) => price.ticker));
  const quotes: Quote[] = prices.map(({ ticker, price }) => ({
    ticker,
    asOf: at,
    last: price,
    bid: null,
    ask: null,
  }));
  return { ...view, quotes: [...view.quotes.filter((q) => !replaced.has(q.ticker)), ...quotes] };
}

// The engine's own "session of `at`": the latest one already open.
function sessionOf(view: MarketView, at: Instant): SessionDate | null {
  const instant = Date.parse(at);
  return (
    view.calendar.reduce<{ date: SessionDate; open: number } | null>((latest, session) => {
      const open = Date.parse(session.open);
      return open <= instant && (!latest || open > latest.open)
        ? { date: session.date, open }
        : latest;
    }, null)?.date ?? null
  );
}

// An option's price of now beside any other leg still at the last close would mix two moments in
// the premium, result, loss and break-evens (docs/adr/0097 section 5).
export function mixesMoments(
  underlying: Ticker,
  legs: readonly Pick<Leg, "ticker">[],
  typed: readonly TypedPrice[],
): boolean {
  const written = new Set(typed.map((price) => price.ticker));
  return written.size > 0 && !written.has(underlying) && legs.some((l) => !written.has(l.ticker));
}

export async function overlayTypedPrices(
  view: MarketView,
  at: Instant,
  underlying: Ticker,
  legs: readonly [Leg, ...Leg[]],
  typed: readonly TypedPrice[],
): Promise<TypedOverlay> {
  if (mixesMoments(underlying, legs, typed)) return { status: "other_prices_needed" };
  // A probe share of the underlying makes the engine say which price and session the spot has.
  const probe: Leg = { role: "stock", side: "buy", ticker: underlying, quantity: legs[0].quantity };
  const plain = await engine.priceOperation({
    view,
    at,
    legs: legInputs([...legs, probe], new Map()),
  });
  if (!plain.ok) return { status: "unavailable" };

  const atSession = sessionOf(view, at);
  const reference = new Map(
    [...plain.value.legs].reverse().map((valuation) => {
      const session = valuation.stale?.session ?? atSession;
      return [
        valuation.leg.ticker,
        {
          role: valuation.leg.role,
          close: valuation.price && session ? { price: valuation.price, session } : null,
          impliedVolatility: valuation.impliedVolatility,
        },
      ];
    }),
  );
  const spotSession = reference.get(underlying)?.close?.session;
  const typedByTicker = new Map(typed.map((price) => [price.ticker, price.price]));
  const options = [...new Set(legs.filter((leg) => leg.role !== "stock").map((leg) => leg.ticker))];

  const volatilities = new Map<Ticker, DecimalString>();
  const estimated = new Map<Ticker, DecimalString>();
  const toEstimate = typedByTicker.has(underlying)
    ? options.filter((ticker) => !typedByTicker.has(ticker))
    : [];
  if (toEstimate.length > 0) {
    for (const ticker of toEstimate) {
      const leg = reference.get(ticker);
      // A volatility solved from another session's price against this spot is not that day's.
      if (!leg?.impliedVolatility || leg.close?.session !== spotSession) {
        return { status: "option_price_needed" };
      }
      volatilities.set(ticker, leg.impliedVolatility);
    }
    const moved = await engine.priceOperation({
      view: withQuotes(view, at, typed),
      at,
      legs: legInputs(legs, volatilities),
    });
    if (!moved.ok) return { status: "unavailable" };
    for (const valuation of moved.value.legs) {
      if (!volatilities.has(valuation.leg.ticker)) continue;
      if (!valuation.fairValue) return { status: "option_price_needed" };
      estimated.set(valuation.leg.ticker, valuation.fairValue);
    }
  }

  const tickers = [underlying, ...new Set(legs.map((leg) => leg.ticker))];
  const prices = [...new Set(tickers)].map((ticker): ReadPrice => {
    const close = reference.get(ticker)?.close ?? null;
    const typedPrice = typedByTicker.get(ticker);
    if (typedPrice) return { ticker, price: typedPrice, origin: "typed", close };
    const estimate = estimated.get(ticker);
    if (estimate) return { ticker, price: estimate, origin: "estimated", close };
    return { ticker, price: close?.price ?? null, origin: "close", close };
  });

  return {
    status: "ok",
    view: withQuotes(view, at, [
      ...typed,
      ...[...estimated].map(([ticker, price]) => ({ ticker, price })),
    ]),
    volatilities,
    prices,
    comparable: typedByTicker.has(underlying) || !options.some((o) => typedByTicker.has(o)),
  };
}
