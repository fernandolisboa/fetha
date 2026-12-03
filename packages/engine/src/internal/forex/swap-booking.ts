import Decimal from "decimal.js";
import type { ForexAccountCurrency, ForexInstrument, ForexSwapRates } from "@fetha/contracts";
import type { MarketView, Note, Side } from "../../api";
import type { Rollover } from "./calendar";
import { conversionRatio, conversionSteps, findConversionRoute } from "./conversion";
import { staleBookingNote } from "./forex-notes";
import { roundToMinorUnits } from "./money";
import { rolloverNightsFor, swapNightAmount } from "./position-math";
import { readForexPrice, staleAt } from "./price-reading";
import { pipSizeOf } from "./shared";

export type SwapPosition = { instrument: ForexInstrument; side: Side; units: Decimal };

export type RolloverBooking =
  | { kind: "booked"; nights: number; amount: Decimal; roundedToZero: boolean; notes: Note[] }
  | { kind: "no_price"; nights: number };

// ADR-0088 section 6, one rollover: read at `r` itself and rounded on its own, the way a broker
// books it. A booking reads only what its formula uses: the pair's price for an annual rate or an
// own-pair conversion step, and the conversion route. `amount` is in minor units.
export function bookRollover(
  view: MarketView,
  position: SwapPosition,
  swap: ForexSwapRates,
  currency: ForexAccountCurrency,
  rollover: Rollover,
): RolloverBooking {
  const { instrument, side, units } = position;
  const nights = rolloverNightsFor(instrument.rolloverNights, rollover.weekday);
  if (nights === 0) {
    return { kind: "booked", nights, amount: new Decimal(0), roundedToZero: false, notes: [] };
  }
  const pipSize = pipSizeOf(instrument);
  const route = findConversionRoute(view, instrument.pair, currency, rollover.at);
  const needsPrice = swap.kind === "annual_rate" || route?.some((step) => step.reading === "own");
  const reading = needsPrice ? readForexPrice(view, instrument.pair, rollover.at) : null;
  if (!route || (needsPrice && !reading)) return { kind: "no_price", nights };
  const notes: Note[] = [];
  if (reading && staleAt(reading.session, rollover.at)) {
    notes.push(staleBookingNote(instrument.pair));
  }
  // Without a reading the price is never read: only the pips formula on a route with no own
  // step gets here, and neither the formula nor the route multiplies by it.
  const price = reading?.price ?? new Decimal(1);
  for (const step of conversionSteps(route, { price, pipSize, stale: null }, rollover.at)) {
    if (step.stale) notes.push(staleBookingNote(step.pair));
  }
  const booked = swapNightAmount(
    swap,
    side,
    units,
    price,
    pipSize,
    conversionRatio(route, price),
  ).times(nights);
  const amount = roundToMinorUnits(booked, currency);
  return {
    kind: "booked",
    nights,
    amount,
    roundedToZero: amount.isZero() && !booked.isZero(),
    notes,
  };
}
