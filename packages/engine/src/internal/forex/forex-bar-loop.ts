import Decimal from "decimal.js";
import type {
  Condition,
  DecimalString,
  ForexAccountCurrency,
  ForexExitRule,
  ForexInstrument,
  ForexLevel,
  ForexSideRules,
  ForexStrategyDefinition,
  ForexUnits,
  IndicatorSpec,
  Instant,
  SessionDate,
} from "@fetha/contracts";
import {
  forexDefaults,
  MAX_FOREX_BACKTEST_BARS,
  type AccountMoney,
  type Candle,
  type EngineError,
  type ForexBacktestConfig,
  type ForexCloseReason,
  type ForexEntrySignal,
  type ForexMissedEntry,
  type ForexSignalLevel,
  type ForexSimulatedOperation,
  type ForexSizeLimit,
  type ForexSwapAccrual,
  type IndicatorReading,
  type MarketView,
  type Note,
  type Result,
  type RunForexBacktestInput,
  type Side,
} from "../../api";
import {
  collectSpecsFromCondition,
  dedupeIndicatorSpecs,
  indicatorSpecKey,
} from "../collect-indicator-specs";
import { evaluateCondition, type ConditionContext } from "../condition-evaluator";
import { parseDecimal, toDecimalString } from "../decimal";
import { err, invalidInput } from "../errors";
import { instantMs, isAfter } from "../instant";
import type { PriceBar } from "../indicators/atr";
import { assertDefined, assertPresent, invariant } from "../invariant";
import {
  forexCandleSlotsInRange,
  forexCandleSlotsOf,
  forexRolloversInRange,
  forexSessionExists,
  forexSessionForDate,
  forexSessionsInRange,
} from "./calendar";
import {
  conversionCandidates,
  conversionRatio,
  conversionSteps,
  findConversionRoute,
  referencedInstruments,
  type ConversionRouteStep,
} from "./conversion";
import { accountError, instrumentError, MAX_FOREX_UNITS, parseDecimalInput } from "./forex-input";
import { orderedNotes } from "./forex-notes";
import { forexReadingsAt, toPriceBars } from "./forex-readings";
import { forexDefinitionError } from "./forex-definition";
import { readingWorkError } from "./forex-reading-work";
import { forexViewError } from "./forex-view";
import { accountMoneyOf, roundToMinorUnits, toMajorUnits } from "./money";
import {
  marginRequired,
  notionalAmount,
  priceMoveAmount,
  resolveMarginBasis,
  riskAmount,
  spreadCostAmount,
  unitsByRisk,
  type MarginBasis,
} from "./position-math";
import { forexPriceString, pipetteScaleOf } from "./price-reading";
import { insufficientForexData, lotsString, pipSizeOf, staleStepNotes } from "./shared";
import { bookRollover } from "./swap-booking";
import { addDays, newYork17ToInstant, parseSessionDate } from "./us-eastern";

export type ForexBarMark = {
  session: SessionDate;
  at: Instant;
  cash: AccountMoney;
  equity: AccountMoney;
  held: boolean;
};

export type ForexBarLoop = {
  operations: ForexSimulatedOperation[];
  missedEntries: ForexMissedEntry[];
  marks: ForexBarMark[];
  signalAtEnd: ForexEntrySignal | null;
  notes: Note[];
  swapBookingsRoundedToZero: number;
  intrabarStopAssumedBars: number;
  negativeCash: boolean;
  firstTradableSession: SessionDate | null;
  missingBars: number;
};

const FIRST_PERIOD_DATE = "1987-01-01";
const LAST_PERIOD_DATE = "2099-12-31";

type SideName = "long" | "short";
const SIDE_NAMES = ["long", "short"] as const satisfies readonly SideName[];
const SIDE_OF: Record<SideName, Side> = { long: "buy", short: "sell" };
const OTHER_SIDE: Record<SideName, SideName> = { long: "short", short: "long" };
const CLOSING_SIDE: Record<Side, Side> = { buy: "sell", sell: "buy" };

type MarketExitReason = Extract<ForexCloseReason, "condition" | "opposite_signal" | "time">;

// ADR-0089 section 6: a market fill pays half the spread and the slippage, a target's resting
// limit half the spread only; a valuation (the `period_end` close) pays neither.
type FillKind = "market" | "limit" | "valuation";

type Bar = { candle: Candle; open: Instant };

type Readings = ReadonlyMap<string, DecimalString | null>;
type BarReadings = { readings: Readings; context: ConditionContext };

type EntryLevels = { stop: ForexSignalLevel; target: ForexSignalLevel | null };
type PendingEntry = { side: SideName; signalAt: Instant; levels: EntryLevels; capital: Decimal };

type OpenOperation = {
  id: string;
  sideName: SideName;
  side: Side;
  units: Decimal;
  signalAt: Instant;
  openedAt: Instant;
  entryReference: Decimal;
  entry: Decimal;
  stop: Decimal;
  target: Decimal | null;
  risk: Decimal;
  limitedBy: ForexSizeLimit;
  barsHeld: number;
  exitQueued: MarketExitReason | null;
  swapNights: number;
  swapAmount: Decimal;
  swapBookedThrough: Instant;
};

type ClosedOperation = {
  operation: OpenOperation;
  closedAt: Instant;
  exitReference: Decimal;
  exit: Decimal;
  closeReason: ForexCloseReason;
  pricePnl: Decimal;
  swap: Decimal | null;
  spread: Decimal;
  slippage: Decimal;
  pnl: Decimal;
};

