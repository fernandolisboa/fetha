import Decimal from "decimal.js";
import type {
  Condition,
  DecimalString,
  ForexAccountCurrency,
  ForexExitRule,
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
  type AccountMoney,
  type Candle,
  type EngineError,
  type IndicatorReading,
  type Result,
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
import { assertDefined, assertPresent } from "../invariant";
import { forexCandleSlotsOf, forexSessionForDate } from "./calendar";
import { referencedInstruments } from "./conversion";
import {
  MAX_FOREX_BACKTEST_BARS,
  type ForexBacktestConfig,
  type ForexCloseReason,
  type ForexEntrySignal,
  type ForexMissedEntry,
  type ForexSignalLevel,
  type ForexSimulatedOperation,
  type RunForexBacktestInput,
} from "./forex-backtest-types";
import { accountError, instrumentError } from "./forex-input";
import { forexReadingsAt } from "./forex-readings";
import { forexViewError } from "./forex-view";
import { accountMoneyOf, roundToMinorUnits } from "./money";
import { priceMoveAmount, riskAmount, type ConversionRatio } from "./position-math";
import { forexPriceString, pipetteScaleOf } from "./price-reading";
import { lotsString, pipSizeOf } from "./shared";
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
};

const FIRST_PERIOD_DATE = "1987-01-01";
const LAST_PERIOD_DATE = "2099-12-31";

type SideName = "long" | "short";
const SIDE_NAMES = ["long", "short"] as const satisfies readonly SideName[];
const SIDE_OF: Record<SideName, Side> = { long: "buy", short: "sell" };
const OTHER_SIDE: Record<SideName, SideName> = { long: "short", short: "long" };

type MarketExitReason = Extract<ForexCloseReason, "condition" | "opposite_signal" | "time">;

type Bar = { candle: Candle; open: Instant };

type Readings = ReadonlyMap<string, DecimalString | null>;
type BarReadings = { readings: Readings; context: ConditionContext };

type EntryLevels = { stop: ForexSignalLevel; target: ForexSignalLevel | null };
type PendingEntry = { side: SideName; signalAt: Instant; levels: EntryLevels };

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
  barsHeld: number;
  exitQueued: MarketExitReason | null;
};

type ClosedOperation = {
  operation: OpenOperation;
  closedAt: Instant;
  exitReference: Decimal;
  exit: Decimal;
  closeReason: ForexCloseReason;
  pricePnl: Decimal;
  pnl: Decimal;
};

type Mark = { session: SessionDate; at: Instant; cash: Decimal; equity: Decimal; held: boolean };

type Loop = {
  strategyId: string;
  definition: ForexStrategyDefinition;
  pair: string;
  currency: ForexAccountCurrency;
  pipSize: Decimal;
  pipetteScale: number;
  unitsPerOperation: Decimal;
  indicators: IndicatorSpec[];
  candles: Candle[];
};

type LoopState = {
  cash: Decimal;
  held: OpenOperation | null;
  pending: PendingEntry | null;
  opened: number;
  closed: ClosedOperation[];
  missed: ForexMissedEntry[];
  marks: Mark[];
};

// Each figure the loop reports is quoted in the pair's quote currency, which these runs keep
// equal to the account currency; converting another quote currency arrives with the costs of
// ADR-0089 section 6.
const UNCONVERTED: ConversionRatio = { numerator: new Decimal(1), denominator: new Decimal(1) };
const NO_SPREAD = new Decimal(0);

function periodDateError(date: SessionDate, path: string): EngineError | null {
  if (!parseSessionDate(date)) return invalidInput(path, `not a date: ${date}`);
  if (date < FIRST_PERIOD_DATE || date > LAST_PERIOD_DATE) {
    return invalidInput(path, `must be from ${FIRST_PERIOD_DATE} to ${LAST_PERIOD_DATE}`);
  }
  return null;
}

function underConfig(error: EngineError | null): EngineError | null {
  return error?.code === "invalid_input" ? { ...error, path: `config.${error.path}` } : error;
}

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
  return (
    instrumentError(config.instrument, "config.instrument") ??
    underConfig(accountError(config.account))
  );
}

