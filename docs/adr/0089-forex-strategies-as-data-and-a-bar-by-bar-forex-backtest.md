---
status: accepted
date: 2026-12-03
---

# Forex strategies as data: a forex definition over the shared condition language, five indicators and `runForexBacktest` (#414, amends 0004, 0008, 0013, 0050, 0088)

## Context

The forex study module (#411) needs more than one strategy, user-selectable, written as data
(CLAUDE.md principle 2) and backtested by the engine with its costs (principle 3). #413
(ADR-0088) fixed the forex rules: a rule-generated 24/5 calendar, money in `AccountMoney` minor
units, pip, lot, margin, spread, swap, sizing by risk and a stop-out rule for backtests. It left
to this ticket: how `240m` enters the shared `Timeframe`, indicator outputs at the pair's price
scale, what a provider gap does to strict indicator windows, rejecting a forex view whose
candles break the rule, slippage, a position on commission and tax, a report that says when a
swap booking rounded to zero, and how the backtest applies the stop-out rule.

The issue recommends extending the existing DSL with an `fx_pair` instrument kind. The code says
how much of that DSL is B3- and option-shaped (`packages/contracts/src/strategy-definition.ts`):

| field (B3 `StrategyDefinition`) | shape today                                               | use for a forex pair      |
| ------------------------------- | --------------------------------------------------------- | ------------------------- |
| `name`                          | string                                                    | same                      |
| `timeframe`                     | `15m`, `30m`, `60m`, `D1`                                 | needs `60m`, `240m`, `D1` |
| `entry`                         | one `Condition`; the side comes from the structure's legs | needs a long and a short  |
| `structureId`                   | required; a catalog structure of stock and option legs    | none                      |
| `strikes`, `expiry`             | option strike and expiry selection                        | none                      |
| `sizing`                        | `fixed_fractional` or `fixed_risk` on declared capital    | `fixed_risk` on equity    |
| `exit`                          | premium target, max-loss stop, days before expiry, cond.  | only `condition` fits     |
| `adjustments`                   | option `roll`                                             | none                      |

The cost model (`CostModel`) is B3 fees, brokerage in centavos, option slippage, income tax and
the R$ 20.000 exemption. `runBacktest` (`internal/run-backtest.ts`, 2,700 lines) is daily-only,
walks the B3 calendar, keeps cash as centavos, applies corporate actions, settles options at
expiry and books Brazilian tax monthly; its report (`BacktestRun`) is centavos throughout. What a
forex strategy can share is the condition language (`Condition`, `Operand`, `IndicatorSpec`), the
indicator functions, the three-valued condition evaluator and, from #413, every forex rule.

## Decision

### 1. One condition language, two definition documents (decision 1)

A forex strategy is a **forex definition**, a second top-level document validated by Zod in
`packages/contracts/src/forex-strategy.ts`. It shares the condition language and the indicator
vocabulary with the B3 definition and nothing else. It is not a separate DSL: a condition, an
operand and an indicator spec mean the same thing in both, are evaluated by the same engine code
and are bounded by the same write-edge rules (ADR-0049).

```ts
type ForexLevel =
  | { kind: "atr"; length: number; multiple: DecimalString } // a distance from entryReference
  | { kind: "pips"; pips: DecimalString } // a distance from entryReference
  | { kind: "indicator"; indicator: IndicatorSpec }; // a price level read at the signal bar
type ForexExitRule =
  | { kind: "stop"; level: ForexLevel }
  | { kind: "target"; level: ForexLevel }
  | { kind: "opposite_signal" }
  | { kind: "time"; bars: number } // integer, 1..500
  | { kind: "condition"; condition: Condition };
type ForexSideRules = { entry: Condition; exit: ForexExitRule[] }; // exit: at most 10
type ForexStrategyDefinition = {
  instrument: "fx_pair";
  name: string; // 1..120
  timeframe: ForexTimeframe; // "60m" | "240m" | "D1"
  long?: ForexSideRules;
  short?: ForexSideRules;
  sizing: { kind: "fixed_risk"; fraction: DecimalString }; // (0, 1]
};
```

A definition names no pair: the pair is chosen per run, as a B3 universe is.

**Fields a forex definition uses**: `name`; `timeframe`; `Condition` for entries and condition
exits; `IndicatorSpec`; the `fixed_risk` sizing shape. **Refused**: `structureId`, `strikes`,
`expiry`, `adjustments`, the B3 exit kinds `profit_target`, `stop_loss` and `days_before_expiry`,
`fixed_fractional`, and the `iv_rank` indicator anywhere (a pair has no implied-volatility index).
A `stop` or `target` is per side, so the long's stop sits below its entry and the short's above.

**The order of `exit` is part of the definition.** The market exits of a side (`condition`,
`opposite_signal`, `time`) are tried in the order the array lists them, and the first that fires
decides the close reason and whether the bar is a reversal (section 5, step 5). The schema keeps
the array as written, and nothing that stores, copies or edits a definition sorts it. The place of
`stop` and `target` in the array means nothing: they rest inside the bar (section 7).

**Coherence** (a `superRefine` on the schema, mirrored by the engine, which receives types and
returns `invalid_input`; `forex-coherence-conformance.test.ts` in `apps/web` runs both over one
fixture matrix, as `coherence-conformance.test.ts` does for B3, and holds both layers). The engine
checks the definition at the input edge, before it reads the view, bounds before coherence, and
returns the first issue as `invalid_input` under `config.strategy.definition`. Besides the
coherence rules it mirrors what the schema bounds, because a run must never throw on it: an
`instrument` other than `fx_pair`, a `name` of 0 or more than 120 Unicode code points (the unit
`z.string().max()` counts in, so both sides admit and refuse the same names), `sizing.fraction`
(checked in the schema's order, before coherence), the indicator minimums (a length of at least 1,
a Bollinger length of at least 2 with positive `deviations`), a malformed condition constant, a
condition deeper than 6 (contracts' `MAX_CONDITION_DEPTH`), a definition holding more than 200
condition nodes (`MAX_FOREX_CONDITION_NODES`, counted across both sides' entry conditions and
`condition` exits) and, outside the definition, a `config.strategy.id` outside 1 to 128 characters (at
`config.strategy.id`, since every operation's id repeats it). The ADR-0049 maxima stay
a write-edge rule. For a coherence issue the engine's path and message equal the contracts ones.
For a bound the two refuse the same definition with one path a prefix of the other: the engine
reports a level's or exit's own path with its own wording, and for a bound inside a condition the
condition's path, while contracts' decimal-length refine reports at the root. The rules:

- at least one of `long` and `short`;
- each side has exactly one `stop` (`fixed_risk` sizes from it, ADR-0088 section 6) and at most
  one `target`, one `time` and one `opposite_signal`;
- `opposite_signal` on a side requires the other side;
- an `indicator` level reads a price-unit kind only (`sma`, `ema`, `donchian_*`,
  `bollinger_*`); `rsi` and `adx` are 0–100, `atr` is a distance;
- no `iv_rank` anywhere.

`forexStrategyDefinitionInputSchema` adds the indicator bounds of ADR-0049 (including an `atr`
level's `length`), the 32-character cap on decimal strings and the 200-node cap at the write edge;
stored definitions keep parsing with the plain schema. The engine refuses an over-long decimal and
an over-wide definition on every run, stored or not, and counts nodes before it checks depth, so a
tree that breaks both bounds is refused for its node count at `config.strategy.definition`.

**Refusal in both directions.** Both documents are strict objects. A forex definition carrying
an option-leg field (`structureId`, `strikes`, `expiry`, `adjustments`) or a B3 exit kind fails
`forexStrategyDefinitionSchema` at that path; a B3 definition carrying `instrument`, `long`,
`short`, a forex exit kind or `240m` fails `strategyDefinitionSchema`. These are the
"strategy-coherence" acceptance tests: `forex-strategy.test.ts` ("refuses an option leg on an
fx_pair") and `strategy-definition.test.ts` ("refuses instrument: fx_pair on a B3 definition", with separate
tests for `long`, `short`, a forex exit kind and `240m`).
`instrument: "fx_pair"` is the new instrument kind the acceptance criterion names. Its readers in
#414 are the two schemas: the forex schema requires the literal, so a B3 definition handed to it
fails at `instrument` rather than at some later field, and the strict B3 schema refuses the key,
so a forex document handed to it fails there too. No code switches on it, and no union of the
two documents is built (YAGNI; #415 builds one if it stores both in one place).

The B3 `StrategyDefinition` keeps its shape and values (its `timeframe` enum is renamed, not
changed, section 3); `ExitRule`, `SizingRule`, `CostModel` and every B3 switch over them are
unchanged.

### 2. Five indicators in the shared vocabulary (scope, parts of decision 3)

`indicatorSpecSchema` gains five kinds, implemented for B3 and forex alike:

```ts
| { kind: "donchian_high" | "donchian_low"; length: number } // integer >= 1
| { kind: "bollinger_upper" | "bollinger_lower"; length: number; deviations: DecimalString }
| { kind: "adx"; length: number } // integer >= 1
```

Bollinger `length` is at least 2 and `deviations` positive; the write edge caps `deviations` at
5 and every `length` at `MAX_INDICATOR_LENGTH`. Formulas, at bar `t`:

- `donchian_high(N)` is the highest high of the `N` bars **before** `t`, and `donchian_low(N)` the
  lowest low; `null` with fewer than `N` earlier bars. The current bar is excluded, as Donchian's
  price channel is defined, so that `close > donchian_high(20)` can be true at all.
- `bollinger_upper(N, k) = SMA_N + k × σ_N` and `bollinger_lower(N, k) = SMA_N − k × σ_N`, with
  `σ_N` the **population** standard deviation of the last `N` closes, `t` included:

  ```
  σ_N = sqrt( Σ (close_i − SMA_N)² ÷ N )
  ```

- `adx(N)`, Wilder: `upMove = high_t − high_(t−1)`, `downMove = low_(t−1) − low_t`;
  `+DM = upMove` when `upMove > downMove` and `upMove > 0`, else 0; `−DM` symmetrically; `TR` as
  for `atr`. `TR`, `+DM` and `−DM` are Wilder-smoothed over `N` exactly as `atr` is;
  `+DI = 100 × +DM_N ÷ TR_N`, `−DI` likewise; `DX = 100 × |+DI − −DI| ÷ (+DI + −DI)`, and 0 when
  `+DI + −DI = 0` (no directional movement is no trend; this includes a flat window, where
  `TR_N = 0` and both `DM` are 0); `ADX` is the mean of the first `N` `DX` values, then
  Wilder-smoothed. First value at the `2N`-th bar.

The middle band is `sma(N)`; no separate kind. Bollinger and Donchian outputs are price units,
`adx` is a 0–100 reading at `RATIO_SCALE` like `rsi`. `indicatorSpecKey` includes `deviations`
in its canonical decimal form. `packages/contracts/src/indicator-spec.ts` hosts it for the web
(the radar imports it instead of keeping its own copy); the engine keeps a twin in
`collect-indicator-specs.ts`, because ADR-0013 lets the engine import contracts as types only,
and the two test files pin the same key literals so the pair cannot drift unnoticed.

**ADX is a fifth indicator the issue did not list.** The mean-reversion strategy may trade only
when "a trend filter says the pair is ranging", and nothing in the vocabulary can say that: the
DSL compares operands and has no arithmetic. ADX is Wilder's own trend-strength measure, from the
same book as the `rsi` and `atr` the engine already implements.

**Warm-up and windows.** `warmUpCandleCount` is `N + 1` for Donchian, `N` for Bollinger and
`12N` for `adx`. ADX is recursive (ADR-0048) and smoothed twice (the `DM`/`TR` stage, then `ADX`
over `DX`), so each stage gets ADR-0048's `6N`. At `6N` the truncation shows: measured with the
committed `adx` at length 14, a reading over its 84-bar window differs from the same reading over
400 bars by 0.52 ADX points when a regime change sits about 84 bars back, against 0.0007 at
`12N`. Half a point is enough to flip the mean-reversion gate `adx(14) < 20` against a chart the
user compares with. ADR-0049's write-edge bound caps one reading at `12 × 500` = 6,000 bars; what
bounds the cost of a whole run is section 5 ("What bounds a run"). In B3 paths the windowed kinds (`donchian_*`,
`bollinger_*`) follow ADR-0050's strict session window as `sma` does, and `adx` follows ADR-0048's
fixed trailing window as `atr` does (`reading-at.ts`, `lastRecursiveValue`); no existing kind's
reading changes. Forex readings are section 5's.

**Pipette scale (question 9).** A price-unit output (`sma`, `ema`, `atr`, `donchian_*`,
`bollinger_*`) on a forex pair is rounded to the pair's pipette scale (ADR-0088 section 3), never
to `PRICE_SCALE`; `rsi` and `adx` stay at `RATIO_SCALE`. Inside `runForexBacktest` this is
internal. For the public `indicators` method, `IndicatorsInput` gains an optional
`instrument?: ForexInstrument`: when present its `pair` must equal `ticker` (else
`invalid_input`), the visible candles of the pair are held to ADR-0088's candle rule
(`forexViewError`), and price-unit outputs come at the pipette scale. Without it nothing changes,
so every B3 caller and golden reads byte for byte what it did.

### 3. `240m` joins the shared `Timeframe` (question 5)

`timeframes` becomes `15m`, `30m`, `60m`, `240m`, `D1`, so a forex `240m` candle is a valid
`Candle` and `ForexTimeframe` is a subset of `Timeframe`. The B3 definition's `timeframe` moves to
a new `strategyTimeframeSchema` with the four values it has today, so the B3 editor, nightly
evaluation and `runBacktest` never meet `240m`; no stored definition changes. Forced by
exhaustive records: `data-window.ts` (`240` minutes), `forex-view.ts`'s candle lengths (`240`),
`implementedTimeframes`, the capabilities conformance test, and the B3 editor's timeframe list
(`strategyTimeframes`). `capabilities().timeframes` reports `240m`: the engine reads such candles
and runs forex strategies on them.

**No migration.** No `pgEnum` exists in `apps/web` and no migration under `apps/web/drizzle`
creates a type; the two timeframe columns, `candles.timeframe` (`market-data/schema.ts`) and
`signals.timeframe` (`strategies/schema/signals.ts`), are plain `text` with no check constraint.
**Files the change forces**, from a search for `Record<Timeframe`, `timeframes` and switches on a
timeframe: in `apps/web`, only `modules/strategies/editor/strategy-editor-form.tsx`, which imports
`timeframes` for its select and must take `strategyTimeframes` (the forex module's own
`forex-calendar.ts` takes its `ForexTimeframe` from `forex-types.ts`, which has re-exported the
contracts type since #425 replaced its local stub, so `240m` reaches it with no change there); in the engine,
`internal/data-window.ts`, `internal/forex/forex-view.ts`, `internal/vocabularies.ts` and the
test `invariants/data-window-sufficiency.property.test.ts`; in contracts, `timeframe.ts` and
`strategy-definition.ts`.

### 4. The engine surface: a fifteenth method (question 11)

Three shapes were compared, as ADR-0013 did:

- **A. `runBacktest` takes a forex config.** Its artifact promises `Centavos` in every money
  field, `MonthlyTax`, B3 fees, option legs, settlement and a checkpoint, and `backtest_runs` and
  every B3 report parse it. A forex run in it would either carry account money in a BRL type or
  turn each field into a union every B3 caller narrows. Rejected.
- **B. `runForexBacktest`, one call, no checkpoint.** A new method with its own artifact in
  `AccountMoney`. A forex run is small: #412 keeps at most 730 days of hourly bars, so a `240m`
  run walks about 3,100 bars and a `D1` run about 520, against B3 runs of years of sessions with
  option chains. **Chosen.**
- **C. B plus `evaluateForexStrategy`.** A separate evaluation method for the latest bar (what
  #415's "Buscar recomendações" needs). Rejected: a second reading path is exactly how a live
  reading and a backtest bar came to disagree in B3 (ADR-0048, ADR-0050). The run reports the
  entry its last bar signals instead (`signalAtEnd`, section 5, step 6), so the live idea and the
  backtest are one computation.

```ts
runForexBacktest(input: RunForexBacktestInput): Promise<Result<ForexBacktestRun>>;
```

**What this replaces in ADR-0088.** ADR-0088 expected #414 to open `evaluateStrategy` and
`runBacktest` to forex, and asked that those methods "reject a forex view whose calendar differs
from this rule over the span they walk" (its section on the calendar). Both stay B3-only, so
that sentence and the clause naming them are replaced by this one: no method reads
`view.calendar` on a forex path. `runForexBacktest` takes sessions, slots and rollovers from the
rule (section 5), and `indicators` computes its series from candles and never read the calendar.
ADR-0088's rejection of a separate `ForexEngine` interface still holds, for a different reason
than the one it gave ("#414 puts forex strategies through `evaluateStrategy` and
`runBacktest`"): the forex backtest is a fifteenth method of `Engine`, behind the same frozen
interface, so a second interface would still split one seam in two. ADR-0088 carries a dated note
under each of the two passages.

ADR-0013's fourteen methods become fifteen, by an addendum there; `api.ts` and the frozen block
gain:

```ts
// contracts (packages/contracts/src/forex-strategy.ts): ForexLevel, ForexExitRule,
// ForexSideRules, ForexStrategyDefinition, as in section 1.

// engine (api.ts)
type ForexStrategyVersion = { id: string; definition: ForexStrategyDefinition };
type ForexBacktestConfig = {
  strategy: ForexStrategyVersion;
  instrument: ForexInstrument;
  account: ForexAccount;
  period: { from: SessionDate; to: SessionDate };
  initialCapital: MinorUnits; // > 0, in the account currency
  slippagePips: DecimalString; // >= 0, per market fill
  walkForward: { windowSessions: number } | null;
};
type RunForexBacktestInput = { view: MarketView; config: ForexBacktestConfig };

type ForexCloseReason =
  "stop" | "target" | "condition" | "opposite_signal" | "time" | "stop_out" | "period_end";
type ForexMissedEntryReason = "conflicting_sides" | "levels_crossed" | "unsizeable";
type ForexMissedEntry = { signalAt: Instant; side: Side | null; reason: ForexMissedEntryReason };

type ForexSimulatedOperation = {
  id: string;
  side: Side;
  units: ForexUnits;
  lots: DecimalString;
  signalAt: Instant;
  openedAt: Instant;
  entryReference: DecimalString; // the mid the fill is priced from
  entry: DecimalString; // the fill, spread and slippage included
  stop: DecimalString;
  target: DecimalString | null;
  risk: AccountMoney;
  limitedBy: ForexSizeLimit;
  closedAt: Instant;
  exitReference: DecimalString;
  exit: DecimalString;
  closeReason: ForexCloseReason;
  pricePnl: AccountMoney;
  swap: ForexSwapAccrual | null; // null when the instrument has no swap rates
  spread: AccountMoney; // inside entry and exit already; informational
  slippage: AccountMoney; // inside entry and exit already; informational
  pnl: AccountMoney; // pricePnl + swap
};
type ForexEquityPoint = {
  session: SessionDate;
  at: Instant;
  equity: AccountMoney;
  cash: AccountMoney;
  drawdown: DecimalString;
};
type ForexBacktestMetrics = {
  sessions: number;
  operations: number;
  totalReturn: DecimalString;
  cagr: DecimalString | null;
  maxDrawdown: DecimalString;
  sharpe: DecimalString | null;
  winRate: DecimalString | null;
  profitFactor: DecimalString | null;
  exposure: DecimalString;
  stopOuts: number;
  spread: AccountMoney;
  slippage: AccountMoney;
  swap: AccountMoney; // net, signed
};
type ForexWalkForwardWindow = { from: SessionDate; to: SessionDate; metrics: ForexBacktestMetrics };
type ForexSignalLevelKind = "distance" | "level";
type ForexSignalLevel =
  | { kind: "distance"; distance: DecimalString } // price units, from an atr or pips level
  | { kind: "level"; price: DecimalString }; // from an indicator level, read at the signal bar
type ForexEntrySignal = {
  side: Side;
  at: Instant;
  session: SessionDate;
  stop: ForexSignalLevel;
  target: ForexSignalLevel | null;
  indicators: IndicatorReading[];
};
type ForexBacktestRun = {
  config: ForexBacktestConfig;
  operations: ForexSimulatedOperation[];
  missedEntries: ForexMissedEntry[];
  equityCurve: ForexEquityPoint[];
  metrics: ForexBacktestMetrics;
  walkForward: ForexWalkForwardWindow[] | null;
  signalAtEnd: ForexEntrySignal | null;
  notes: Note[];
  provenance: Provenance;
};
const MAX_FOREX_BACKTEST_BARS = 20000;
```

`ForexEntrySignal.indicators` holds the readings at the last bar of the side's entry-condition
specs, then its stop level's spec, then its target level's spec, deduplicated; an `atr` level
contributes its `atr(length)` spec, a `pips` level none.

The closed unions get their `as const` arrays (`forexCloseReasons`, `forexMissedEntryReasons`,
`forexSignalLevelKinds`), asserted by `api.test.ts`. `MAX_FOREX_BACKTEST_BARS` bounds the bars one
call is handed (section 5, Inputs): #412's cache holds at most 730 days, about 518 sessions or
12,400 hourly bars, the largest series a run can be handed, and 20,000 leaves room for warm-up and
a longer retention. It is public because the web caps a request before fetching bars and the one
copy lives where it is enforced. It does not bound a run's cost: the indicator work budget does
(section 5, "What bounds a run"). The bound is on one call, not on how often a user calls:
#415's route that runs it must be authenticated, scoped to the session's user and rate-limited, as
every route that runs engine work for a user is. `forexDefaults` gains `slippagePips: "0.5"` and
`sessionsPerYear: 260` (sections 6 and 9). `IndicatorsInput` gains `instrument?` (section 2).
`Capabilities` gains nothing new beyond the five indicator kinds and `240m`; the forex exit and
level kinds are implemented in full and live only in the forex document. There is no `seed`: the
forex loop draws no random number (YAGNI; ADR-0013's `seed` exists for a future consumer).

### 5. The bar loop (questions 6, 10, 14, 15)

**Inputs.** `invalid_input` for anything the contracts schemas would refuse, for coherence
(section 1), for `period.from > period.to` or a period outside 1987-01-01..2099-12-31, a
non-positive `initialCapital`, a negative `slippagePips`, a non-positive `windowSessions`,
**an instrument without `spreadPips`** (section 6), a period holding more slots than the
period bound allows, more than `MAX_FOREX_BACKTEST_BARS` bars in `B` (below; section 4), and an
indicator work estimate above the budget, all three under "What bounds a run". The run's end
instant `end` is the close of the last forex session at or before `period.to`.

**What bounds a run.** Three bounds, each refused as `invalid_input` before the loop's first
reading.

- **Indicator work budget** (`internal/forex/forex-reading-work.ts`). The loop recomputes each
  distinct reading from its whole trailing window at every bar it walks (ADR-0048: a recursive
  reading must not depend on history before its window), and a reading costs its own window
  whatever history precedes it, so a run costs the bars walked times the sum of the windows. The
  engine estimates `work = bars walked × Σ over distinct specs of (warmUpCandleCount × weight)`,
  the bars walked running from the period's first bar to its end (the warm-up bars before it are
  read, never walked), and refuses above `READING_WORK_BUDGET` (120,000,000), at
  `config.strategy.definition`, before any reading is computed. The weights per window candle are
  `donchian_*` 1, `ema` 2, `sma`, `atr` and `rsi` 4, `bollinger_*` 12 and `adx` 24. Measured on
  2026-12-03 on one core of the development machine (a reference machine: a Vercel function may
  be slower), a unit costs at most about a microsecond. Alone, the worst cost of a unit over
  lengths 1 to 500 is `ema` 1.03 µs (at length 2), `rsi` 0.91, `atr` 0.91, `adx` 0.80,
  `donchian_*` 0.79, `bollinger_*` 0.68 and `sma` 0.50, mostly the fixed cost of one reading on
  short windows; inside a run a unit costs 0.5 to 0.8 µs. The slowest admitted run measured is
  `rsi(1..21)` over 20,000 walked `60m` bars (110.9M units): 85 s. At the budget, 398
  `bollinger_*(3)` specs that differ only in `deviations` (8,375 walked bars) take 63 s and
  `ema(1..44)` over 20,000 walked bars 59 s. At 20,000 walked bars the reference strategies cost:
  trend 29.6M units (8.8 s), Donchian 10.9M (7.9 s), mean reversion 108.16M (66.1 s); `adx(500)`
  over 20,000 walked bars is refused (about 98 ms per bar, about 1,400 s). The constants are
  engine-internal and not in the frozen block: only the engine knows `warmUpCandleCount`, so the
  web cannot compute the estimate. A budget and not a checkpoint, because chunking would add
  resume state to the frozen interface for a run the budget keeps under the route's
  `maxDuration`.
- **Period bound.** A period whose sessions hold more than `2 × MAX_FOREX_BACKTEST_BARS` slots of
  the strategy's timeframe is refused at `config.period`: the curve, the walk-forward windows and
  the `missing_bars` count scale with the period, not with the bars. `D1` never binds (1987 to
  2099 holds 29,319 sessions), `240m` binds past 6,666 sessions and `60m` past 1,666.
- **Bars.** More than `MAX_FOREX_BACKTEST_BARS` bars in `B` (section 4).

Forex decimal inputs are at most 32 characters, in a forex definition (condition constants,
`deviations`, `pips`, `multiple`, `sizing.fraction`) and in every forex decimal input, since the
cap sits in `parseDecimalInput`, which #413's methods share.

**The candle guard (question 10).** `runForexBacktest` never reads `view.calendar`, like the two
#413 methods: sessions, slots and rollovers come from the rule, so ADR-0088's demand that a
generic method "reject a forex view whose calendar differs" is met by not having a calendar to
differ. It applies `forexViewError(view, referenced, end)` unchanged, `referenced` being the pair
and its conversion candidates (ADR-0088 section 5), and adds one rule for the bars it walks:
every visible candle of the pair at the strategy's timeframe must have its `asOf` **equal to the
close of one of its session's slots** of that timeframe, so each candle is exactly one slot and a
bar's open instant is that slot's open. A misaligned or doubled slot is `invalid_input`.

**Bars.** `B` is the pair's visible candles at the strategy timeframe, in slot order, including
those before `period.from` (warm-up). `P` is the bars of `B` whose session is in the period. An
empty `P` is `insufficient_data`, `needed` naming the pair, the timeframe, `["candles"]` and the
period. Bar `t` has open instant `o_t` (its slot's open) and close instant `c_t` (its `asOf`).

**Readings.** The reading of an indicator at bar `t` is a function of bars of `B` only:

- windowed kinds (`sma`, `donchian_*`, `bollinger_*`) read the last `N` bars present (Donchian:
  the `N` before `t`); `null` with fewer;
- recursive kinds (`ema`, `rsi`, `atr`, `adx`) read the fixed trailing window of
  `warmUpCandleCount` bars ending at `t` (ADR-0048), and are `null` while fewer bars exist: no
  fallback to "every bar from the start of `B`", since a reading seeded on a shorter history is
  a different number from the one a chart shows, and a run must not trade on it. `atr(20)` is
  first read at the 120th bar, `rsi(14)` at the 84th, `adx(14)` at the 168th;
- every price-unit reading is rounded to the pipette scale before it is compared or used.

**Gaps (ADR-0088's open question on ADR-0050).** Windows count bars present, not slots: a
missing bar makes a window reach one bar further back instead of silencing the reading for `N`
bars. ADR-0050's strictness exists because B3 views are cut by `dataWindow` to different depths
for a nightly run and a backtest; a forex run and its `signalAtEnd` are one computation over one
view, and the readings above do not depend on view depth past their window. Missing bars are
counted (the slots between the first and last bar of `P` with no candle) and reported by note
`missing_bars`. A pending order fills at the next bar present. This amends ADR-0050 by scope:
its strict session window holds for every B3 reading (`evaluateStrategy`, `runBacktest`) and
not for forex readings, and `CONTEXT.md`'s invariant says so (Delivery, part 2).

**Each bar `t` of `P`, in order:**

1. **Market fills at `o_t`.** A pending exit decided at the previous bar's close fills at bar
   `t`'s open, then a pending entry fills there too (a reversal is both). Fill prices and sizing
   follow section 6. An operation's `openedAt` and a market exit's `closedAt` are `o_t`.
2. **Intrabar exits on bar `t`**, for an operation whose `openedAt <= o_t` (so the bar it was
   filled in counts: it opened at that bar's first price, and ADR-0088 exposes an operation to
   "candles that open at or after its fill"): the stop and target of section 7 and the
   stop-out of section 8, in the order section 8 gives. `closedAt` is `c_t`; the exit's own instant inside the bar is unknown.
3. **Swap.** An operation is booked every rollover `r` with `openedAt < r <= o_x`, where `o_x` is
   the open of the bar it exits in (market or intrabar alike), or up to the last bar's close when
   it is still held at the end. Rollovers fall on slot boundaries (every slot starts at 17:00 New
   York or a multiple of its length after it), so no rollover lies strictly inside a bar. Each
   booking is ADR-0088 section 6's, read at `r` itself, rounded on its own (section 6 below).
4. **Mark at `c_t`.** Equity is cash plus each open operation's unrealized P&L at the bar's
   close mid with its bookings so far, the formula `markForexAccount` uses. When `t` is the last
   bar of its session in `P`, this is the session's equity point.
5. **Signals at `c_t`** (every bar but the last of `P`), from readings at `t`:
   - **holding**: the side's `condition` exits, `opposite_signal` (the other side's entry is
     true) and `time` (the operation has been held `bars` bars, its fill bar counting as the
     first) are tried in the order the side lists them; the first that fires queues an exit at
     `o_(t+1)`, recorded with that reason. If it is `opposite_signal`, the opposite entry is
     queued with it (a reversal).
   - **flat**: each defined side's entry is evaluated. Both true is a missed entry
     (`conflicting_sides`), one true queues that entry with its stop and target resolved from
     readings at `t` (an `atr` or `pips` level is a distance, applied at the fill to the fill
     bar's `entryReference`, its open mid, never to the fill price `entry`; an `indicator` level
     is a price), and the equity of step 4 as the sizing capital. A level whose reading is
     `null` leaves the entry untaken and unrecorded, as an `unknown` condition is. No entry is
     queued at a bar before the first tradable bar (section 9), even when one side's own readings
     are already known: such a signal is neither taken nor recorded as missed, which keeps the
     warm-up sessions flat at `initialCapital`.
6. **Last bar of `P`.** No order is queued. An open operation is closed at `c_t` at the close mid
   with reason `period_end`: a valuation, not a trade, so no spread or slippage on that side, its
   swap booked through `c_t` (B3's `period_end` rule, ADR-0013 "Simulated operations"). The
   entries the bar signals, read as if flat, are reported as `signalAtEnd` (both true, or a level
   `null`: `null`; `null` as well while the last bar is before the first tradable bar). A signal
   at the end has no fill, so an `atr` or `pips` level has no price
   yet: it is reported as `{ kind: "distance" }`, in price units at the pipette scale, and #415
   applies it to the price it quotes the idea at, by the same rule as the run's fills (a
   distance from the entry reference). An `indicator` level is `{ kind: "level" }`, the price
   read at the last bar.

**No look-ahead by construction (question 14).** The loop is two-phase, the B3 loop's pattern
(`queueNextSignals` at a session's close, `resolvePendingEntryFills` at the next session): a
decision at `c_t` reads only readings at `t`, which are functions of bars up to `t`; it becomes
a pending order, and only step 1 of the next bar executes it, against that bar's `open`. Nothing
in step 5 can see bar `t + 1`. The B3 code itself is not reused: it is session-, leg- and
centavos-shaped. The property test `forex-no-look-ahead.property.test.ts` asserts, over random
series and a random bar `k`: (a) replacing every bar after `k` leaves the run's state at `c_k`
unchanged: the orders queued at `c_k`, every operation filled at or before `o_k` as it stood at
`c_k`, and every equity point up to `c_k`; (b) for an entry signalled at `c_k`,
`openedAt = o_(k+1)` (the next bar present) and `entryReference` equals that bar's `open`,
whatever that bar's high, low and close; (c) no operation has `openedAt < signalAt`.

### 6. Fills and costs (questions 7, 8, 15)

All levels are mid prices, as in ADR-0088. With `s = spreadPips × pipSize` and
`g = slippagePips × pipSize`, a fill at reference mid `M`:

```
buy  = M + s ÷ 2 + g
sell = M − s ÷ 2 − g
```

`g` is charged on every **market** fill: entries, exits at an open (condition, opposite signal,
time), stop fills and stop-out fills. A **target** is a resting limit: its fill is the target
level `± s ÷ 2` with no slippage. A `period_end` mark pays neither on its exit side.

- **Spread.** From `instrument.spreadPips`, which a backtest requires: ADR-0004 rejects an
  "ideal" run, and the spread is the main cost of a spot pair. A `Quote` in the view is not a
  historical spread series and is not read for it; a per-bar spread waits for a data path that
  carries one (#412 stores bid/ask OHLC from OANDA but maps mid candles). A spread is paid at
  entry and exit, never at a rollover: some brokers widen it around 17:00, which only the user's
  own setting can reflect.
- **Slippage (question 7).** `slippagePips`, in pips, per market fill, adverse to the trade.
  **Default `forexDefaults.slippagePips = "0.5"`.** No public execution statistic could be
  opened on 2026-12-03 (the pages tried are under References), so this is a project default,
  not a sourced figure: zero would be the "ideal" run ADR-0004 forbids, and a D1 strategy fills
  at the session's open, which is the 17:00 New York roll, the thinnest hour of the day. #415
  shows the value and lets the user change it.
- **Swap.** Booked per rollover by #413's own booking: `bookSwap` in `mark-forex-account.ts` now
  sums a one-rollover booking, `bookRollover` in `swap-booking.ts`, that both `markForexAccount`
  and the loop call, with `markForexAccount`'s tests unchanged as the guard. No swap rates on the instrument: nothing is
  charged, `swap` is `null` on every operation and the run carries `swap_not_modeled`. A booking
  that needs a price and has none visible at its rollover makes the run `insufficient_data`
  (`needed` names the pair and its conversion candidates): a run cannot carry unknown cash.
  Any booking that rounded to zero adds `swap_rounded_to_zero` (ADR-0088's demand).
- **Conversion.** ADR-0088 section 5 at the instant of the fill: the own-pair step at the fill's
  reference mid, other pairs at their latest reading visible at that instant (a stale one used
  and flagged `stale_price`); no route at all is `insufficient_data`. An entry and a market exit
  at an open read at `o_t`, the fill's own instant. A close inside a bar (stop, target, stop-out)
  reads swap bookings and other pairs' prices at the bar's open `o_t`, and the own-pair step at
  the exit reference; reading at `c_t` would let prices from later in the bar into the exit. The
  `period_end` valuation reads at `c_t`, where it is marked.
- **Figures.** With `c` the conversion at exit, each rounded once (ADR-0088 section 3):

  ```
  pricePnl = (exit − entry) × units × c         (buy)
  pricePnl = (entry − exit) × units × c         (sell)
  pnl = pricePnl + Σ swap bookings
  spread = (s ÷ 2) × units × c × (fills of the operation that pay half a spread)
  slippage = g × units × c × (market fills of the operation)
  ```

  An operation's `spread` charges half a spread per fill that pays one: a market entry and a
  market exit a full spread together, a target's limit fill half, a `period_end` valuation none on
  its side. Its `slippage` counts one slippage per market fill. Spread and slippage are already
  inside `entry` and `exit`; their lines say how much, as B3's `slippage` metric does. Cash
  changes only when an operation closes, by `pnl`.

- **Sizing.** `fixed_risk` by ADR-0088 section 6's `unitsByRisk`, with `capital` the equity at
  the signal bar's close (never a declared capital), `budget = capital × fraction`, the entry at
  the fill bar's open mid, the stop from the definition, and the round-trip cost
  `s + 2g` in the place of the spread, so the budget covers what a stop fill really costs:

  ```
  risk = (|entryReference − stop| + s + 2g) × units × c_entry
  ```

  `c_entry` is the conversion at the entry instant with the own-pair step read at the stop, as
  ADR-0088 and `priceForexOperation` read it for `risk`. Only this reading makes a stop on a
  non-gap bar with zero slippage realize exactly `−risk` for a pair such as USDJPY in a USD
  account.

  At the fill, an entry is checked in this order. `levels_crossed`: the stop not strictly on the
  losing side of the fill's mid, or the target not strictly on the winning side (an `atr` reading
  of zero gives a zero distance and lands here). `unsizeable`: the sizing capital at or below
  zero. `insufficient_data`: no conversion route exists at the fill. `unsizeable`: the size
  rounds to zero units. An operation sized beyond 100,000,000 units is `invalid_input` at
  `config.initialCapital`, mirroring ADR-0088's bound on `priceForexOperation`. One operation at
  a time: no pyramiding, and an entry signal while holding is ignored unless it is a reversal.

- **Commission and tax (question 8).** Neither is modeled. The run assumes a spread-only account
  (the cost is in the spread; no per-trade commission), and Brazilian tax on gains made in a
  foreign account is the user's own obligation, outside a study backtest. No B3 fee applies.
  Every forex run carries the note **`forex_costs_simplified`**: no commission and no tax are
  charged, and swap ignores value-date holidays and T+1 pairs (ADR-0088's "to be said in its
  report"; `rolloverNights` can still express a T+1 pair's triple day). The config itself shows
  the spread, slippage and whether swap rates were given, and the metrics total each cost.

### 7. Intrabar order (decision 4)

A daily or four-hour candle does not say in which order its high and low came. For a long held
into bar `t` (a short mirrors it), with stop `S < entry < T`:

1. `open <= S`: the bar opened at or through the stop. The exit's reference mid is the open,
   not `S` (a gap fills at the first price there is), and the fill is section 6's market sell
   from it: `open − s ÷ 2 − g`.
2. `open >= T`: the exit's reference mid is `T`, not the better open, and the fill is the resting
   limit's `T − s ÷ 2`; a limit can fill better, and assuming it did is the optimistic choice.
3. Otherwise, `low <= S` and `high >= T` in the same bar: **the stop is assumed first**, and the
   run carries `intrabar_stop_assumed`, whose message counts the bars it happened on.
4. Otherwise whichever one the range touched.

Stop first is the conservative reading and the one the issue proposed. Resolving the order from
hourly bars inside the candle is possible (#412 caches them) but doubles the data a run needs;
it is left out until a run shows the note often enough to matter.

### 8. Stop-out in the loop (question 6)

ADR-0088 section 6's rule, with one pair per run: at each bar, the open operation is marked at
the bar's adverse extreme (the low for a long, the high for a short), its used margin at that
same price, the conversion's own-pair step at that price and any other pair at its reading
visible at `o_t` (a close inside a bar reads there, section 6); if `equity <= stopOutLevel × usedMargin`, the operation closes at that extreme
(less half the spread and the slippage, as any market fill) with reason `stop_out`. A used margin
that rounds to zero minor units has no margin level and is never stopped out, the guard
`markForexAccount` has (ADR-0088 section 6). The operation is exposed to the bar it was filled in
(step 2 of section 5).

**The stop comes first unless the account is already out at it.** The operation's stop is a
resting order the price crosses on its way to any extreme beyond it. So when the bar reaches the
stop (`low <= S` for a long), the account test is first made with the operation marked at the
stop's own fill reference (`S`, or the open on a gap, section 7): if the account is already
stopped out there, the stop-out level lies between the open and that price, and the stop-out
wins, at the extreme (a bar that opened at or through the stop, section 7, rule 1, is the
exception: it was out at its first price, so the stop-out fills at the open as a market fill, half
the spread plus the slippage, with reason `stop_out`; the stop itself would have filled there);
otherwise the stop fills and the stop-out is not tested on that bar. When
the bar does not reach the stop, the test is made at the extreme as above.

**A target the bar opened through is not tested.** Section 7, rule 2 fills it at the bar's first
price, before any extreme, so no stop-out test is made on that bar. A target touched later in the
bar (rule 4) loses to a stop-out its extreme reaches. A bar on which the stop was assumed first
(rule 3) counts for `intrabar_stop_assumed` even when the stop-out then closes it.

After a stop-out the run continues on the remaining cash; an entry with no positive equity is
`unsizeable`. `negative_cash` is recorded whenever an exit inside the run leaves cash below zero, a gap or not;
the `period_end` valuation is not a trade and does not raise it. The state it leaves shows in the
curve's last point in every run, and `non_positive_equity` reports it on a run long enough to be
annualized (126 observed sessions or more; below that, section 9's metrics add
`short_window_not_annualized` alone).

### 9. Equity, metrics and walk-forward (question 16)

The metrics follow ADR-0041 and `backtest-metrics.ts` exactly, domain by domain; only the year,
the money type and the absent CDI and tax differ.

**The curve.** One `ForexEquityPoint` for every rule session from the first session of the
period to the last, as B3's curve has one point per period session. A session holding at least
one bar of `P` gets its point at its last bar's close (`at`), the equity of section 5, step 4:
the mark taken before the `period_end` valuation on the last bar, whose equity is the same either
way but whose cash excludes that close.
A session with no bar is carried: the previous point's equity and cash, `at` the session's close
by the rule, nothing marked (there is no price) and nothing booked; its
rollovers are booked when the next bar opens (section 5, step 3). As in B3 the point carries no
flag; `missing_bars` counts the gaps. The first tradable bar is the first bar of `P` at which
every reading the definition uses is non-`null`; sessions before its session are warm-up, flat at
`initialCapital`, and excluded with `warm_up_sessions_excluded`. Nothing is queued before that
bar (section 5, step 5), so no operation, missed entry or `signalAtEnd` falls in them.

**Marks are at the close mid.** Marks, the stop-out equity, the sizing capital of a reversal and
the `period_end` valuation are all at the close mid (ADR-0088 section 6), so the half spread and
the slippage that liquidating the open position would pay are not in a mark. `exposure` reads the
held flag at each session's last bar, so an operation opened and closed inside one session on an
intraday timeframe does not count as exposure.

**Two domains** (ADR-0041):

- **observed**: post-warm-up sessions holding at least one bar. `sessions`, the 126-session
  threshold, `sharpe` and `exposure` read these. A carried session never happened as far as the
  strategy could tell.
- **post-warm-up**: every session from the first tradable one to the period's end, gaps
  included. `totalReturn`, `maxDrawdown` and the exponent of `cagr` read these: calendar time is
  real across a gap.

The year is `forexDefaults.sessionsPerYear = 260` (five sessions a week; the rule removes at most
two a year). With `E_0 = initialCapital`, `r_i` the simple return of the `i`-th observed point on
the previous observed point (the first on `E_0`), `n` the observed count and `m` the
post-warm-up count:

```
totalReturn = equity_last ÷ E_0 − 1
cagr = (equity_last ÷ E_0)^(260 ÷ m) − 1
sharpe = mean(r_i) ÷ sampleStdev(r_i) × sqrt(260)
drawdown = 1 − equity ÷ runningPeak
exposure = (observed points with an operation held) ÷ n
```

The risk-free rate is zero, since no account-currency rate series reaches the engine, and the run
says so with `risk_free_rate_defaulted`. B3 compounds the CDI of dropped sessions into the next
observed one; at a zero rate that compounding is zero, so a gap is **dropped** from the Sharpe
series, not counted as a zero return: the return across it lands whole on the next observed
point. `equity_last` is the last post-warm-up point (`E_0` when there is none).

**Guards**, each as `backtest-metrics.ts` has it, so a degenerate run is a `Result`, never a
throw from a non-finite decimal:

- `cagr` and `sharpe` are `null` when `n < 126` (`short_window_not_annualized`).
- `sharpe` is `null` with fewer than two returns, when `sampleStdev` is zero, and when any
  observed equity, `E_0` included, is at or below zero, so no return is ever computed on a
  non-positive previous equity.
- `cagr` is `null` when `equity_last <= 0`; either case adds `non_positive_equity`, naming the
  figures it nulled. A window whose own starting equity is at or below zero has a `totalReturn`
  of zero and no annualised figure.
- `winRate` is `null` with no operation closed other than by `period_end`; `profitFactor` is
  `null` when gross losses are zero.
- `exposure` is zero when `n` is zero.
- `drawdown` is zero while `runningPeak` is at or below zero, the run's and a walk-forward
  window's rebased one alike (`walk-forward.ts` guards the same case): section 8 lets a forex
  run's equity go non-positive, so a window can start from a baseline of zero and never rise.

So a run of 126 sessions or more that never opens an operation has every return zero, a zero
deviation, and comes back with `sharpe`, `winRate` and `profitFactor` `null`, `cagr` and
`totalReturn` zero. `winRate` and `profitFactor` count operations not closed by `period_end`;
`stopOuts`, `spread`, `slippage` and `swap` sum the operations.

**Shared helpers, no B3 change.** `mean`, `sampleStdev` and `MIN_ANNUALIZED_SESSIONS` (126) move
out of `backtest-metrics.ts` into a small internal module, `internal/return-stats.ts`, which both
metric modules import. It is a pure move: B3's `SESSIONS_PER_YEAR` (252), its CDI compounding and
every B3 formula stay where they are, and no B3 output or golden changes. The rest is written in
the forex module rather than by generalising `computeBacktestMetrics`, which is typed on
`Centavos`, compounds CDI and is guarded by goldens this ticket must not touch.

**Walk-forward**: adapted, not reused. `walk-forward.ts` is centavos- and tax-shaped. Forex
windows follow `walk-forward.ts`, ADR-0013 "Walk-forward" and ADR-0023 items 3 and 5: consecutive
windows of `windowSessions` points of the curve (period sessions, warm-up and gaps included), the
last shorter; each window's baseline is the previous point's equity (`initialCapital` for the
first), its drawdown restarts there, and its metrics read the window's own observed and
post-warm-up sessions with the guards above; an operation (and its costs) belongs to the window
its `openedAt` session falls in. ADR-0023's tax rule has no forex counterpart. The engine
computes the windows; showing them is #415's choice.

### 10. Notes and errors

New `NoteCode` members, appended to `noteCodes` and mirrored in contracts' `noteCodeSchema` and
the web's note strings (`backtests/strings.ts`): `forex_costs_simplified` (every forex run),
`intrabar_stop_assumed`, `swap_rounded_to_zero`, `missing_bars`. Reused with their meaning:
`swap_not_modeled`, `stale_price`, `warm_up_sessions_excluded`, `short_window_not_annualized`,
`non_positive_equity`, `risk_free_rate_defaulted`, `negative_cash`.

`missing_bars` counts the slots between the period's first and last bar that hold no bar; period
sessions before the first bar or after the last are carried in the curve and not counted as
missing. `forex_costs_simplified` and `risk_free_rate_defaulted` are on every run. Notes come out
in `noteCodes` order. A walk-forward window's own notes are not reported, as in B3's walk-forward.

`provenance` is the frozen one: `truncated` reports the view's candles and quotes against the
referenced instruments at `end`, and `dataVersion` and `datasetNotes` come from the view (a pair
has no delisting, so the survivorship note ADR-0004 asks for is the provider's own description of
its candles, passed by #415 in `datasetNotes`).

### 11. The reference strategies (decisions 2 and 3)

**v1 ships three**: trend, channel breakout and mean reversion. **Carry is out**: it needs a
condition on the pair's swap rates, which the condition language cannot read, and rates exist
only with an OANDA token. Nothing here is designed for it.

The trend and breakout references are `D1` and the mean-reversion reference is `240m` (below).
Every reference sizes `fixed_risk` at `0.02` and stops at `2 × atr(20)`, both from the Turtle
rules ("No trade could incur more than 2% risk"; stops "at 2 N below the entry for long
positions"; `N` is Wilder's ATR over 20 days, the same recursion as the engine's `atr`). #415's
risk setting replaces the fraction, as recipes do (ADR-0064).

| id                        | long entry                                                                                         | long exits                                          | evidence               |
| ------------------------- | -------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------- |
| `fx-trend-sma-50-200`     | `sma(50) > sma(200)`                                                                               | `opposite_signal`; stop                             | documented             |
| `fx-donchian-20-10`       | `close > donchian_high(20)`                                                                        | `opposite_signal`; `close < donchian_low(10)`; stop | documented             |
| `fx-bollinger-rsi-revert` | `low <= bollinger_lower(20, 2)`, `close >= bollinger_lower(20, 2)`, `rsi(14) < 30`, `adx(14) < 20` | target `indicator: sma(20)`; stop                   | weak, said on the page |

The short side mirrors each (`<` for `>`, `donchian_high(10)` for the exit, `high >= upper` with
`close <= upper`, `rsi(14) > 70`).

- **Trend.** Moskowitz, Ooi and Pedersen (2012) document time-series momentum in currency
  forwards (nine currencies against the dollar) at one- to twelve-month horizons; they trade the
  sign of the past 12-month excess return, held one month, volatility-scaled. That rule cannot
  be written without a lagged-price operand; a 50/200 moving-average crossover is the trend rule
  the DSL can state, and 50 and 200 are the pair StockCharts' ChartSchool uses for a medium- to
  long-term crossover. The page says the paper is evidence for trend in currencies, not for these
  parameters. Like the paper's strategy it is always positioned: after a stop it re-enters at the
  next open if the averages still agree. ChartSchool also warns that crossovers "will produce
  many whipsaws" without a trend.
- **Breakout.** Turtle System 1 (OriginalTurtles.org): enter on a 20-day breakout, exit on the
  opposite 10-day breakout, stop 2N; the Turtles traded the Swiss franc, Deutschmark, pound, French
  franc, yen and Canadian dollar futures. Donchian channels exclude the current bar (ChartSchool).
  **Departures, said on the page**: the reference enters and exits on a close beyond the channel and
  fills at the next open, where the Turtles bought the moment price exceeded the channel; no
  skip-after-a-winner filter, no 55-day failsafe, no adding units at ½N. 55/20 (System 2) is the
  user's copy to make. `opposite_signal` is listed **before** the 10-bar exit, and the order matters
  (section 1): a close below the 20-bar low is also below the 10-bar low, since a 20-bar minimum is
  at or below the 10-bar one, so with the condition first that bar would only close the long and the
  short breakout would be lost; listed first, the bar is a reversal into the new 20-bar breakout,
  which the Turtles would also have entered. The rules are published free and in full on the site
  that calls itself "The Official Site of the Original Turtles" (now served from tradingblox.com);
  neither the PDF's pages nor that site name an author, and this ADR asserts none. It is not course
  material in the epic's sense: a freely published rule set, cited for two channel lengths and a
  stop, with nothing copied. No source for Richard Donchian's own four-week rule opened (Wikipedia's
  "Donchian channel" names him but not the rule; Investopedia refused the fetch), so the ADR does
  not cite one.
- **Mean reversion.** Bollinger's defaults are 20 periods and 2 standard deviations, population
  deviation (bollingerbands.com). Bollinger's own rule 8 says "closes outside the Bollinger Bands
  are initially continuation signals, not reversal signals". The entry is therefore a **tag that
  closed back inside**: the bar's `low` reached the lower band and its `close` is at or above it
  (mirrored for the short). A bar that closes outside the band never enters, so the reference
  fades no close rule 8 calls a continuation; rule 6 says a tag is not a signal on its own, and
  here it is confirmed by Wilder's RSI(14) below 30 and Wilder's ADX(14) below 20, "no trend" in
  Wilder's reading (both via ChartSchool); rules 2 to 4 are the license to confirm a tag with other
  indicators, and rule 21 says the bands work on bars of any length that hold enough activity. The issue's close-outside rule was not kept: it is the
  one rule 8 contradicts. The target is the middle band **as read at the signal bar**, a resting
  level, so the idea has a target and a reward-to-risk (#415). Evidence is weak and the page says
  so.
- **Mean reversion runs on `240m`**, which the issue allows ("H4 or daily"). Four conditions at
  once are rare: on about 520 daily bars (#412's full cache) the reference could close a run with
  no operation and so no summary to show, while the same cache holds about 3,100 four-hour bars.
  The cited defaults are stated in periods, not days (Bollinger's "20 periods", ChartSchool's
  "14 periods" for RSI and ADX), so they carry over unchanged. A four-hour bar is narrower than a
  daily one, so a bar holding both stop and target (section 7) is rarer, and only one fill in six
  lands on the 17:00 roll. The stop, `2 × atr(20)`, is the Turtles' daily rule applied to
  four-hour bars, an extrapolation the page states. Trend and breakout stay `D1`: their sources
  (twelve-month momentum, 20- and 10-day breakouts) are daily by definition.

The ADR does not assert a performance figure for any of them: their results are what the user's
own backtest on their own pair shows.

### 12. Where the reference strategies live (question 17)

`apps/web/src/modules/forex/strategy-catalog.json`, validated by `forexStrategyCatalogSchema` in
`packages/contracts/src/forex-strategy.ts`: an `id`, a `definition`
(`forexStrategyDefinitionInputSchema`), `evidence` (`documented` | `weak`), `references` (each a
title, a URL when public, the section or rule used, and the date it was read) and `notes`. A
reference URL needs the literal lowercase `https://` prefix, a host and no userinfo (any other
scheme, `javascript:` and `http:` included, fails the schema), since #415 renders it as a link. It
is shared and read-only like the recipe book (ADR-0064): a file the app reads, nothing in the
database, no migration. The `forex` module parses it once (`strategy-catalog.ts`), as
`recipes.ts` does, deep-freezes it at load (it is read-only data served from one module instance
to every user), and exports `forexStrategyCatalog` and `forexStrategyById` from its entry point
for #415. Where a user's copy of a forex
strategy is stored is #415's decision.

**Web changes in this ticket are what the types force**: the indicator-kind strings in
`strategies`, `radar` and `recipes` (en and pt-BR, through `/better-portuguese`), the radar facts
switch, the four note strings, `strategyTimeframes` in the B3 editor, and the B3 editor keeping
its indicator list to the kinds it edits today: a condition holding a new kind is shown
read-only and saved byte for byte, ADR-0008's existing rule for shapes the editor cannot draw.
The catalog file and its tests are the one deliberate web addition. No screen.

### 13. `ENGINE_VERSION` stays `0.21.0` (question 12)

Nothing persisted or checkpointed changes shape. The new indicator kinds and `240m` are additive
vocabulary; no stored definition can hold them, so no stored run, signal, config digest or
checkpoint reads differently, and the B3 goldens are untouched. `capabilities()` grows, but only
its `engineVersion` is read by the app. `runForexBacktest` is a new method with a new artifact
that #414 does not persist (the `assetReading` and ADR-0088 precedent). The day #415 stores forex
runs, later changes to the loop are judged against them.

### 14. BRL equivalent (question 13)

Not in the run. The issue asks for one; ADR-0088 section 2 already decided that the BRL
equivalent arrives with the first screen that shows it, as rows the view carries with an `asOf`
(`USDBRL` as a price, converted by its section 5 rule), never a scalar rate. A backtest summary
is such a figure: #415 converts the run's totals at the reading visible at the run's end and
labels the rate's date. Both ADRs say the same thing.

## Consequences

- **Data depth, from #412's code.** A pair's first refresh asks for `MAX_BARS_PER_REQUEST` = 5,000
  hourly bars (`forex-data-provider.ts`, `refresh-plan.ts`), about 208 forex sessions; the cache
  keeps 730 days (`RETENTION_DAYS`, `refresh.ts`), about 518 sessions or 12,400 hourly bars. Filling
  the cache to its cap is 3 requests per pair (the first refresh plus 2 more). On Twelve Data Basic,
  one credit per symbol per request with 8 a minute and 800 a day (`TWELVE_DATA_BASIC_LIMITS`), 8
  pairs cost 24 credits: three minutes of the per-minute quota and 3% of the day. OANDA has no
  planned quota (`limits: null`). With no recursive fallback (section 5), the reading that needs the
  most bars binds: `atr(20)` 120, `rsi(14)` 84, `adx(14)` 168. The trend reference reads everything
  from its 200th daily bar (`sma(200)`), so it has about 8 tradable sessions on a first refresh and
  about 318 on a full cache; the breakout reference from its 120th (`atr(20)`), about 88 and 398;
  the mean-reversion reference from its 168th four-hour bar (`adx(14)`, 28 sessions), about 180
  and about 490. On a full cache all three clear the 126 observed sessions `cagr` and `sharpe`
  need. Today `hourlyBars` asks only for the newest `count` bars, so a backfill needs the
  adapters to page backwards.
- **Cost.** Recursive readings over trailing windows cost about `warmUpCandleCount` steps per
  bar (`12N` for `adx`), and a run costs the bars it walks, from the period's first bar to its
  end, times the sum of its readings' windows; warm-up bars are read, not walked. The work budget
  of section 5 keeps the slowest admitted run measured, `rsi(1..21)` over 20,000 walked `60m`
  bars, at 85 s on one core of the development machine; the three reference strategies at 20,000
  walked bars take 8.8 s, 7.9 s and 66.1 s there. If a run outgrows a request, memoise
  readings per bar before considering a checkpoint.
- **D1 fills land on the 17:00 roll**, where retail spreads widen; the spread the user sets
  should be the one their broker shows at that hour. The strategy page says so.
- `UBIQUITOUS_LANGUAGE.md` gains **Forex strategy** (a forex definition: per-side entries and
  exits, `fixed_risk` on equity, no pair), **Reference strategy (forex)** and **Slippage
  (forex)**, and a note on **Sizing by risk (forex)** that a backtest's capital is its current
  equity (the five indicators came in part 1). `CONTEXT.md` gains the forex-readings invariant,
  the engine row's `runForexBacktest` and the `forex` module row's catalog. ADR-0004, ADR-0008 and
  ADR-0050 gain dated notes (all in part 2 of the delivery).
- **Left to #415**: storing a user's copies of forex strategies; the module screen and the
  strategy pages (sources, evidence, the departures listed in section 11); calling
  `runForexBacktest` with the views it loads (pair candles with warm-up, conversion pairs) and
  the user's spread, slippage, swap and risk settings; reading ideas off `signalAtEnd` and pricing
  them with `priceForexOperation`; the BRL equivalent (section 14); the walk-forward display;
  forex wording for `stale_price`, `no_market_price` and the new notes on screen; persisting runs
  if it wants them (with a contracts envelope, as ADR-0013's persisted-artifacts addendum did).
  Also, from the review of part 2:
  - **Clamp before calling.** The route clamps the period to the cached data before calling (the
    period bound, section 5), and applies `MAX_FOREX_BACKTEST_BARS` to the bar query, warm-up
    included, before fetching. A `D1` period is never refused by the slot bound, so the clamp is
    what keeps it small: without it two bars a century apart yield about 29,000 curve points.
  - **Size the route to the worst run.** The per-user rate limit on the run route is sized to a
    run that can cost about 100 s of CPU, and the worst admitted definition (section 5) is
    benchmarked on a real Vercel function before the route's `maxDuration` is fixed.
  - **Parse at the edge.** The request is parsed with the contracts input schemas, its body size
    capped, and parse exceptions caught: a `not` chain thousands deep overflows the stack inside
    Zod before the depth refine runs (existing `condition.ts` behaviour). A stored copy is
    re-validated with the input schema before a run; the engine also refuses on its own.
  - **No engine message to the client.** An engine `message` is never forwarded: `invalid_input`
    is mapped by `path` to fixed pt-BR copy, the work-budget and period refusals included.
  - **Copies and tenancy.** A user's copy of a catalog strategy is a clone (the catalog is
    frozen). The copies table carries `user_id`, goes through a user-scoped repository, ships an
    isolation test and joins the LGPD export and account deletion. Runs are rate-limited per user,
    and a run never accepts another user's strategy.
  - **The report states its basis.** It says marks are at the mid and shows the annualization
    basis (`sessionsPerYear`) beside the annualized return and Sharpe.
  - **Backfill before a first backtest.** #415 loads the views, so the module fills a pair's
    cache to its 730-day cap (paging the adapters backwards, within the quota planner) before it
    runs a pair's first backtest; the reference defaults stay as sourced.
  - **Repeated ideas.** A state-based entry such as `sma(50) > sma(200)` makes `signalAtEnd`
    report the same side on every bar while the condition holds, so the screen decides how a
    repeated idea is stored, shown and scored.
  - **A spread before any run.** A backtest refuses an instrument without `spreadPips`, and a
    user with only a Twelve Data key has no provider spread, so the module asks for one, with a
    labelled default it can justify, before any run.
  - **Dated 2026-12-03**: "Left to #415" is answered by ADR-0090 except user copies (issue #435)
    and the summary's BRL conversion (not built; ADR-0090 section 7); ideas, storage, scoring on open
    and the record are delivered in #415 part 2.

## Delivery: #414 in two PRs

One issue, two PRs, as #307 (parts 1 and 2) and #38 were delivered. **Part 1** (indicators and
`240m`; the PR says `Refs #414`) touches shared and B3 paths. **Part 2** (forex strategies,
`runForexBacktest` and the catalog; `Closes #414`) touches forex paths only, apart from the pure
move of three statistics helpers (section 9) and the docs of slice 8, and is cut from `main`
after part 1 merges. Every slice is TDD (`/tdd`), each acceptance test named below fails before
its slice and passes after; no B3 test changes its expectations and no file under `__golden__` is
touched.

**Part 1: indicators and `240m` (shared vocabulary, touches B3 paths).**

1. Donchian and Bollinger functions: hand-computed fixtures (`indicators/donchian.test.ts`,
   `indicators/bollinger.test.ts`); `channel-indicators.property.test.ts`: Donchian high at
   least every high of its window and equal to one of them, the current bar excluded; upper at
   least middle at least lower, symmetric about the middle, all equal on a flat window.
2. ADX: hand-computed from Wilder's definition (`indicators/adx.test.ts`); property: `0..100`,
   zero on a flat window; `warmUpCandleCount` is `12N` (`indicator-warm-up.test.ts`), with
   `CONTEXT.md`'s recursive-window invariant saying `12 * length` for `adx`.
3. Vocabulary and wiring: contracts schemas and bounds (`indicator-spec.test.ts`,
   `timeframe.test.ts`, `strategy-definition.test.ts` refuses `240m`), `computeIndicators`,
   `warmUpCandleCount`, `readingAt` (strict windows, ADX recursive), `indicatorSpecKey` in
   `packages/contracts/src/indicator-spec.ts` for the radar and its engine twin, the same key
   literals pinned in `indicator-spec.test.ts` and `collect-indicator-specs.test.ts`,
   `data-window.ts` and `forex-view.ts` lengths, capabilities conformance, one
   B3 `evaluateStrategy` test on a Bollinger condition; web strings, radar switch, editor.
4. Pipette scale: `IndicatorsInput.instrument` (`indicators-computation.test.ts` forex cases,
   I5 forex property in `forex-view-invariants.property.test.ts`).

**Part 2: forex strategies, `runForexBacktest` and the reference catalog (forex only).**

1. Contracts `forex-strategy.ts`: schema, coherence, input bounds, the order of `exit` kept as
   written, catalog schema with `https:`-only reference URLs (`forex-strategy.test.ts`,
   including both refusal tests of section 1 and a refused `http:` and `javascript:` URL).
2. Forex readings over bars (`forex/forex-readings.test.ts`); property: a reading at `t` is
   unchanged by appending bars after `t` and by removing bars before its window, and is `null`
   exactly while fewer than `warmUpCandleCount` bars end at `t` (no fallback).
3. Loop without costs: fills at the next open, exits in the order listed, reversal,
   `period_end`, `signalAtEnd` with both level kinds, `MAX_FOREX_BACKTEST_BARS`
   (`forex/forex-bar-loop.test.ts`, the file exporting the loop `walkForexBars`; the method itself is
   `forex-backtest-run.ts`); `forex-no-look-ahead.property.test.ts`; the work budget and period
   bound of section 5 (`forex/forex-reading-work.ts` and its test, and
   `strategy-catalog-work.test.ts` in `apps/web/src/modules/forex`).
4. Costs: spread, slippage, the split swap booking (`mark-forex-account.test.ts` unchanged and
   green), conversion, sizing, missed entries; a fixture where a stop on a non-gap bar with zero
   slippage realizes exactly `−risk` as `priceForexOperation` reports it.
5. Intrabar and gap rules (section 7) and stop-out (section 8), one fixture per rule.
6. Equity (carried sessions included), metrics over the two domains, walk-forward, notes,
   provenance (`forex/forex-backtest-metrics.test.ts`, naming a run of 126 sessions or more that
   never opens an operation and returns `sharpe`, `winRate` and `profitFactor` `null`, a run with
   a gap whose return lands on the next observed point, and a run whose equity touches zero); the
   move of `mean`, `sampleStdev` and `MIN_ANNUALIZED_SESSIONS` to `internal/return-stats.ts`
   with every B3 test and golden unchanged; the public method, the ADR-0013 addendum
   and frozen block (`scripts/check-adr-0013-frozen-block.sh`), `api.test.ts` arrays, note
   mirrors; `forex-backtest-invariants.property.test.ts` (I1 with only `truncated` changing, I3,
   I4, I5, and I7 prefix consistency up to a session `D`). I7 runs the same view to `D` and to
   the end of the span and requires, for the run to `D`: the equity curve equal to the longer
   run's points through `D`; the missed entries equal to those the longer run signalled before
   `D`'s last bar closed; and the operations signalled before then the same, an operation the
   longer run settled by `D` equal in full, and one it still held closed `period_end` at that last
   bar's close with the same opening fields (id, side, units, lots, `signalAt`, `openedAt`,
   `entryReference`, `entry`, stop, target, `risk`, `limitedBy`).
7. The catalog file and `strategy-catalog.test.ts` in `apps/web/src/modules/forex`
   (`forex-types.ts` already takes `ForexPair` and `ForexTimeframe` from the contracts exports:
   #425 swapped its local stubs before part 2, so this slice has none to replace): every entry
   parses, every reference has a source, and each reference strategy runs through `runForexBacktest` on a committed scenario
   series built so its expected operations (entry and exit instants, prices, pnl, spread and swap to
   the minor unit, a Wednesday triple rollover crossed) are derived by hand in the test, not
   snapshotted.
8. Docs: ADR-0004 gains a forex paragraph pointing here (spread required, slippage default,
   commission and tax not modeled, stop first inside a bar); ADR-0008 gains a one-line note that
   the forex definition is a second document over its condition language (section 1);
   `CONTEXT.md`'s strict-window invariant is qualified to B3 readings, with forex windows counting
   bars present and forex recursive readings `null` until their window is full (section 5); the
   glossary entries of Consequences.

**Fixtures.** The issue's acceptance criterion asks for a backtest fixture per reference
strategy "on recorded candles". This ADR uses hand-derived synthetic series instead, for three
reasons: no provider key exists in CI or in the repository, so nothing can be recorded there;
provider candles are licensed to the user's own key (ADR-0084), so committing them would
redistribute them; and an expectation derived by hand from the rules is a stronger test than a
snapshot of whatever the implementation produced. Recorded candles, if ever wanted, are a later
ticket.

**Clarified during implementation (2026-12-03).** Part 2's implementation fixed these rules
inside the sections they belong to; the sections of part 1's text that changed are:

- Section 3: `forex-calendar.ts` takes its timeframe type from the contracts export, not a stub.
- Section 4: what `ForexEntrySignal.indicators` holds and in which order.
- Section 6, Conversion: where a close inside a bar reads swap and other pairs' prices.
- Section 6, Figures: the `spread` and `slippage` of an operation count fills.
- Section 6, Sizing: `c_entry` and the order of the entry checks, including the 100,000,000-unit
  bound.
- Section 8: the stop-out test at the stop's reference, the target the bar opened through,
  `intrabar_stop_assumed` and `negative_cash`; a stop-out at an open that gapped through the
  stop fills at the open, for a long and a short alike; a zero used margin is never stopped out;
  the `period_end` valuation does not raise `negative_cash`, and `non_positive_equity` reports
  the state it leaves only on a run long enough to be annualized.
- Delivery, part 2, item 7: the stub swap was already done.
- Section 1, Coherence: how the engine's mirror checks the definition (bounds, then coherence).
- Section 5, step 5 and step 6: no entry or `signalAtEnd` before the first tradable bar.
- Section 9, the curve: the session point is the mark before the `period_end` valuation.
- Section 9, guards: `sharpe` is `null` on any non-positive observed equity, so no return is
  computed on one.
- Section 10: what `missing_bars` counts, the notes on every run, their order, and walk-forward
  notes.
- Delivery, part 2, item 6: what I7 asserts.
- Section 5, "What bounds a run" (and sections 2 and 4): the indicator work budget, the period
  bound and the 32-character decimal cap bound a run, not `MAX_FOREX_BACKTEST_BARS` alone. The
  budget counts the bars walked, from the period's first bar to its end, not the warm-up;
  `bollinger_*` weighs 12; the costs are re-measured, the slowest admitted run being
  `rsi(1..21)` over 20,000 walked `60m` bars (85 s).
- Section 1, Coherence: the engine mirror also refuses a bad `instrument`, `name`, condition
  constant, depth, node count and strategy `id`; contracts no longer exports kind arrays. The
  `name` bound is 1 to 120 Unicode code points on both sides.
- Consequences, "Left to #415": the run route's rate limit and `maxDuration` are sized to the
  worst admitted run, and the period clamp is what bounds a `D1` curve.
- Section 9: marks are at the close mid, and `exposure` reads the held flag at a session's last
  bar.
- Section 12: the reference URL rule and the deep-frozen catalog.
- Section 11 and References: Bollinger rules 2 to 4 and 21 replace the misattributed rule 11.
- Section 4: `ForexSignalLevelKind` and `forexSignalLevelKinds` name the kinds of a signal level.

## Considered options

- **`fx_pair` inside the B3 `StrategyDefinition`** (the issue's recommendation). Rejected: a
  forex definition would use four of its nine fields, need a placeholder `structureId`, add a
  long/short pair of entries the B3 model has no place for, and push forex exit kinds into the
  `ExitRule` union every B3 evaluator, editor, recipe and radar switch handles. Its intent, one
  strategy language, is kept: the condition language and indicators are shared.
- **A separate forex DSL** with its own expressions. Rejected: two condition languages to
  validate, evaluate and teach.
- **Forex-only indicators.** Rejected: a second operand and condition schema, generic over the
  spec type, to keep five kinds out of a B3 editor that can simply not offer them.
- **`runBacktest` for forex; a separate `evaluateForexStrategy`; a chunked forex run.** Section 4.
- **Fading a close outside the Bollinger band**, or any tag without a close back inside.
  Rejected by Bollinger's rule 8 (section 11).
- **A trend filter without ADX** (a 200-bar average as a direction filter, as in pullback
  systems). Rejected: it filters for a trend, the opposite of "ranging".
- **ADR-0050's strict windows for forex.** Rejected (section 5, gaps): one missing hourly bar would
  silence a 200-bar average for 200 bars, for a view-depth problem forex runs do not have.
- **ADR-0048's fallback for forex recursive readings** (read from the start of the series when
  the window is short). Rejected (section 5, readings): it trades on a number no chart shows.
- **`6N` for `adx`.** Rejected (section 2): 0.52 points of drift at length 14.
- **The spread from quotes when present.** Rejected for backtests: sparse quote rows would give
  one fill a measured spread and the next a setting.
- **Target first, or a seeded coin, inside an ambiguous bar.** Rejected: optimistic, or invented.
- **Generalising `backtest-metrics.ts` and `walk-forward.ts` over a money type.** Rejected for
  now (section 9).
- **Bumping `ENGINE_VERSION`.** Not needed (section 13).
- **Recorded provider candles as fixtures.** Rejected (Delivery, Fixtures).
- **Shorter, unsourced defaults to fit a short cache.** Rejected: the cache is backfilled instead
  (Consequences).
- **Mean reversion on `D1`.** Rejected (section 11): too few bars for four simultaneous
  conditions.

## References (read 2026-12-03)

- Moskowitz, Ooi and Pedersen, "Time series momentum", _Journal of Financial Economics_ 104
  (2012) 228–250: 12-month look-back, 1-month holding, positions sized to 40% ex-ante volatility;
  currency forwards AUD, EUR, CAD, JPY, NOK, NZD, SEK, CHF and GBP against USD (sections 2.4, 4).
  <https://w4.stern.nyu.edu/facdir/lpederse/papers/TimeSeriesMomentum.pdf>
- _The Original Turtle Trading Rules_, published free by "The Official Site of the Original
  Turtles" (originalturtles.org, redirecting to tradingblox.com/originalturtles; neither the PDF's
  pages nor the site name an author): chapter 2 (markets, including six currency futures),
  chapter 3 (`N`, `(19 × PDN + TR) ÷ 20`, seeded with a 20-day mean), chapter 4 (System 1: 20-day
  breakout), chapter 5 (stops at 2N, at most 2% risk), the exits chapter (System 1: 10-day
  opposite breakout).
  <https://www.tradingblox.com/originalturtles/originalturtlerules.pdf>
- John Bollinger, "Bollinger Band Rules", rules 2 to 4, 6, 8, 9 and 21:
  <https://www.bollingerbands.com/bollinger-band-rules>; and "Bollinger Bands" ("We use the
  population calculation for standard deviation"): <https://www.bollingerbands.com/bollinger-bands>
- StockCharts ChartSchool (charting platform documentation), each citing Wilder, _New Concepts in
  Technical Trading Systems_ (1978), which was not opened itself: "Relative Strength Index (RSI)"
  (14 periods, 70 and 30); "Average Directional Index (ADX)" (calculation; "no trend is present
  when ADX is below 20"); "Price Channels" ("doesn't include the most recent period", developed
  by Richard Donchian); "Moving Averages - Simple and Exponential" (50-day and 200-day crossover,
  whipsaws). <https://chartschool.stockcharts.com/>
- Tried and **not opened**: Neely, "Technical Analysis in the Foreign Exchange Market: A Layman's
  Guide", Federal Reserve Bank of St. Louis _Review_, 1997 (redirects to an index); CME Group,
  "Understanding Moving Averages" (HTTP 503); an OANDA execution-quality page (HTTP 404). None is
  cited for a figure. For Donchian's four-week rule: Investopedia, "Donchian Channels" (fetch
  refused) and Wikipedia, "Donchian channel" (opened; names Donchian, not the rule). Koijen,
  Moskowitz, Pedersen and Vrugt, "Carry" (2018) was not opened, since carry is out of v1.
