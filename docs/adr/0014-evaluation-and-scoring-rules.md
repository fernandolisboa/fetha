---
status: accepted
date: 2026-09-09
---

# Evaluation, backtest and scoring rules settled with the engine interface

## Context

Designing the engine interface (ADR-0013) surfaced eleven product questions that ADR-0004 (backtest
hygiene), ADR-0005 (decision scoring) and ADR-0008 (strategy DSL) had left implicit. The owner
answered them on 2026-09-09. This ADR records the answers as rules the engine implements and the
types in ADR-0013 encode; where a rule sharpens an earlier ADR it says so.

## Decision

- **Thesis claim (Q36; amends ADR-0005).** A thesis carries free-text rationale and an optional
  machine-checkable claim from a closed vocabulary (`ThesisClaim` in `packages/contracts`):
  `close_above` or `close_below` a level for an instrument, evaluated on the instrument's nominal
  close at the horizon session; or `operation_pnl_positive`, evaluated on the operation's P&L at
  the horizon. The Brier component of a score uses the claim's outcome against the stated
  confidence. Without a claim the score has `thesis.held: null`, no Brier term, and only P&L
  counts; the journal shows the thesis as unscored, never as held or failed. Users never mark a
  thesis held by hand.
- **Walk-forward (Q37; sharpens ADR-0004 and the glossary).** In v1 walk-forward is rolling
  sub-period metrics of the same strategy version: the run's period is cut into consecutive
  windows of `windowSessions` sessions and the run's metrics are reported per window next to
  the whole-run metrics, so instability across windows is visible; an operation belongs to the
  window where it opened. The windows are not out-of-sample tests: nothing is fitted on one
  window and tested on the next. Comparison across candidate strategies is done by
  hand-authoring versions and running each; there is no parameter optimization and no parameter
  space in the DSL (ADR-0008 stands).
- **Missed fill (Q38; amends ADR-0004).** When an entry signal cannot be filled because the
  selected series had no trades in the fill session, the entry is retried on each following
  session while the entry condition still holds at that session's evaluation, up to three
  sessions in total. After that, or as soon as the condition stops holding, the entry is recorded
  as a `MissedEntry` with `sessionsTried` and reason `no_trades`. Each attempt uses that session's
  own prices; nothing is filled retroactively. Each attempt re-instantiates the structure at that
  session's close (strikes from that session's chain, size from that session's prices and the
  run's current equity), so the other `MissedEntryReason`s arise at fill time too: `no_series_match`
  when no listed series satisfies the selection at the attempt's session, `degenerate_strikes`
  when two distinct strike ranks resolve to the same listed strike (resolved via
  `resolveOptionStrike`, ADR-0013 0.9.0 addendum), `unsizeable` when the sizing
  rule yields zero units at that session's prices (or the max loss is unbounded under
  `fixed_risk`), `limit_breach` under `enforce` (Q39). In the live evaluator (`evaluateStrategy`)
  the same three failures are `EvaluationRecord`s, not missed entries, because nothing is filled
  there (Q45).
- **Limit breach in warn mode (Q39; sharpens ADR-0004).** With `limits: "warn"` a breaching
  operation is filled at the requested size and the breach is recorded in the run's
  `limitBreaches` with its session and ticker, plus note `limit_breach_warned`. The operation is
  never sized down silently. With `limits: "enforce"` the entry is refused and recorded as a
  `MissedEntry` with reason `limit_breach`. A roll's own successor is checked the same way (#383):
  under `enforce` the roll is refused and the operation is held, unrolled, with note
  `roll_refused_limit_breach`; under `warn` the roll fills and the breach is recorded on the
  successor, the same `limitBreaches` shape an entry's own breach already takes.
  `maxOpenOperations` is exempt from a roll's own check either way, because a roll replaces one
  operation with one — it can never be the operation that pushes the count over the limit.
- **Counterfactual P&L for "do not enter" (Q40; sharpens ADR-0005).** The untaken operation is
  entered with the backtest fill model at the first fill opportunity after the decision. If the
  decision answered a signal, the operation is then closed by that strategy version's exit rules
  (or at expiry or the horizon, whichever comes first) and the counterfactual P&L is the realized
  result. If the decision came from a manually built structure, the operation is marked to market
  at the horizon session close. The decision's `origin` selects the rule; the cost model applied
  is the one stored with the decision.