// ADR-0089 section 5: the run ends at the close of the last forex session at or before
// `period.to`.
function periodEnd(to: SessionDate): Instant {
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
        "runForexBacktest: forexViewError admits only candles of a forex session",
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
  return assertPresent(
    levelOf(rules, "stop"),
    "runForexBacktest: coherence gives each side one stop",
  );
}

function readingOf(readings: Readings, spec: IndicatorSpec): DecimalString | null {
  return assertDefined(
    readings.get(indicatorSpecKey(spec)),
    "runForexBacktest: every spec the definition uses is read at each bar",
  );
}

function readingsAt(loop: Loop, position: number): BarReadings {
  const readings = forexReadingsAt(loop.indicators, loop.candles, position, loop.pipetteScale);
  const candle = assertDefined(loop.candles[position], "runForexBacktest: a bar at each position");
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
  return assertDefined(loop.definition[side], `runForexBacktest: ${side} is defined`);
}

function openOperation(loop: Loop, state: LoopState, pending: PendingEntry, bar: Bar): void {
  const side = SIDE_OF[pending.side];
  const entryReference = parseDecimal(bar.candle.open);
  const entry = entryReference;
  const stop = levelPrice(pending.levels.stop, side, "stop", entryReference);
  const target = pending.levels.target
    ? levelPrice(pending.levels.target, side, "target", entryReference)
    : null;
  const units = loop.unitsPerOperation;
  state.opened += 1;
  state.held = {
    id: `${loop.strategyId}:${loop.pair}:${String(state.opened)}`,
    sideName: pending.side,
    side,
    units,
    signalAt: pending.signalAt,
    openedAt: bar.open,
    entryReference,
    entry,
    stop,
    target,
    risk: roundToMinorUnits(
      riskAmount(entryReference, stop, NO_SPREAD, units, UNCONVERTED),
      loop.currency,
    ),
    barsHeld: 0,
    exitQueued: null,
  };
}

function closeOperation(
  loop: Loop,
  state: LoopState,
  operation: OpenOperation,
  close: { at: Instant; reference: Decimal; reason: ForexCloseReason },
): void {
  const exit = close.reference;
  const pricePnl = roundToMinorUnits(
    priceMoveAmount(operation.side, operation.entry, exit, operation.units, UNCONVERTED),
    loop.currency,
  );
  const pnl = pricePnl;
  state.cash = state.cash.add(pnl);
  state.closed.push({
    operation,
    closedAt: close.at,
    exitReference: close.reference,
    exit,
    closeReason: close.reason,
    pricePnl,
    pnl,
  });
  state.held = null;
}

