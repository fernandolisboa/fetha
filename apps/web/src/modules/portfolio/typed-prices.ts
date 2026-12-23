import {
  engine,
  type Leg,
  type LegInput,
  type MarketView,
  type Note,
  type Quote,
} from "@fetha/engine";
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
export function sessionOf(view: MarketView, at: Instant): SessionDate | null {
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

// Across a corporate action the close may be solved on one strike and repriced on another.
function strikeInDoubt(notes: readonly Note[]): boolean {
  return notes.some(
    ({ code }) =>
      code === "option_strike_derived_across_corporate_action" ||
      code === "option_strike_unadjusted_across_corporate_action",
  );
}

// The volatility each option's close implied when it closed: priced at that instant, so that the
// time which passed since is decay and not volatility (docs/adr/0097 section 5).
async function volatilitiesAtClose(
  view: MarketView,
  at: Instant,
  underlying: Ticker,
  session: SessionDate,
  legs: readonly Leg[],
  closes: readonly TypedPrice[],
): Promise<Map<Ticker, DecimalString>> {
  const close = view.calendar.find((candidate) => candidate.date === session)?.close;
  if (!close) return new Map();
  const [first, ...rest] = legs;
  if (!first) return new Map();
  const instant = Date.parse(close);
  // A series listed for us only after that close still traded in it: its record as of now is
  // read at the close, or the engine would not know the strike its price was for.
  const unlisted = legs.flatMap((leg) => {
    const rows = view.optionSeries.filter(
      (row) => row.ticker === leg.ticker && Date.parse(row.asOf) <= Date.parse(at),
    );
    if (rows.some((row) => Date.parse(row.asOf) <= instant)) return [];
    const [latest] = rows.sort((a, b) => Date.parse(b.asOf) - Date.parse(a.asOf));
    return latest ? [{ ...latest, asOf: close }] : [];
  });
  // Rates are published after their session (CDI at the next open), and one hidden here would
  // solve at 0% a volatility then repriced at the real rate: the rows read at `at` are used.
  const atClose = <Row extends { asOf: Instant }>(rows: readonly Row[]): Row[] => {
    const [latest] = rows
      .filter((row) => Date.parse(row.asOf) <= Date.parse(at))
      .sort((a, b) => Date.parse(b.asOf) - Date.parse(a.asOf));
    return latest ? [{ ...latest, asOf: close }] : [];
  };
  const solving: MarketView = {
    ...view,
    optionSeries: [...view.optionSeries, ...unlisted],
    macro: atClose(view.macro.filter((row) => row.series === "cdi")),
    dividendYields: atClose(view.dividendYields.filter((row) => row.underlying === underlying)),
  };
  const priced = await engine.priceOperation({
    view: withQuotes(solving, close, closes),
    at: close,
    legs: legInputs([first, ...rest], new Map()),
  });
  if (!priced.ok) return new Map();
  return new Map(
    priced.value.legs.flatMap(({ leg, impliedVolatility, notes }) =>
      impliedVolatility && !strikeInDoubt(notes) ? [[leg.ticker, impliedVolatility] as const] : [],
    ),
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
          acrossAction: valuation.notes.some(
            (note) => note.code === "stale_price_across_corporate_action",
          ),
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
    if (!spotSession) return { status: "option_price_needed" };
    const estimatedLegs = legs.filter((leg) => toEstimate.includes(leg.ticker));
    const closes: TypedPrice[] = [];
    for (const ticker of [underlying, ...toEstimate]) {
      const leg = reference.get(ticker);
      // A price of another session against this spot, or from before an ex-date, says nothing
      // about that session's volatility.
      if (!leg?.close || leg.close.session !== spotSession || leg.acrossAction) {
        return { status: "option_price_needed" };
      }
      closes.push({ ticker, price: leg.close.price });
    }
    const solved = await volatilitiesAtClose(
      view,
      at,
      underlying,
      spotSession,
      estimatedLegs,
      closes,
    );
    for (const ticker of toEstimate) {
      const volatility = solved.get(ticker);
      if (!volatility) return { status: "option_price_needed" };
      volatilities.set(ticker, volatility);
    }
    const moved = await engine.priceOperation({
      view: withQuotes(view, at, typed),
      at,
      legs: legInputs(legs, volatilities),
    });
    if (!moved.ok) return { status: "unavailable" };
    for (const valuation of moved.value.legs) {
      if (!volatilities.has(valuation.leg.ticker)) continue;
      if (!valuation.fairValue || strikeInDoubt(valuation.notes)) {
        return { status: "option_price_needed" };
      }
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