type Mark = { session: SessionDate; at: Instant; cash: Decimal; equity: Decimal; held: boolean };

type Loop = {
  strategyId: string;
  definition: ForexStrategyDefinition;
  view: MarketView;
  instrument: ForexInstrument;
  pair: string;
  currency: ForexAccountCurrency;
  referenced: string[];
  pipSize: Decimal;
  pipetteScale: number;
  spread: Decimal;
  slippage: Decimal;
  fraction: Decimal;
  tradeStep: Decimal;
  margin: MarginBasis;
  stopOutLevel: Decimal;
  indicators: IndicatorSpec[];
  candles: Candle[];
  priceBars: PriceBar[];
};

type LoopState = {
  cash: Decimal;
  held: OpenOperation | null;
  pending: PendingEntry | null;
  opened: number;
  closed: ClosedOperation[];
  missed: ForexMissedEntry[];
  marks: Mark[];
  notes: Note[];
  swapBookingsRoundedToZero: number;
  intrabarStopAssumedBars: number;
  negativeCash: boolean;
  firstTradableSession: SessionDate | null;
};

function periodDateError(date: SessionDate, path: string): EngineError | null {
  if (!parseSessionDate(date)) return invalidInput(path, "not a date");
  if (date < FIRST_PERIOD_DATE || date > LAST_PERIOD_DATE) {
    return invalidInput(path, `must be from ${FIRST_PERIOD_DATE} to ${LAST_PERIOD_DATE}`);
  }
  return null;
}

function underConfig(error: EngineError | null): EngineError | null {
  return error?.code === "invalid_input" ? { ...error, path: `config.${error.path}` } : error;
}

function slotsPerSession(timeframe: ForexStrategyDefinition["timeframe"]): number {
  switch (timeframe) {
    case "60m":
      return 24;
    case "240m":
      return 6;
    case "D1":
      return 1;
  }
}

// The curve, the walk-forward windows and the missing-bar count all scale with the period's
// slots, not with the bars a view holds: two bars decades apart must not buy a curve of decades.
const MAX_PERIOD_SLOTS = 2 * MAX_FOREX_BACKTEST_BARS;

function periodSpanError(
  period: ForexBacktestConfig["period"],
  timeframe: ForexStrategyDefinition["timeframe"],
): EngineError | null {
  const perSession = slotsPerSession(timeframe);
  let slots = 0;
  for (let date = period.from; date <= period.to; date = addDays(date, 1)) {
    if (forexSessionExists(date)) slots += perSession;
    if (slots > MAX_PERIOD_SLOTS) {
      return invalidInput(
        "config.period",
        `the period holds more than ${String(MAX_PERIOD_SLOTS)} slots of the strategy's timeframe`,
      );
    }
  }
  return null;
}

// Every operation's id repeats the strategy id, so its length multiplies into the run's output.
const MAX_STRATEGY_ID_LENGTH = 128;

function configError(config: ForexBacktestConfig): EngineError | null {
  const { period } = config;
  const periodError =
    periodDateError(period.from, "config.period.from") ??
    periodDateError(period.to, "config.period.to");
  if (periodError) return periodError;
  if (period.from > period.to) {
    return invalidInput("config.period", "from must not be after to");
  }
  if (!Number.isSafeInteger(config.initialCapital) || config.initialCapital <= 0) {
    return invalidInput("config.initialCapital", "must be a positive whole number of minor units");
  }
  const id: unknown = config.strategy.id;
  if (typeof id !== "string" || id.length < 1 || id.length > MAX_STRATEGY_ID_LENGTH) {
    return invalidInput(
      "config.strategy.id",
      `must be from 1 to ${String(MAX_STRATEGY_ID_LENGTH)} characters`,
    );
  }
  const invalid =
    instrumentError(config.instrument, "config.instrument") ??
    underConfig(accountError(config.account));
  if (invalid) return invalid;
  if (config.instrument.spreadPips === undefined) {
    return invalidInput(
      "config.instrument.spreadPips",
      "a backtest needs the spread it pays at every fill",
    );
  }
  if (!parseDecimalInput(config.slippagePips)?.gte(0)) {
    return invalidInput("config.slippagePips", "slippage must be a decimal of zero or more pips");
  }
  const windowSessions = config.walkForward?.windowSessions;
  if (
    windowSessions !== undefined &&
    !(Number.isSafeInteger(windowSessions) && windowSessions > 0)
  ) {
    return invalidInput(
      "config.walkForward.windowSessions",
      "a walk-forward window must be a positive whole number of sessions",
    );
  }
  return (
    forexDefinitionError(config.strategy.definition) ??
    periodSpanError(period, config.strategy.definition.timeframe)
  );
}

// ADR-0089 section 5: the run ends at the close of the last forex session at or before
// `period.to`.
export function periodEnd(to: SessionDate): Instant {
  for (let date = to; ; date = addDays(date, -1)) {
    const session = forexSessionForDate(date);
    if (session) return session.close;
  }
}

