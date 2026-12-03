import Decimal from "decimal.js";
import type { ForexAccountCurrency, ForexSwapRates, Instant, MinorUnits } from "@fetha/contracts";
import {
  forexDefaults,
  type AccountMoney,
  type EngineError,
  type ForexAccountValuation,
  type ForexOperation,
  type ForexOperationValuation,
  type ForexSwapAccrual,
  type MarkForexAccountInput,
  type MarketView,
  type Note,
  type Result,
} from "../../api";
import { RATIO_SCALE, toDecimalString } from "../decimal";
import { err, invalidInput } from "../errors";
import { isAfter } from "../instant";
import { codeUnitCompare, sortUnique } from "../order";
import type { ProvenanceBase } from "../provenance";
import { forexRolloversInRange } from "./calendar";
import {
  conversionFactor,
  conversionSteps,
  findConversionRoute,
  referencedInstruments,
} from "./conversion";
import {
  accountError,
  instantError,
  instrumentError,
  isForexUnitCount,
  positiveDecimalError,
} from "./forex-input";
import {
  noBookingPriceNote,
  noConversionNote,
  noPriceNote,
  orderedNotes,
  rolledUpNotes,
  staleBookingNote,
  stalePriceNote,
  SWAP_NOT_MODELED_NOTE,
} from "./forex-notes";
import { forexViewError } from "./forex-view";
import { accountMoneyAll, accountMoneyOf, roundToMinorUnits, toMajorUnits } from "./money";
import {
  favourablePips,
  marginRequired,
  notionalAmount,
  pipValueAmount,
  priceMoveAmount,
  resolveMarginBasis,
  rolloverNightsFor,
  swapNightAmount,
} from "./position-math";
import { forexPriceString, readForexPrice, staleAt } from "./price-reading";
import {
  forexMargin,
  forexTruncation,
  lotsString,
  pipSizeOf,
  pipsString,
  staleStepNotes,
} from "./shared";

function operationError(operation: ForexOperation, at: Instant, path: string): EngineError | null {
  const invalid =
    instrumentError(operation.instrument, `${path}.instrument`) ??
    (isForexUnitCount(operation.units)
      ? null
      : invalidInput(`${path}.units`, "must be a whole number of units from 1 to 100,000,000")) ??
    positiveDecimalError(operation.entry, `${path}.entry`) ??
    instantError(operation.openedAt, `${path}.openedAt`);
  if (invalid) return invalid;
  return isAfter(operation.openedAt, at)
    ? invalidInput(`${path}.openedAt`, "an operation cannot be opened after `at`")
    : null;
}

function inputError(input: MarkForexAccountInput): EngineError | null {
  const invalid =
    instantError(input.at, "at") ??
    accountError(input.account) ??
    (Number.isSafeInteger(input.cash)
      ? null
      : invalidInput("cash", "cash must be a whole number of minor units"));
  if (invalid) return invalid;
  const ids = sortUnique(
    input.operations,
    (op) => op.id,
    (a, b) => codeUnitCompare(a.id, b.id),
  );
  if (!ids.ok) return invalidInput("operations", `duplicate operation id ${ids.duplicateKey}`);
  for (const [index, operation] of input.operations.entries()) {
    const error = operationError(operation, input.at, `operations[${String(index)}]`);
    if (error) return error;
  }
  return null;
}

type SwapBookings = { nights: number; amount: Decimal | null; notes: Note[] };