- **Settlement proposal (Q41).** At an operation's expiry the engine proposes exercise for every
  long option leg and assignment for every short option leg that is in the money at the expiry
  session close by any amount, mirroring B3's automatic exercise; out-of-the-money legs expire
  worthless and stock legs are kept. Proposed fills carry the strike as price. The user confirms
  or corrects; the proposal never becomes a fill on its own.
- **Mark to market of an untraded series (Q42).** When an option series has no trade in the
  session being valued, its mark is the last traded price, flagged `stale` with the session of
  that trade, and the model fair value is reported alongside on the same leg. Totals use the
  stale mark; the UI shows both. In `runBacktest`, a stale mark whose session predates a visible
  corporate-action ex-date is rescaled by the factor(s) since its own session before use — see
  the #273 amendment under Q51.
- **Single expiry per structure (Q43; sharpens ADR-0008).** Every leg of a structure shares one
  expiry; the `Structure` schema encodes it (`expiry: "shared"`). Calendars and diagonals are out
  of the v1 catalog. Payoff is therefore always computed at that one expiry; a payoff surface for
  multi-expiry structures would be a new `expiry` value in the schema and a superseding ADR.
- **Pricing without a risk profile (Q44).** The builder prices an operation whether or not the
  user has a risk profile. Without one, limit checks are skipped, `limitBreaches` is empty and the
  artifact carries note `no_risk_profile`. Pricing never refuses for that reason; sizing by a
  `SizingRule` does (`unsizeable`, reason `no_declared_capital`) because it has no capital to
  size against.
- **No matching option series in evaluation (Q45; sharpens ADR-0008).** When the entry condition
  holds but no listed series satisfies the strike and expiry selection, the evaluation records an
  `EvaluationRecord` with outcome `no_series_match` and the selection that failed in `detail`. It
  is not a signal, does not reach the inbox and is visible in the evaluation log. The same holds
  for `degenerate_strikes` (two ranks collapsed onto one strike) and `unsizeable`.
- **Scoring without an operation (Q46; amends ADR-0005).** An analysis of a strategy version, or
  a decision that references no operation, is scored on its thesis claim only: `pnl`, `maxLoss`,
  `normalizedPnl` and `counterfactualPnl` are `null` with note `no_operation`, and the Brier
  component alone forms the score. ADR-0005's "realized P&L normalized by max loss" applies only
  when there is an operation to realize it on. A `normalizedPnl` is also `null` when the
  operation's max loss is zero (note `zero_max_loss`), since there is nothing to normalize by.
- **Intraday option fill volatility (amends ADR-0011).** ADR-0011 says an intraday option fill
  is priced at fair value with "that day's closing implied volatility"; that volatility is not
  visible before the session closes, so reading it would be look-ahead. The fill uses the latest
  implied-volatility index point visible at the fill instant (the previous session's close for
  any fill inside a session), the spot being the open of the fill candle, plus slippage, and
  carries `volatilitySource: "closing_iv_index"` and note `intraday_option_fill_at_fair_value`
  (ADR-0013, "Fills").
- **Implied-volatility rank (sharpens ADR-0008).** `iv_rank` is a 0-100 percentile rank of the
  underlying's implied-volatility index over `lookbackSessions` (formula in ADR-0013), so
  `iv_rank > 50` means the current index is above the median of its lookback.