// ADR-0089 section 5 ("The candle guard"): each bar is exactly one slot of its session at the
// strategy's timeframe, so a bar's open instant is that slot's open.
function barsOf(
  candles: readonly Candle[],
  pair: string,
  timeframe: ForexStrategyDefinition["timeframe"],
  end: Instant,
): Result<Bar[]> {
  const bars: Bar[] = [];
  const slotOpensBySession = new Map<SessionDate, Map<number, Instant>>();
  const slotOpensOf = (date: SessionDate): Map<number, Instant> => {
    let opens = slotOpensBySession.get(date);
    if (!opens) {
      const session = assertPresent(
        forexSessionForDate(date),
        "walkForexBars: forexViewError admits only candles of a forex session",
      );
      opens = new Map(
        forexCandleSlotsOf(session, timeframe).map((slot) => [instantMs(slot.close), slot.open]),
      );
      slotOpensBySession.set(date, opens);
    }
    return opens;
  };
  for (const [index, candle] of candles.entries()) {
    if (candle.ticker !== pair || candle.timeframe !== timeframe || isAfter(candle.asOf, end)) {
      continue;
    }
    const open = slotOpensOf(candle.session).get(instantMs(candle.asOf));
    if (!open) {
      return err(
        invalidInput(
          `view.candles[${String(index)}].asOf`,
          `a ${timeframe} bar must close one of its session's ${timeframe} slots`,
        ),
      );
    }
    bars.push({ candle, open });
  }
  if (bars.length > MAX_FOREX_BACKTEST_BARS) {
    return err(
      invalidInput(
        "view.candles",
        `more than ${String(MAX_FOREX_BACKTEST_BARS)} ${timeframe} bars of ${pair} up to the period's end`,
      ),
    );
  }
  return {
    ok: true,
    value: bars.sort((a, b) => instantMs(a.candle.asOf) - instantMs(b.candle.asOf)),
  };
}

function levelSpecs(level: ForexLevel): IndicatorSpec[] {
  switch (level.kind) {
    case "atr":
      return [{ kind: "atr", length: level.length }];
    case "indicator":
      return [level.indicator];
    case "pips":
      return [];
  }
}

function exitRuleSpecs(rule: ForexExitRule): IndicatorSpec[] {
  switch (rule.kind) {
    case "stop":
    case "target":
      return levelSpecs(rule.level);
    case "condition":
      return collectSpecsFromCondition(rule.condition);
    case "opposite_signal":
    case "time":
      return [];
  }
}

function definedSides(definition: ForexStrategyDefinition): [SideName, ForexSideRules][] {
  return SIDE_NAMES.flatMap((name) => {
    const rules = definition[name];
    return rules ? [[name, rules] as [SideName, ForexSideRules]] : [];
  });
}

function levelOf(rules: ForexSideRules, kind: "stop" | "target"): ForexLevel | null {
  for (const rule of rules.exit) {
    if ((rule.kind === "stop" || rule.kind === "target") && rule.kind === kind) return rule.level;
  }
  return null;
}

function stopLevelOf(rules: ForexSideRules): ForexLevel {
  return assertPresent(levelOf(rules, "stop"), "walkForexBars: coherence gives each side one stop");
}

function readingOf(readings: Readings, spec: IndicatorSpec): DecimalString | null {
  return assertDefined(
    readings.get(indicatorSpecKey(spec)),
    "walkForexBars: every spec the definition uses is read at each bar",
  );
}

function readingsAt(loop: Loop, position: number): BarReadings {
  const readings = forexReadingsAt(loop.indicators, loop.priceBars, position, loop.pipetteScale);
  const candle = assertDefined(loop.candles[position], "walkForexBars: a bar at each position");
  return {
    readings,
    context: {
      candle,
      indicatorValues: {
        get: (key) => {
          const value = readings.get(key);
          return value ? parseDecimal(value) : null;
        },
      },
    },
  };
}

function isTrue(condition: Condition, bar: BarReadings): boolean {
  return evaluateCondition(condition, bar.context) === "true";
}

// ADR-0089 section 5, step 5: an `atr` or `pips` level is a distance in price units at the
// pipette scale, applied at the fill; an `indicator` level is the price read at the signal bar.
function signalLevel(loop: Loop, level: ForexLevel, readings: Readings): ForexSignalLevel | null {
  switch (level.kind) {
    case "pips":
      return {
        kind: "distance",
        distance: toDecimalString(parseDecimal(level.pips).times(loop.pipSize), loop.pipetteScale),
      };
    case "atr": {
      const atr = readingOf(readings, { kind: "atr", length: level.length });
      return atr === null
        ? null
        : {
            kind: "distance",
            distance: toDecimalString(
              parseDecimal(atr).times(parseDecimal(level.multiple)),
              loop.pipetteScale,
            ),
          };
    }
    case "indicator": {
      const price = readingOf(readings, level.indicator);
      return price === null ? null : { kind: "level", price };
    }
  }
}

function entryLevels(loop: Loop, rules: ForexSideRules, readings: Readings): EntryLevels | null {
  const stop = signalLevel(loop, stopLevelOf(rules), readings);
  if (!stop) return null;
  const targetLevel = levelOf(rules, "target");
  if (!targetLevel) return { stop, target: null };
  const target = signalLevel(loop, targetLevel, readings);
  return target ? { stop, target } : null;
}

function levelPrice(
  level: ForexSignalLevel,
  side: Side,
  role: "stop" | "target",
  reference: Decimal,
): Decimal {
  switch (level.kind) {
    case "level":
      return parseDecimal(level.price);
    case "distance": {
      const distance = parseDecimal(level.distance);
      const below = (side === "buy") === (role === "stop");
      return below ? reference.sub(distance) : reference.add(distance);
    }
  }
}