// Step 4: equity is cash plus the held operation's P&L at the bar's close mid.
function markBar(loop: Loop, state: LoopState, bar: Bar): void {
  const held = state.held;
  const unrealized = held
    ? roundToMinorUnits(
        priceMoveAmount(
          held.side,
          held.entry,
          parseDecimal(bar.candle.close),
          held.units,
          UNCONVERTED,
        ),
        loop.currency,
      )
    : new Decimal(0);
  state.marks.push({
    session: bar.candle.session,
    at: bar.candle.asOf,
    cash: state.cash,
    equity: state.cash.add(unrealized),
    held: held !== null,
  });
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

function queueEntry(
  loop: Loop,
  state: LoopState,
  side: SideName,
  at: Instant,
  bar: BarReadings,
): void {
  const levels = entryLevels(loop, sideRules(loop, side), bar.readings);
  if (levels) state.pending = { side, signalAt: at, levels };
}

// Step 5: a decision at the bar's close, read only from readings at this bar, executed at the
// next bar's open.
function queueOrders(loop: Loop, state: LoopState, at: Instant, bar: BarReadings): void {
  const held = state.held;
  if (held) {
    const reason = marketExit(loop, held, bar);
    held.exitQueued = reason;
    if (reason === "opposite_signal") queueEntry(loop, state, OTHER_SIDE[held.sideName], at, bar);
    return;
  }
  const signalling = sidesSignalling(loop, bar);
  const [side] = signalling;
  if (signalling.length > 1) {
    state.missed.push({ signalAt: at, side: null, reason: "conflicting_sides" });
  } else if (side) {
    queueEntry(loop, state, side, at, bar);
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
function signalAtEnd(loop: Loop, bar: Bar, readings: BarReadings): ForexEntrySignal | null {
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
  const zero = new Decimal(0);
  const money = moneyFigures(
    {
      risk: operation.risk,
      pricePnl: closed.pricePnl,
      spread: zero,
      slippage: zero,
      pnl: closed.pnl,
    },
    loop.currency,
  );
  if (!money.ok) return money;
  const price = (value: Decimal): DecimalString => forexPriceString(value, loop.pipSize);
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
      limitedBy: "risk",
      closedAt: closed.closedAt,
      exitReference: price(closed.exitReference),
      exit: price(closed.exit),
      closeReason: closed.closeReason,
      pricePnl: money.value.pricePnl,
      swap: null,
      spread: money.value.spread,
      slippage: money.value.slippage,
      pnl: money.value.pnl,
    },
  };
}

// Step 1: the exit queued at the previous bar's close fills at this bar's open, then the queued
// entry fills there too (a reversal is both).
function fillAtOpen(loop: Loop, state: LoopState, bar: Bar): void {
  const queuedExit = state.held?.exitQueued;
  if (state.held && queuedExit) {
    closeOperation(loop, state, state.held, {
      at: bar.open,
      reference: parseDecimal(bar.candle.open),
      reason: queuedExit,
    });
  }
  if (state.pending) {
    openOperation(loop, state, state.pending, bar);
    state.pending = null;
  }
}

function walkBars(
  loop: Loop,
  state: LoopState,
  bars: readonly Bar[],
  first: number,
): ForexEntrySignal | null {
  let atEnd: ForexEntrySignal | null = null;
  for (let position = first; position < bars.length; position += 1) {
    const bar = assertDefined(bars[position], "runForexBacktest: a bar at each position");
    fillAtOpen(loop, state, bar);
    if (state.held) state.held.barsHeld += 1;
    markBar(loop, state, bar);
    const readings = readingsAt(loop, position);
    if (position === bars.length - 1) {
      if (state.held) {
        closeOperation(loop, state, state.held, {
          at: bar.candle.asOf,
          reference: parseDecimal(bar.candle.close),
          reason: "period_end",
        });
      }
      atEnd = signalAtEnd(loop, bar, readings);
    } else {
      queueOrders(loop, state, bar.candle.asOf, readings);
    }
  }
  return atEnd;
}

function loopResult(
  loop: Loop,
  state: LoopState,
  signal: ForexEntrySignal | null,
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
    value: { operations, missedEntries: state.missed, marks, signalAtEnd: signal },
  };
}

function definitionIndicators(definition: ForexStrategyDefinition): IndicatorSpec[] {
  return dedupeIndicatorSpecs(
    definedSides(definition).flatMap(([, rules]) => [
      ...collectSpecsFromCondition(rules.entry),
      ...rules.exit.flatMap(exitRuleSpecs),
    ]),
  );
}

// ADR-0089 section 5's bar loop, before costs: every fill is at a reference mid with no spread,
// slippage or swap. It reads `view.calendar` nowhere; sessions and slots come from the rule.
export function runForexBacktest(input: RunForexBacktestInput): Result<ForexBarLoop> {
  const { view, config } = input;
  const invalid = configError(config);
  if (invalid) return err(invalid);

  const { instrument, period } = config;
  const definition = config.strategy.definition;
  const pair = instrument.pair;
  const end = periodEnd(period.to);
  const referenced = referencedInstruments([pair], config.account.currency);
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

  const pipSize = pipSizeOf(instrument);
  const loop: Loop = {
    strategyId: config.strategy.id,
    definition,
    pair,
    currency: config.account.currency,
    pipSize,
    pipetteScale: pipetteScaleOf(pipSize),
    // Sizing by risk (ADR-0089 section 6) prices risk with the spread, slippage and conversion
    // that arrive with the costs; until then every operation holds one minimum trade size.
    unitsPerOperation: new Decimal(instrument.minimumTradeSize ?? forexDefaults.minimumTradeSize),
    indicators: definitionIndicators(definition),
    candles: bars.value.map((bar) => bar.candle),
  };
  const state: LoopState = {
    cash: new Decimal(config.initialCapital),
    held: null,
    pending: null,
    opened: 0,
    closed: [],
    missed: [],
    marks: [],
  };
  const atEnd = walkBars(loop, state, bars.value, first);
  return loopResult(loop, state, atEnd);
}