- **No pyramiding in `evaluateStrategy` (Q47; permanent, not a #15 stopgap).** A strategy version
  never opens a second entry into an instrument that already has an open, active operation
  (ADR-0013 "Entry gating"): the entry condition is evaluated only when the instrument has no
  active open operation, for stock-only structures now and for structures with option legs once
  #23 lands. This is a product rule, not a limitation of the current implementation, so it is
  recorded here rather than in the #15 scope note.
- **Exit rule order (Q48; permanent, not a #15 stopgap).** `evaluateStrategy` and `runBacktest`
  both try an operation's exit rules in the strategy definition's own order; the first rule whose
  threshold or condition fires wins for that operation at that instant, and no further rule is
  evaluated. A strategy author controls precedence entirely by ordering the `exit` array; the
  engine never picks the "best" of several rules that would fire together. A roll rule's own
  `when` (#383) is evaluated for an operation only once no exit rule already fired for it at that
  same instant: exit always wins the tie, the same discipline Q48 already gives the `exit` array's
  own rules over each other, extended to the one adjustment kind that can also close the operation.
- **`evaluateStrategy` always warns on a limit breach (Q49; permanent, not a #15 stopgap).**
  Unlike `runBacktest`, which takes `config.limits: LimitMode`, `evaluateStrategy` has no enforce
  mode: a signal is a proposal for a human to act on, so a risk-profile breach is always recorded
  (`limitBreaches`, note `limit_breach_warned`, Q39's warn semantics) and never blocks the signal
  from reaching the inbox. Refusing a signal outright would take the decision away from the user
  this seam exists to inform.
- **Exit rule bases for a stock leg (Q50).** `profit_target` and `stop_loss` are evaluated against
  a base computed once per operation from its entry legs, priced with `priceStockLegs` at the
  entry prices (never the current close, which would let the base drift as the position moves):
  `profit_target`'s base is `|netPremium|`; `stop_loss`'s base is `maxLoss` when it is finite, or
  `|netPremium|` when `maxLoss` is `"unbounded"` (a net-short stock position), since there is no
  other bounded figure to measure a stop against. A base of zero (a delta-neutral pair of legs at
  the same entry price) means the rule can never fire; the evaluation record's `detail` names the
  rule and says so, since `EvaluationRecord` carries no structured reason.
- **Corporate actions across an open position in `runBacktest` (Q51).** `Operation.legs` stay
  nominal at every step — the same scale `evaluateStrategy` already rebases its own exit-rule
  comparisons against (Q50, ADR-0013 "Exit rule evaluation") — so nothing is applied twice.
  `runBacktest` itself, wherever it marks, fills or realizes P&L for an open leg, uses that leg's
  effective share count `quantity / F` and effective entry price `entryPrice × F`, where `F` is
  the product of every visible split/reverse-split factor with `exDate` strictly after the
  operation's own `openedAt` and at or before the session in question (`splitFactorProduct`,
  shared with `evaluateStrategy`). A dividend-type factor is treated as reinvestment at the
  ex-date price: it changes `F` the same way a split does, and the run books no separate cash
  dividend. `F` need not divide `quantity` evenly; the effective count is never rounded mid-run,
  except that a count within the stored factor's rounding of a whole number is that number
  (ADR-0013, `0.25.0` addendum, #505).
  For a real or paper portfolio the web hands the engine legs already on today's basis, with the
  opening moved to the last event rolled in (ADR-0021, #564).
  Where a fill or a close needs an integer number of shares to trade, the leg trades
  `floor(quantity / F)` shares and the fractional residue `quantity / F − floor(quantity / F)` is
  cash-settled at that same fill's own price and folded into the operation's `pnl`; it is never
  dropped and never made to throw on caller-supplied quantities that do not divide evenly. A
  `period_end` close trades no shares to begin with, so it has no residue: the whole nominal
  quantity is a mark, per "Simulated operations" above. `F` is read at the same instant as the
  candle it rebases — a fill's own candle and a same-session mark both read visibility at that
  session's close, never at some other instant that could disagree over which factors are
  visible yet (I1) — and a factor that would blow the effective share count past a safe integer
  (a near-zero factor) is `invalid_input`, never a value `toQuantity`'s own invariant throws over.
  A **pending entry** filled on a session after its own signal is rescaled the same way before it
  trades at all: if a split's `exDate` falls strictly after the signal session and at or before
  the fill session, the entry's own `quantity` — decided by `evaluateStrategy` against the
  pre-split price — is divided by that same `F` (rounded to the nearest share, read at the fill
  session's close, the same single reading instant as every other caller above) before the fill,
  so it lands on the post-split share count the fill's post-split price actually trades at, never
  the pre-split count at a post-split price. A factor that rounds a pending entry's quantity to
  zero, or past a safe integer, is `invalid_input` the same way.
  - **Amended by #69 part 2 (ADR-0013 addendum, `ENGINE_VERSION` `0.8.0`): an option leg rebases
    the same way, and its strike derives when no listed epoch reflects the split yet.** `F` above
    was already written leg-general — this rule never carved out a stock-only exception of its
    own — but the implementation did, through a stock-only gate the #23 round-2 batch and ADR-0013's
    "Known gap" note left in place pending #69. That gate is now removed: an option leg's
    `quantity` and `entryPrice` rebase by the same `F`, keyed by `operation.underlying` (factors
    are recorded per underlying; the option keeps its own ticker across the event, ADR-0056). An option leg's quantity
    window is capped at its own expiry (an option cannot be split after it ceases to exist). Its
    strike follows the ADR-0013 `0.8.0` addendum's correctness round 2 rule, the single statement
    of it: the strike is a property of the series, not of the holding, so there is no entry-time
    comparison at all — `resolveOptionStrike` reads the latest visible epoch's strike as-is unless
    a visible factor on the underlying is ex-dated exactly on the pricing session capped at the
    series' expiry (ADR-0013 `through`) (derived, confidently, since that session's own epoch
    cannot exist yet) or ex-dated earlier with no
    epoch of its own confirming the strike reflects it (kept as read, but flagged, since a genuine
    ingestion gap and an already-correct early backfill are indistinguishable from here). An
    exercised or assigned option leg's real trade floors its rebased quantity to a whole share,
    cash-settling the fractional residue immediately at that leg's own strike — the same residue
    treatment this rule already specifies for a stock leg's fill — while the full unrounded
    effective quantity still feeds the average-cost and residual-position bucketing, so a settled
    option leg nets correctly against a stock leg already in the same operation (a collar, a
    covered call). See the ADR-0013 `0.8.0` addendum for the shared `resolveOptionStrike` helper
    and its two notes, `option_strike_derived_across_corporate_action` and
    `option_strike_unadjusted_across_corporate_action`.
  - **Amended by #273 (ADR-0013 addendum, `ENGINE_VERSION` `0.10.0`): a stale mark rescales across
    the corporate action it predates, and so does a pending settlement's residual.** `F` above
    already rebases a held leg's own `quantity`/`entryPrice`; it says nothing about the _mark_
    `runBacktest` reads to value or close that leg, which Q42 lets carry forward from an earlier,
    untraded session. When that carried-forward session falls before a visible ex-date and the
    mark session falls at or after it, the mark sits on a scale the already-rebased `quantity` no
    longer shares. `lastKnownLegPrice` (`computeMarkValue`, `closePeriodEnd`) now rescales such a
    mark by the factor product over `(row.session, markSession]` — the same `corporateActionFactorThrough`
    window shape as `F` itself, just anchored at the stale row's own session instead of the
    operation's `openedAt` — before any quantity multiplies it, kept at full `decimal.js`
    precision rather than rounded to `PRICE_SCALE` first (a round-then-multiply order would
    manufacture or drop P&L the unrounded multiplication never would). A pending settlement's own
    residual stock (built at the expiry session's scale, held until a later fill or the period-end
    sweep closes it) rebases the same two ways: its quantity and average cost by the factor
    product over `(expirySession, closeSession]`, floored to a whole share for the real residual
    fill with the fractional remainder cash-settled immediately (mirroring the stock-leg exit
    residue Q51 already specifies), and its own mark through the identical stale-mark rescale. One
    run-wide note, `stale_price_across_corporate_action` (`STALE_MARK_RESCALED_ACROSS_CORPORATE_ACTION_NOTE`,
    reusing the code `option-pricing.ts`'s IV-suppression note already uses for the same
    underlying situation, with its own message), is rolled onto `BacktestRun.notes` the first time
    any leg or residual is actually rescaled. `score.ts`'s own horizon mark (`markLegsToHorizon`,
    `settlementPnl`'s `"kept"` branch) had the identical gap — `resolveLegMarketPrice`'s `stale`
    flag already named the carried-forward session, but the mark itself was never rescaled against
    it — and is fixed the same way, sharing `legSplitFactor` rather than inventing a second
    calculation.
    The note is no longer run-wide and mark-only: it is also emitted for pricing and spot
    rescales (ADR-0013, the #285 addendum).
- **Exit-fill retry has no cap (Q52; permanent, not a #16 stopgap).** Q38's three-session retry
  window is explicit about _entries_ only. An exit signal that cannot fill (no trade at the next
  session's open) is retried at every following session's open — the same pending exit, the same
  legs, no new `EvaluationOutcome` — until it fills or the run's `period.to` sweeps the still-open
  operation closed with `period_end` (never a fill, never a cost, per the "Simulated operations"
  rule in ADR-0013). There is no `MissedExit`: the type vocabulary has none, and a position that
  never closes inside the run is still fully accounted for by the `period_end` close. This is the
  conservative reading of "retried indefinitely" a hygiene-first backtester should default to,
  since discarding an unfilled exit would silently understate risk. A pending roll's own fill
  (#383, `resolvePendingRollFills`) is retried the same unlimited way, for the same reason: a leg
  with no trade at the fill session's open stays pending until one exists, or `period.to` sweeps
  the still-held, never-rolled operation closed with `period_end` instead.
- **A stranded entry retry is finalized at `period.to`, not dropped (Q53; permanent, not a #16
  stopgap).** If the period ends while an entry fill is still being retried (no trade yet, fewer
  than three attempts made), the run records one `MissedEntry` with `reason: "no_trades"` and
  `sessionsTried` equal to the attempts actually made, rather than discarding it silently.
  `evaluateStrategy` is not called on the final session (there is no next session left to fill
  into), so this finalization happens directly in the period-end sweep.
- **Scoring details settled with `score` (Q54, #29; sharpens ADR-0005 and Q40/Q46).** Proposed by
  the implementing agent on 2026-09-25 and pending the owner's review on the PR.
  - _No look-ahead at the horizon._ The horizon session close must be strictly after `decidedAt`;
    otherwise `score` is `invalid_input`, and the journal refuses such a horizon when a decision
    is recorded (a decision taken after today's close cannot have today as its horizon). A stored
    horizon that is not a trading session is scored on the first session on or after it.
  - _Thesis._ `close_above`/`close_below` compare the nominal D1 close at the horizon session
    strictly (`>`, `<`). `operation_pnl_positive` on a "do not enter" decision is judged on the
    counterfactual P&L, the operation not taken being the operation the claim is about; without an
    operation it is `invalid_input`.
  - _P&L of a taken operation_ (enter, hold, adjust, exit) runs from the legs' entry prices to the
    horizon close, net of entry costs from the stored cost model, the same fill-cost model the
    counterfactual uses. Quantity closed by `realizedFills` realizes at the fill price net of its
    costs; the rest is marked at the horizon close with Q42's stale mark and Q51's split factors —
    amended by #273: the stale mark itself is rescaled by the factor(s) since its own session, the
    same gap and the same fix as `runBacktest`'s own mark, since `score.ts` had it too.
    Option legs whose expiry is on or before the horizon are valued at intrinsic value at the
    expiry close, as `proposeSettlement` would settle them. A leg with no visible price is
    `insufficient_data`, never a silent zero. Income tax is not modeled in a score on either path:
    the score measures judgment on the operation, not the user's tax position.
  - _"Do not enter"_ held nothing, so its `pnl` is zero and its `normalizedPnl` is zero over the
    operation's max loss (null when that is unbounded or zero). A counterfactual that never fills
    before the horizon is `null` with note `missed_entry`.
  - _Inputs of a signal or a saved operation (#26)._ `realizedFills` is always empty and the
    operation is rebuilt from the decision's snapshot: a signal's proposal prices, or, for a
    saved operation, its legs re-priced by `priceOperation` at the decision instant. A decision
    on a held operation of the real portfolio reads its operation and `realizedFills` from the
    portfolio's fills instead (ADR-0022).
  - _Storage and job._ The nightly job scores after ingestion and evaluation, once per decision,
    append-only. A decision that cannot be scored reaches a terminal "unscorable" row with its
    reason instead of being retried forever: at once for errors no later data can fix, and five
    sessions after the horizon for missing data.

## Consequences

ADR-0004 stays in force with three sharpened points (retry window for missed fills, warn-mode
semantics, walk-forward meaning). ADR-0005 stays in force with the thesis claim as the only source
of `thesis.held`, one explicit counterfactual rule and a thesis-only score when there is no
operation. ADR-0008 stays in force with a single shared expiry per structure and no parameter
space. ADR-0011 stays in force with one amendment: the volatility of an intraday fair-value fill
is the latest index point visible at the fill instant, never the fill session's own close.
ADR-0013 stays in force: Q52 and Q53 are the permanent rules its #16 addendum already implemented,
recorded here rather than as a #16-scope stopgap. The glossary gains "Thesis claim", "Implied
volatility index", "Settlement proposal", "Missed entry", "Leg template", "Evaluation record" and
"Checkpoint", and rewrites "Walk-forward".

## Amendment (2026-10-13, ADR-0067)

A suggestion (a radar match priced for one lot) carries a thesis claim from Q36's vocabulary,
derived by the app rather than stated by a user: `close_above`/`close_below` its single break-even
(side read from the engine's payoff at its highest sampled underlying) or `operation_pnl_positive`
when it has none or several. It is scored by `score` under Q54's rules as an `enter` on the lot at
the engine's own leg prices, no fills, origin `manual`, with confidence asserted as `1`, so its
Brier is its miss rate and is never shown. See docs/adr/0067.