function sidesSignalling(loop: Loop, bar: BarReadings): SideName[] {
  return definedSides(loop.definition)
    .filter(([, rules]) => isTrue(rules.entry, bar))
    .map(([name]) => name);
}

function sideRules(loop: Loop, side: SideName): ForexSideRules {
  return assertDefined(loop.definition[side], `walkForexBars: ${side} is defined`);
}

function routeAt(
  loop: Loop,
  state: LoopState,
  at: Instant,
  ownPrice: Decimal,
): Result<ConversionRouteStep[]> {
  const route = findConversionRoute(loop.view, loop.pair, loop.currency, at);
  if (!route) {
    return err(insufficientForexData(at, conversionCandidates(loop.pair, loop.currency)));
  }
  state.notes.push(
    ...staleStepNotes(
      conversionSteps(route, { price: ownPrice, pipSize: loop.pipSize, stale: null }, at),
    ),
  );
  return { ok: true, value: route };
}

// ADR-0089 section 6: `buy = M + s / 2 + g`, `sell = M - s / 2 - g`.
function fillPrice(loop: Loop, side: Side, reference: Decimal, fill: FillKind): Decimal {
  const cost = fillCosts(fill);
  const paid = loop.spread.div(2).times(cost.halfSpreads).add(loop.slippage.times(cost.slippages));
  return side === "buy" ? reference.add(paid) : reference.sub(paid);
}

function fillCosts(fill: FillKind): { halfSpreads: number; slippages: number } {
  switch (fill) {
    case "market":
      return { halfSpreads: 1, slippages: 1 };
    case "limit":
      return { halfSpreads: 1, slippages: 0 };
    case "valuation":
      return { halfSpreads: 0, slippages: 0 };
  }
}

// ADR-0089 section 5, step 3: every rollover `r` with `swapBookedThrough < r <= upTo` is booked
// once, by the same one-rollover booking `markForexAccount` sums.
function bookSwapThrough(
  loop: Loop,
  state: LoopState,
  operation: OpenOperation,
  upTo: Instant,
): EngineError | null {
  const swap = loop.instrument.swap;
  if (!swap) return null;
  for (const rollover of forexRolloversInRange(operation.swapBookedThrough, upTo)) {
    const booking = bookRollover(
      loop.view,
      { instrument: loop.instrument, side: operation.side, units: operation.units },
      swap,
      loop.currency,
      rollover,
    );
    if (booking.kind === "no_price") return insufficientForexData(rollover.at, loop.referenced);
    operation.swapNights += booking.nights;
    operation.swapAmount = operation.swapAmount.add(booking.amount);
    state.notes.push(...booking.notes);
    if (booking.roundedToZero) state.swapBookingsRoundedToZero += 1;
    operation.swapBookedThrough = rollover.at;
  }
  return null;
}

function missEntry(
  state: LoopState,
  pending: PendingEntry,
  reason: ForexMissedEntry["reason"],
): void {
  state.missed.push({ signalAt: pending.signalAt, side: SIDE_OF[pending.side], reason });
}

// Step 1, the entry: a market fill from the bar's open mid, sized by risk on the equity at the
// signal bar's close (ADR-0089 section 6).
function openOperation(
  loop: Loop,
  state: LoopState,
  pending: PendingEntry,
  bar: Bar,
): EngineError | null {
  const side = SIDE_OF[pending.side];
  const entryReference = parseDecimal(bar.candle.open);
  const stop = levelPrice(pending.levels.stop, side, "stop", entryReference);
  const target = pending.levels.target
    ? levelPrice(pending.levels.target, side, "target", entryReference)
    : null;
  const losing = (level: Decimal): boolean =>
    side === "buy" ? level.lt(entryReference) : level.gt(entryReference);
  const winning = (level: Decimal): boolean =>
    side === "buy" ? level.gt(entryReference) : level.lt(entryReference);
  if (!losing(stop) || (target && !winning(target))) {
    missEntry(state, pending, "levels_crossed");
    return null;
  }
  const capital = toMajorUnits(pending.capital, loop.currency);
  if (capital.lte(0)) {
    missEntry(state, pending, "unsizeable");
    return null;
  }
  const route = routeAt(loop, state, bar.open, entryReference);
  if (!route.ok) return route.error;
  const roundTrip = loop.spread.add(loop.slippage.times(2));
  const riskOf = (units: Decimal): Decimal =>
    riskAmount(entryReference, stop, roundTrip, units, conversionRatio(route.value, stop));
  const sized = unitsByRisk({
    budget: capital.times(loop.fraction),
    riskOf,
    capital,
    marginOf: (units) =>
      marginRequired(
        notionalAmount(units, entryReference, conversionRatio(route.value, entryReference)),
        loop.margin,
      ),
    step: loop.tradeStep,
  });
  if (sized.units.isZero()) {
    missEntry(state, pending, "unsizeable");
    return null;
  }
  if (sized.units.gt(MAX_FOREX_UNITS)) {
    return invalidInput(
      "config.initialCapital",
      `an operation sized on the equity at ${pending.signalAt} exceeds 100,000,000 units`,
    );
  }
  state.opened += 1;
  state.held = {
    id: `${loop.strategyId}:${loop.pair}:${String(state.opened)}`,
    sideName: pending.side,
    side,
    units: sized.units,
    signalAt: pending.signalAt,
    openedAt: bar.open,
    entryReference,
    entry: fillPrice(loop, side, entryReference, "market"),
    stop,
    target,
    risk: roundToMinorUnits(riskOf(sized.units), loop.currency),
    limitedBy: sized.limitedBy,
    barsHeld: 0,
    exitQueued: null,
    swapNights: 0,
    swapAmount: new Decimal(0),
    swapBookedThrough: bar.open,
  };
  return null;
}