// ADR-0083 section 6: one booking per rollover `openedAt < r <= at`, each read at `r` itself and
// rounded on its own, the way a broker books it. A booking reads only what its formula uses: the
// pair's price for an annual rate or an own-pair conversion step, and the conversion route.
function bookSwap(
  view: MarketView,
  operation: ForexOperation,
  swap: ForexSwapRates,
  currency: ForexAccountCurrency,
  at: Instant,
): SwapBookings {
  const { instrument, side } = operation;
  const pipSize = pipSizeOf(instrument);
  const units = new Decimal(operation.units);
  const notes: Note[] = [];
  let nights = 0;
  let amount: Decimal | null = new Decimal(0);
  for (const rollover of forexRolloversInRange(operation.openedAt, at)) {
    const count = rolloverNightsFor(instrument.rolloverNights, rollover.weekday);
    nights += count;
    if (count === 0) continue;
    const route = findConversionRoute(view, instrument.pair, currency, rollover.at);
    const needsPrice = swap.kind === "annual_rate" || route?.some((step) => step.reading === "own");
    const reading = needsPrice ? readForexPrice(view, instrument.pair, rollover.at) : null;
    if (!route || (needsPrice && !reading)) {
      amount = null;
      continue;
    }
    if (reading && staleAt(reading.session, rollover.at)) {
      notes.push(staleBookingNote(instrument.pair));
    }
    // Without a reading the price is never read: only the pips formula on a route with no own
    // step gets here, and neither the formula nor the route multiplies by it.
    const price = reading?.price ?? new Decimal(1);
    for (const step of conversionSteps(route, { price, pipSize, stale: null }, rollover.at)) {
      if (step.stale) notes.push(staleBookingNote(step.pair));
    }
    const night = swapNightAmount(
      swap,
      side,
      units,
      price,
      pipSize,
      conversionFactor(route, price),
    );
    amount = amount?.add(roundToMinorUnits(night.times(count), currency)) ?? null;
  }
  if (amount === null) notes.push(noBookingPriceNote(instrument.pair));
  return { nights, amount, notes };
}

function unpriced(
  operation: ForexOperation,
  notes: Note[],
  reading: Pick<ForexOperationValuation, "price" | "priceSource" | "stale">,
): ForexOperationValuation {
  const pipSize = pipSizeOf(operation.instrument);
  return {
    id: operation.id,
    pair: operation.instrument.pair,
    side: operation.side,
    units: operation.units,
    lots: lotsString(new Decimal(operation.units)),
    entry: forexPriceString(new Decimal(operation.entry), pipSize),
    ...reading,
    pips: null,
    pipValue: null,
    notional: null,
    margin: null,
    pricePnl: null,
    swap: null,
    unrealizedPnl: null,
    conversion: [],
    notes: orderedNotes(notes),
  };
}

function valueOperation(
  view: MarketView,
  operation: ForexOperation,
  currency: ForexAccountCurrency,
  at: Instant,
  path: string,
): Result<ForexOperationValuation> {
  const { instrument, side } = operation;
  const pair = instrument.pair;
  const notes: Note[] = instrument.swap ? [] : [SWAP_NOT_MODELED_NOTE];

  const reading = readForexPrice(view, pair, at);
  if (!reading) {
    return {
      ok: true,
      value: unpriced(operation, [noPriceNote(pair), ...notes], {
        price: null,
        priceSource: null,
        stale: null,
      }),
    };
  }
  const pipSize = pipSizeOf(instrument);
  const price = reading.price;
  const stale = staleAt(reading.session, at);
  if (stale) notes.push(stalePriceNote(pair, stale.session));
  const priceFields = {
    price: forexPriceString(price, pipSize),
    priceSource: reading.source,
    stale,
  };

  const route = findConversionRoute(view, pair, currency, at);
  if (!route) {
    return {
      ok: true,
      value: unpriced(operation, [noConversionNote(pair, currency), ...notes], priceFields),
    };
  }
  const conversion = conversionSteps(route, { price, pipSize, stale }, at);
  notes.push(...staleStepNotes(conversion));

  const units = new Decimal(operation.units);
  const entry = new Decimal(operation.entry);
  const factor = conversionFactor(route, price);
  const notional = notionalAmount(units, price, factor);
  const basis = resolveMarginBasis(instrument);
  const bookings = instrument.swap
    ? bookSwap(view, operation, instrument.swap, currency, at)
    : null;
  if (bookings) notes.push(...bookings.notes);

  const money = accountMoneyAll(
    {
      pipValue: pipValueAmount(units, pipSize, factor),
      notional,
      margin: marginRequired(notional, basis),
      pricePnl: priceMoveAmount(side, entry, price, units, factor),
    },
    currency,
    path,
  );
  if (!money.ok) return money;
  const figures = money.value;

  let swap: ForexSwapAccrual | null = null;
  let unrealizedPnl: AccountMoney | null = figures.pricePnl;
  if (bookings) {
    const swapAmount =
      bookings.amount === null ? null : accountMoneyOf(bookings.amount, currency, path, "swap");
    if (swapAmount && !swapAmount.ok) return swapAmount;
    swap = { nights: bookings.nights, amount: swapAmount ? swapAmount.value : null };
    if (swapAmount === null) {
      unrealizedPnl = null;
    } else {
      const total = accountMoneyOf(
        new Decimal(figures.pricePnl.minorUnits).add(swapAmount.value.minorUnits),
        currency,
        path,
        "unrealizedPnl",
      );
      if (!total.ok) return total;
      unrealizedPnl = total.value;
    }
  }

  return {
    ok: true,
    value: {
      id: operation.id,
      pair,
      side,
      units: operation.units,
      lots: lotsString(units),
      entry: forexPriceString(entry, pipSize),
      ...priceFields,
      pips: pipsString(favourablePips(side, entry, price, pipSize)),
      pipValue: figures.pipValue,
      notional: figures.notional,
      margin: forexMargin(figures.margin, basis),
      pricePnl: figures.pricePnl,
      swap,
      unrealizedPnl,
      conversion,
      notes: orderedNotes(notes),
    },
  };
}