// `readAt` is the instant the swap is booked through and other pairs are read at: the fill's
// own for a market exit and the `period_end` valuation, the bar's open for an exit inside the bar
// (ADR-0089 section 5, step 3; section 8 reads other pairs there too).
type Close = {
  at: Instant;
  reference: Decimal;
  reason: ForexCloseReason;
  fill: FillKind;
  readAt: Instant;
};

// ADR-0089 section 6's figures, each rounded once, with `c` the conversion at the exit: its own
// step at the exit's reference mid, any other pair at its reading visible at `readAt`.
function closeOperation(
  loop: Loop,
  state: LoopState,
  operation: OpenOperation,
  close: Close,
): EngineError | null {
  const booked = bookSwapThrough(loop, state, operation, close.readAt);
  if (booked) return booked;
  const route = routeAt(loop, state, close.readAt, close.reference);
  if (!route.ok) return route.error;
  const c = conversionRatio(route.value, close.reference);
  const { units } = operation;
  const exit = fillPrice(loop, CLOSING_SIDE[operation.side], close.reference, close.fill);
  const round = (amount: Decimal): Decimal => roundToMinorUnits(amount, loop.currency);
  const pricePnl = round(priceMoveAmount(operation.side, operation.entry, exit, units, c));
  const entryFill = fillCosts("market");
  const exitFill = fillCosts(close.fill);
  const swap = loop.instrument.swap ? operation.swapAmount : null;
  const pnl = pricePnl.add(swap ?? 0);
  state.cash = state.cash.add(pnl);
  // ADR-0089 section 5, step 6: the period_end close is a valuation, not a trade, and the run
  // does not go on after it; `non_positive_equity` reports a run that ends below zero.
  if (state.cash.lt(0) && close.reason !== "period_end") state.negativeCash = true;
  state.closed.push({
    operation,
    closedAt: close.at,
    exitReference: close.reference,
    exit,
    closeReason: close.reason,
    pricePnl,
    swap,
    spread: round(
      spreadCostAmount(
        loop.spread.div(2).times(entryFill.halfSpreads + exitFill.halfSpreads),
        units,
        c,
      ),
    ),
    slippage: round(
      spreadCostAmount(loop.slippage.times(entryFill.slippages + exitFill.slippages), units, c),
    ),
    pnl,
  });
  state.held = null;
  return null;
}

// Step 4: equity is cash plus the held operation's P&L at the bar's close mid with its bookings
// so far, the formula `markForexAccount` uses.
function markBar(loop: Loop, state: LoopState, bar: Bar): Result<Decimal> {
  const held = state.held;
  let unrealized = new Decimal(0);
  if (held) {
    const booked = bookSwapThrough(loop, state, held, bar.candle.asOf);
    if (booked) return err(booked);
    const close = parseDecimal(bar.candle.close);
    const route = routeAt(loop, state, bar.candle.asOf, close);
    if (!route.ok) return route;
    unrealized = roundToMinorUnits(
      priceMoveAmount(
        held.side,
        held.entry,
        close,
        held.units,
        conversionRatio(route.value, close),
      ),
      loop.currency,
    ).add(held.swapAmount);
  }
  const equity = state.cash.add(unrealized);
  state.marks.push({
    session: bar.candle.session,
    at: bar.candle.asOf,
    cash: state.cash,
    equity,
    held: held !== null,
  });
  return { ok: true, value: equity };
}

function marketExit(
  loop: Loop,
  operation: OpenOperation,
  bar: BarReadings,
): MarketExitReason | null {
  for (const rule of sideRules(loop, operation.sideName).exit) {
    switch (rule.kind) {
      case "stop":
      case "target":
        break;
      case "condition":
        if (isTrue(rule.condition, bar)) return "condition";
        break;
      case "opposite_signal":
        if (isTrue(sideRules(loop, OTHER_SIDE[operation.sideName]).entry, bar)) {
          return "opposite_signal";
        }
        break;
      case "time":
        if (operation.barsHeld >= rule.bars) return "time";
        break;
    }
  }
  return null;
}

type Signal = { at: Instant; readings: BarReadings; capital: Decimal };

function queueEntry(loop: Loop, state: LoopState, side: SideName, signal: Signal): void {
  const levels = entryLevels(loop, sideRules(loop, side), signal.readings.readings);
  if (levels) {
    state.pending = { side, signalAt: signal.at, levels, capital: signal.capital };
  }
}

// Step 5: a decision at the bar's close, read only from readings at this bar, executed at the
// next bar's open.
function queueOrders(loop: Loop, state: LoopState, signal: Signal): void {
  const held = state.held;
  if (held) {
    const reason = marketExit(loop, held, signal.readings);
    held.exitQueued = reason;
    if (reason === "opposite_signal") queueEntry(loop, state, OTHER_SIDE[held.sideName], signal);
    return;
  }
  // ADR-0089 section 9: before the first tradable bar the run is warm-up, flat at
  // `initialCapital`; a signal there is neither taken nor recorded, as an `unknown` condition is.
  if (state.firstTradableSession === null) return;
  const signalling = sidesSignalling(loop, signal.readings);
  const [side] = signalling;
  if (signalling.length > 1) {
    state.missed.push({ signalAt: signal.at, side: null, reason: "conflicting_sides" });
  } else if (side) {
    queueEntry(loop, state, side, signal);
  }
}