function sumOrNull(amounts: readonly (AccountMoney | null)[]): Decimal | null {
  let sum = new Decimal(0);
  for (const amount of amounts) {
    if (amount === null) return null;
    sum = sum.add(amount.minorUnits);
  }
  return sum;
}

type Totals = ForexAccountValuation["totals"];

// ADR-0083 section 6: totals are sums of the rounded lines, and the margin level is read off
// those rounded figures.
function accountTotals(
  operations: readonly ForexOperationValuation[],
  cash: number,
  currency: ForexAccountCurrency,
): Result<Totals> {
  const unrealized = sumOrNull(operations.map((op) => op.unrealizedPnl));
  const used = sumOrNull(operations.map((op) => op.margin?.required ?? null));
  const equity = unrealized?.add(cash) ?? null;
  const free = equity && used ? equity.sub(used) : null;
  const major = (minor: Decimal | null): Decimal | null =>
    minor === null ? null : toMajorUnits(minor, currency);
  const money = accountMoneyAll(
    {
      unrealizedPnl: major(unrealized),
      equity: major(equity),
      usedMargin: major(used),
      freeMargin: major(free),
    },
    currency,
    "operations",
  );
  if (!money.ok) return money;
  return {
    ok: true,
    value: {
      cash: { currency, minorUnits: cash as MinorUnits },
      ...money.value,
      marginLevel:
        equity && used && !used.isZero() ? toDecimalString(equity.div(used), RATIO_SCALE) : null,
    },
  };
}

function stopOutOf(
  operationCount: number,
  equity: AccountMoney | null,
  used: AccountMoney | null,
  level: Decimal,
): boolean | null {
  if (operationCount === 0) return false;
  if (equity === null || used === null) return null;
  if (used.minorUnits === 0) return false;
  return new Decimal(equity.minorUnits).lte(level.times(used.minorUnits));
}

export function markForexAccount(
  input: MarkForexAccountInput,
  provenanceBase: ProvenanceBase,
): Result<ForexAccountValuation> {
  const invalid = inputError(input);
  if (invalid) return err(invalid);

  const { view, at } = input;
  const currency = input.account.currency;
  const referenced = referencedInstruments(
    input.operations.map((op) => op.instrument.pair),
    currency,
  );
  const viewError = forexViewError(view, new Set(referenced), at);
  if (viewError) return err(viewError);

  const operations: ForexOperationValuation[] = [];
  for (const [index, operation] of input.operations.entries()) {
    const valued = valueOperation(view, operation, currency, at, `operations[${String(index)}]`);
    if (!valued.ok) return valued;
    operations.push(valued.value);
  }

  const totals = accountTotals(operations, input.cash, currency);
  if (!totals.ok) return totals;
  const level = new Decimal(input.account.stopOutLevel ?? forexDefaults.stopOutLevel);

  return {
    ok: true,
    value: {
      at,
      currency,
      operations,
      totals: totals.value,
      stopOutLevel: toDecimalString(level, RATIO_SCALE),
      stopOut: stopOutOf(operations.length, totals.value.equity, totals.value.usedMargin, level),
      notes: rolledUpNotes(operations),
      provenance: { ...provenanceBase, truncated: forexTruncation(view, referenced, at) },
    },
  };
}