function signalIndicators(rules: ForexSideRules, readings: Readings): IndicatorReading[] {
  const targetLevel = levelOf(rules, "target");
  const specs = dedupeIndicatorSpecs([
    ...collectSpecsFromCondition(rules.entry),
    ...levelSpecs(stopLevelOf(rules)),
    ...(targetLevel ? levelSpecs(targetLevel) : []),
  ]);
  return specs.map((indicator) => ({ indicator, value: readingOf(readings, indicator) }));
}

// Step 6: the entry the last bar signals, read as if flat; `null` when no side or both sides
// signal, or when a level's reading is `null`.
function signalAtEnd(
  loop: Loop,
  state: LoopState,
  bar: Bar,
  readings: BarReadings,
): ForexEntrySignal | null {
  if (state.firstTradableSession === null) return null;
  const signalling = sidesSignalling(loop, readings);
  const [side] = signalling;
  if (!side || signalling.length > 1) return null;
  const rules = sideRules(loop, side);
  const levels = entryLevels(loop, rules, readings.readings);
  if (!levels) return null;
  return {
    side: SIDE_OF[side],
    at: bar.candle.asOf,
    session: bar.candle.session,
    stop: levels.stop,
    target: levels.target,
    indicators: signalIndicators(rules, readings.readings),
  };
}

function moneyFigures<T extends Record<string, Decimal>>(
  figures: T,
  currency: ForexAccountCurrency,
): Result<{ [K in keyof T]: AccountMoney }> {
  const money: Record<string, AccountMoney> = {};
  for (const [figure, minorUnits] of Object.entries(figures)) {
    const checked = accountMoneyOf(minorUnits, currency, "view.candles", figure);
    if (!checked.ok) return checked;
    money[figure] = checked.value;
  }
  return { ok: true, value: money as { [K in keyof T]: AccountMoney } };
}

function simulatedOperation(loop: Loop, closed: ClosedOperation): Result<ForexSimulatedOperation> {
  const { operation } = closed;
  const money = moneyFigures(
    {
      risk: operation.risk,
      pricePnl: closed.pricePnl,
      swap: closed.swap ?? new Decimal(0),
      spread: closed.spread,
      slippage: closed.slippage,
      pnl: closed.pnl,
    },
    loop.currency,
  );
  if (!money.ok) return money;
  const price = (value: Decimal): DecimalString => forexPriceString(value, loop.pipSize);
  const swap: ForexSwapAccrual | null =
    closed.swap === null ? null : { nights: operation.swapNights, amount: money.value.swap };
  return {
    ok: true,
    value: {
      id: operation.id,
      side: operation.side,
      units: operation.units.toNumber() as ForexUnits,
      lots: lotsString(operation.units),
      signalAt: operation.signalAt,
      openedAt: operation.openedAt,
      entryReference: price(operation.entryReference),
      entry: price(operation.entry),
      stop: price(operation.stop),
      target: operation.target ? price(operation.target) : null,
      risk: money.value.risk,
      limitedBy: operation.limitedBy,
      closedAt: closed.closedAt,
      exitReference: price(closed.exitReference),
      exit: price(closed.exit),
      closeReason: closed.closeReason,
      pricePnl: money.value.pricePnl,
      swap,
      spread: money.value.spread,
      slippage: money.value.slippage,
      pnl: money.value.pnl,
    },
  };
}

// Step 1: the exit queued at the previous bar's close fills at this bar's open, then the queued
// entry fills there too (a reversal is both).
function fillAtOpen(loop: Loop, state: LoopState, bar: Bar): EngineError | null {
  const queuedExit = state.held?.exitQueued;
  if (state.held && queuedExit) {
    const closed = closeOperation(loop, state, state.held, {
      at: bar.open,
      reference: parseDecimal(bar.candle.open),
      reason: queuedExit,
      fill: "market",
      readAt: bar.open,
    });
    if (closed) return closed;
  }
  const pending = state.pending;
  state.pending = null;
  return pending ? openOperation(loop, state, pending, bar) : null;
}

type Touch = { reason: "stop" | "target"; reference: Decimal; atOpen: boolean };

// Whether `price` has reached the operation's stop or target level, from the side the level
// rests on, the same rule `levelPrice` places levels by.
function reaches(side: Side, role: "stop" | "target", price: Decimal, level: Decimal): boolean {
  const below = (side === "buy") === (role === "stop");
  return below ? price.lte(level) : price.gte(level);
}

// ADR-0089 section 7. Rules 1 and 2 read the bar's open; rule 3 assumes the stop came first and
// counts the bar; rule 4 is whichever the range reached.
function touchInBar(state: LoopState, operation: OpenOperation, candle: Candle): Touch | null {
  const { side, stop, target } = operation;
  const open = parseDecimal(candle.open);
  if (reaches(side, "stop", open, stop)) return { reason: "stop", reference: open, atOpen: true };
  if (target && reaches(side, "target", open, target)) {
    return { reason: "target", reference: target, atOpen: true };
  }
  const adverse = parseDecimal(side === "buy" ? candle.low : candle.high);
  const favourable = parseDecimal(side === "buy" ? candle.high : candle.low);
  const targetReached = target !== null && reaches(side, "target", favourable, target);
  if (reaches(side, "stop", adverse, stop)) {
    if (targetReached) state.intrabarStopAssumedBars += 1;
    return { reason: "stop", reference: stop, atOpen: false };
  }
  return targetReached ? { reason: "target", reference: target, atOpen: false } : null;
}

// ADR-0088 section 6's test on rounded money, as `markForexAccount` reads it, with the operation
// marked at `price`: its own conversion step there, other pairs at their reading visible at `at`.
function stoppedOutAt(
  loop: Loop,
  state: LoopState,
  operation: OpenOperation,
  price: Decimal,
  at: Instant,
): Result<boolean> {
  const route = routeAt(loop, state, at, price);
  if (!route.ok) return route;
  const c = conversionRatio(route.value, price);
  const round = (amount: Decimal): Decimal => roundToMinorUnits(amount, loop.currency);
  const equity = state.cash
    .add(round(priceMoveAmount(operation.side, operation.entry, price, operation.units, c)))
    .add(operation.swapAmount);
  const usedMargin = round(marginRequired(notionalAmount(operation.units, price, c), loop.margin));
  // `markForexAccount`'s rule: a used margin of zero minor units has no margin level to fall.
  if (usedMargin.isZero()) return { ok: true, value: false };
  return { ok: true, value: equity.lte(loop.stopOutLevel.times(usedMargin)) };
}

function closeInsideBar(
  loop: Loop,
  state: LoopState,
  operation: OpenOperation,
  bar: Bar,
  exit: { reason: "stop" | "target" | "stop_out"; reference: Decimal },
): EngineError | null {
  return closeOperation(loop, state, operation, {
    at: bar.candle.asOf,
    reference: exit.reference,
    reason: exit.reason,
    fill: exit.reason === "target" ? "limit" : "market",
    readAt: bar.open,
  });
}

// Step 2: section 7's stop and target, then section 8's stop-out. The account is tested at the
// stop's own reference when the bar reaches the stop, else at the bar's adverse extreme; out
// there, it closes at the extreme. A target the bar opened through filled at the bar's first
// price, before any extreme, so no test is made on that bar.
function exitInsideBar(
  loop: Loop,
  state: LoopState,
  operation: OpenOperation,
  bar: Bar,
): EngineError | null {
  const booked = bookSwapThrough(loop, state, operation, bar.open);
  if (booked) return booked;
  const touch = touchInBar(state, operation, bar.candle);
  if (touch?.reason === "target" && touch.atOpen) {
    return closeInsideBar(loop, state, operation, bar, touch);
  }
  const extreme = parseDecimal(operation.side === "buy" ? bar.candle.low : bar.candle.high);
  const testAt = touch?.reason === "stop" ? touch.reference : extreme;
  const out = stoppedOutAt(loop, state, operation, testAt, bar.open);
  if (!out.ok) return out.error;
  if (out.value) {
    // A bar that opened through the stop was out at its first price, where the stop itself
    // would have filled; one that reached either level later is out at its extreme (ADR-0088
    // section 6).
    const reference = touch?.reason === "stop" && touch.atOpen ? touch.reference : extreme;
    return closeInsideBar(loop, state, operation, bar, { reason: "stop_out", reference });
  }
  return touch ? closeInsideBar(loop, state, operation, bar, touch) : null;
}

// Steps 1 to 4 of one bar; the readings at its close are what steps 5 and 6 decide on.
function stepBar(
  loop: Loop,
  state: LoopState,
  bar: Bar,
  position: number,
): Result<{ equity: Decimal; readings: BarReadings }> {
  const filled = fillAtOpen(loop, state, bar);
  if (filled) return err(filled);
  if (state.held) {
    const exited = exitInsideBar(loop, state, state.held, bar);
    if (exited) return err(exited);
  }
  if (state.held) state.held.barsHeld += 1;
  const equity = markBar(loop, state, bar);
  if (!equity.ok) return equity;
  const readings = readingsAt(loop, position);
  if (
    state.firstTradableSession === null &&
    [...readings.readings.values()].every((reading) => reading !== null)
  ) {
    state.firstTradableSession = bar.candle.session;
  }
  return { ok: true, value: { equity: equity.value, readings } };
}

function walkBars(
  loop: Loop,
  state: LoopState,
  bars: readonly Bar[],
  first: number,
): Result<ForexEntrySignal | null> {
  const last = bars.length - 1;
  for (let position = first; position < last; position += 1) {
    const bar = assertDefined(bars[position], "walkForexBars: a bar at each position");
    const stepped = stepBar(loop, state, bar, position);
    if (!stepped.ok) return stepped;
    const { equity, readings } = stepped.value;
    queueOrders(loop, state, { at: bar.candle.asOf, readings, capital: equity });
  }
  const bar = assertDefined(bars[last], "walkForexBars: a last bar");
  const stepped = stepBar(loop, state, bar, last);
  if (!stepped.ok) return stepped;
  if (state.held) {
    const closed = closeOperation(loop, state, state.held, {
      at: bar.candle.asOf,
      reference: parseDecimal(bar.candle.close),
      reason: "period_end",
      fill: "valuation",
      readAt: bar.candle.asOf,
    });
    // The mark at this same instant has already booked every rollover through it and found the
    // conversion route, so the valuation has nothing left that can be missing.
    invariant(closed === null, "walkForexBars: a period_end valuation cannot fail");
  }
  return { ok: true, value: signalAtEnd(loop, state, bar, stepped.value.readings) };
}

function loopResult(
  loop: Loop,
  state: LoopState,
  signal: ForexEntrySignal | null,
  missingBars: number,
): Result<ForexBarLoop> {
  const operations: ForexSimulatedOperation[] = [];
  for (const closed of state.closed) {
    const operation = simulatedOperation(loop, closed);
    if (!operation.ok) return operation;
    operations.push(operation.value);
  }
  const marks: ForexBarMark[] = [];
  for (const mark of state.marks) {
    const money = moneyFigures({ cash: mark.cash, equity: mark.equity }, loop.currency);
    if (!money.ok) return money;
    marks.push({ session: mark.session, at: mark.at, ...money.value, held: mark.held });
  }
  return {
    ok: true,
    value: {
      operations,
      missedEntries: state.missed,
      marks,
      signalAtEnd: signal,
      notes: orderedNotes(state.notes),
      swapBookingsRoundedToZero: state.swapBookingsRoundedToZero,
      intrabarStopAssumedBars: state.intrabarStopAssumedBars,
      negativeCash: state.negativeCash,
      firstTradableSession: state.firstTradableSession,
      missingBars,
    },
  };
}

// ADR-0089 section 5 ("Gaps"): the slots between the first and last bar of the period with no
// bar. Each bar is exactly one slot (the candle guard), so the count is slots less bars.
function missingBars(
  period: readonly Bar[],
  timeframe: ForexStrategyDefinition["timeframe"],
): number {
  const first = assertDefined(period[0], "walkForexBars: a first bar of the period");
  const last = assertDefined(period.at(-1), "walkForexBars: a last bar of the period");
  const slots = forexCandleSlotsInRange(
    forexSessionsInRange(first.candle.session, last.candle.session),
    timeframe,
  ).filter(
    (slot) =>
      instantMs(slot.close) >= instantMs(first.candle.asOf) &&
      instantMs(slot.close) <= instantMs(last.candle.asOf),
  );
  return slots.length - period.length;
}

function definitionIndicators(definition: ForexStrategyDefinition): IndicatorSpec[] {
  return dedupeIndicatorSpecs(
    definedSides(definition).flatMap(([, rules]) => [
      ...collectSpecsFromCondition(rules.entry),
      ...rules.exit.flatMap(exitRuleSpecs),
    ]),
  );
}

// ADR-0089 sections 5 and 6: the bar loop with its costs. It reads `view.calendar` nowhere;
// sessions, slots and rollovers come from the rule.
export function walkForexBars(input: RunForexBacktestInput): Result<ForexBarLoop> {
  const { view, config } = input;
  const invalid = configError(config);
  if (invalid) return err(invalid);

  const { instrument, period } = config;
  const definition = config.strategy.definition;
  const pair = instrument.pair;
  const currency = config.account.currency;
  const end = periodEnd(period.to);
  const referenced = referencedInstruments([pair], currency);
  const viewError = forexViewError(view, new Set(referenced), end);
  if (viewError) return err(viewError);

  const bars = barsOf(view.candles, pair, definition.timeframe, end);
  if (!bars.ok) return bars;
  const first = bars.value.findIndex((bar) => bar.candle.session >= period.from);
  if (first === -1) {
    return err({
      code: "insufficient_data",
      needed: {
        from: newYork17ToInstant(addDays(period.from, -1)),
        to: end,
        instruments: [pair],
        timeframes: [definition.timeframe],
        collections: ["candles"],
      },
    });
  }
  // Each reading costs its own window whatever history precedes it, so the bars walked, from
  // the period's first bar to its end, are what a run pays for; its warm-up bars are only read.
  const indicators = definitionIndicators(definition);
  const tooMuchWork = readingWorkError(indicators, bars.value.length - first);
  if (tooMuchWork) return err(tooMuchWork);

  const pipSize = pipSizeOf(instrument);
  const spreadPips = assertDefined(instrument.spreadPips, "walkForexBars: a spread is required");
  const loop: Loop = {
    strategyId: config.strategy.id,
    definition,
    view,
    instrument,
    pair,
    currency,
    referenced,
    pipSize,
    pipetteScale: pipetteScaleOf(pipSize),
    spread: parseDecimal(spreadPips).times(pipSize),
    slippage: parseDecimal(config.slippagePips).times(pipSize),
    fraction: parseDecimal(definition.sizing.fraction),
    tradeStep: new Decimal(instrument.minimumTradeSize ?? forexDefaults.minimumTradeSize),
    margin: resolveMarginBasis(instrument),
    stopOutLevel: new Decimal(config.account.stopOutLevel ?? forexDefaults.stopOutLevel),
    indicators,
    candles: bars.value.map((bar) => bar.candle),
    priceBars: toPriceBars(bars.value.map((bar) => bar.candle)),
  };
  const state: LoopState = {
    cash: new Decimal(config.initialCapital),
    held: null,
    pending: null,
    opened: 0,
    closed: [],
    missed: [],
    marks: [],
    notes: [],
    swapBookingsRoundedToZero: 0,
    intrabarStopAssumedBars: 0,
    negativeCash: false,
    firstTradableSession: null,
  };
  const atEnd = walkBars(loop, state, bars.value, first);
  if (!atEnd.ok) return atEnd;
  return loopResult(
    loop,
    state,
    atEnd.value,
    missingBars(bars.value.slice(first), definition.timeframe),
  );
}
