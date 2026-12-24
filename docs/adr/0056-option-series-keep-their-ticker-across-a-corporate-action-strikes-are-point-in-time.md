---
status: accepted
date: 2026-09-30
---

# Option series keep their ticker across a corporate action; strikes are point-in-time (#69, amends 0014, 0017)

## Context

B3's real behavior, verified against COTAHIST for BBAS3's 2-for-1 split (ex-date 2024-04-16): all
231 option series traded on both the last pre-split session and the first post-split session kept
their own ticker and ISIN, with `PREEXE` (strike) halved and rounded to the cent —
`BBASB310` `29.95` → `14.98`, `BBASD350` `27.19` → `13.60`. B3 lowers a series' strike the same way
for a cash dividend. This amends ADR-0014 (via ADR-0013's #23 addendum, "a real split forces a
re-listed, exchange-adjusted option series") and ADR-0013's own "known gap" note that assumed a
split forces a series rollover (a new ticker): the ticker and ISIN are stable across the event, only
the strike moves.

`option_series` (ADR-0017) is keyed by ISIN and upserted by the nightly registry: `ticker`,
`underlying`, `right`, `strike`, `expiry` and `style` update on every conflict, but `as_of` is set
once on insert and only ever moves backward. Once a strike changes, the row's `strike` column
becomes the _latest_ value while its `as_of` stays the _earliest_ one the row has ever carried —
every `MarketView` built from that row, however old the instant it is built for, sees the
post-event strike stamped with a pre-event `asOf`. `buildOperationMarketView`'s own price-matching
(`optionPricesByTicker`) compares a day-price row's own strike against that single, always-current
series strike, so a pre-event `option_daily_prices` row (correctly stamped with the pre-event
strike) is silently dropped once the registry has moved past it — the fix in this ADR closes that
symptom too, since the series row is no longer a single strike but a strike history.

This ADR is scoped to the market-data layer: the data model, the writers and the loaders. It does
**not** rebase an _open operation's_ option legs across the event the way ADR-0014 Q51 already
does for stock legs (`splitFactorProduct`) — that remains the engine gap ADR-0013's #23 addendum
flagged (`option_strike_unadjusted_across_corporate_action`), tracked as a follow-up PR of the same
issue (#69). Resolved by #69 part 2, ADR-0013 `0.8.0` addendum: strike from the latest visible
epoch; derived only for a factor ex-dated on the pricing session itself (capped at expiry);
otherwise kept and flagged `option_strike_unadjusted_across_corporate_action` (repurposed).

## Decision

**A strike epoch** is the first instant a listing cycle `(ticker, expiry, right)` is known to have
carried a given `strike`. `option_series_strikes` (migration 0033) stores one row per epoch:

```sql
CREATE TABLE option_series_strikes (
  ticker  text NOT NULL,
  expiry  date NOT NULL,
  right   text NOT NULL,
  strike  numeric(18, 8) NOT NULL,
  as_of   timestamptz NOT NULL,
  PRIMARY KEY (ticker, expiry, right, strike)
);
```

Reference data (CLAUDE.md's read-only exception): no `user_id`, no isolation test, the same class
as `option_series` itself.

- **Writers.** `upsertOptionSeries` (the nightly registry) and `upsertOptionDailyPrices` (COTAHIST)
  each upsert the epoch they just observed — `(ticker, expiry, right, strike)` from the row they are
  already writing, `as_of` the same instant that write already carries (`ingest.ts` calls both with
  that session's own close, `trading.close`) — with `ON CONFLICT (ticker, expiry, right, strike) DO
UPDATE SET as_of = LEAST(existing, excluded) WHERE existing.as_of > excluded.as_of`. The same
  monotonic rule ADR-0017 already uses for `option_series.as_of`: a re-ingested older snapshot can
  never erase a newer epoch a later run already recorded; the `WHERE` guard additionally skips the
  row rewrite entirely once an epoch's `as_of` can no longer move, which is every night for a series
  whose strike has not changed since it was first epoched. `option_series.strike` is untouched and
  stays the current strike, the value search and the series page read. The row write (`option_series`
  or `option_daily_prices`) and the epoch write are two separate statements that autocommit one by one
  (ADR-0017: `run()` writes through the plain handle, outside the lock's transaction). A crash between
  them on a strike-change session leaves the new row with only the old epoch until the session is
  ingested again: no `succeeded` marker was written, so the retry redoes both statements and the
  epoch catches up. The conflict target is a numeric column, but
  the registry hands over strikes as unnormalized text (`"340"`, `"100,39"` pre-parse); two ISINs on
  one `(ticker, expiry, right)` whose strikes differ only textually (`"14.98"` vs `"14.980"`) are the
  same numeric value and the same conflict target, so the in-memory dedupe key before the batched
  `INSERT` normalizes the strike (`new Decimal(strike).toFixed(8)`) rather than comparing the raw
  strings — otherwise a single batch could try to affect the same conflict target twice, which
  Postgres refuses.
- **Backfill (same migration).** Every strike B3 has ever priced becomes an epoch from history
  already ingested, no new source, in three steps:
  1. `INSERT ... SELECT ticker, expiry, right, strike, min(as_of) FROM option_daily_prices GROUP BY
ticker, expiry, right, strike ON CONFLICT DO NOTHING` — one epoch per distinct strike ever
     traded, dated its earliest trade.
  2. For a `(ticker, expiry, right)` cycle with **no other-strike price row** (never traded, or
     only ever traded at the one strike `option_series` already shows): `INSERT ... SELECT ticker,
expiry, right, strike, min(as_of) FROM option_series ... GROUP BY ticker, expiry, right,
strike ON CONFLICT DO UPDATE SET as_of = LEAST(existing, excluded)` — the registry's own
     current strike and `as_of`, `LEAST`-folded across duplicate ISINs on the same natural key.
     Safe here only because there is no other-strike trade this strike could misdate: with nothing
     to compare against, the registry's own `as_of` is the earliest instant this strike is known
     to have existed.
  3. For a cycle that **does** have other-strike price rows (the corporate-action case: the cycle
     traded at an old strike, then the registry moved to a new one): the current strike is dated
     `GREATEST(option_series.as_of, the open of the first trading session whose close is later
than the last other-strike trade's own as_of)` — never the last old-strike trade's own close,
     and never `LEAST`ed against the series' possibly pre-event `as_of` the way step 2 folds it.
     The old strike stops being current strictly after its last observed trade; the new strike can
     only be dated from the very next session, the earliest instant nothing contradicts it yet.
     `ON CONFLICT DO NOTHING`, since a strike already epoched by step 1 or 2 needs no correction
     here.

  **Invariant, scoped to this backfill:** within one `(ticker, expiry, right)` cycle, no two strikes
  the three steps above insert ever land on the same `as_of`. Step 1 dates a strike at a session's
  own close (`option_daily_prices.as_of`); step 3 dates the current strike at a session's own open
  (or later, the registry's own `as_of`) — never the same instant a trade-derived epoch can carry,
  since a session's open and close are always distinct timestamps. Step 2 only ever fires for a
  cycle with a single strike in play, so it has no other epoch in the group to collide with.
  Enforced by an integration test, not the schema: the primary key is `(ticker, expiry, right,
strike)`, not `(..., as_of)`, so nothing at the database level actually forbids two strikes
  sharing an `as_of` — it is a property of how the three backfill steps choose their timestamps,
  not a constraint. **The live writers do not share this guarantee.** `ingest.ts` calls both
  `upsertOptionSeries` and `upsertOptionDailyPrices` with the same `as_of` for a session (`trading.
close`): if the registry and COTAHIST ever disagreed about a session's strike for the same cycle
  (the registry already shows the adjusted strike while COTAHIST still reports the old one, or vice
  versa), both epochs would land on that session's own close, violating the invariant going
  forward. `collapseSeriesByTicker`'s tie rule (`isEarlierOnExactTie`, ADR-0013's #21 addendum,
  "Selection tie-breaks are deterministic") then decides the collapsed view on an exact tie by
  taking the lower strike. Not observed in the real BBAS3 files — the registry and COTAHIST agree
  on the strike for both 2024-04-15 and 2024-04-16 — so this is a documented residual, not a
  reproduced failure.

- **Loaders.** Every place that builds `OptionSeries[]` for the engine now emits one row per epoch:
  `strike` and `asOf` come from `option_series_strikes`, `underlying` and `style` from
  `option_series`, left-joined on `(ticker, expiry, right)`, filtered by
  `coalesce(epoch.as_of, option_series.as_of) <= ceiling`. The `COALESCE` fallback to
  `option_series`'s own `strike`/`as_of` applies only to a cycle with **zero** matching epoch rows
  (a write from before this ADR landed, or a gap the backfill did not reach) — it resolves exactly
  as it did before this table existed. A cycle that **does** have epoch rows is filtered by each
  row's own `as_of`: an epoch recorded later than the queried instant is simply **absent** from
  that query's result, never shown early at its eventual strike. This needed no engine change:
  `resolveSeries`/`collapseSeriesByTicker`
  (`packages/engine/src/internal/resolve-series.ts`) already resolve the latest-visible-`asOf` row
  per ticker among however many `MarketView.optionSeries` rows share that ticker (ADR-0013's #23
  addendum) — the engine was built for several rows per ticker from the start, only the loader ever
  produced just one.
  - `optionSeriesInWindow` (`loadMarketViewWithCalendarVersion`) and `optionSeriesForUnderlyingAt`
    (`buildOperationMarketView`) both switch to the epoch join. `optionChainForUnderlying`,
    `searchOptionSeries` and `optionSeriesDetail` (the closing chain, the Ctrl K palette, the series
    page) keep reading `option_series` directly for the strike they **display** — they show the
    _current_ strike by design, the same thing the registry already gives them, and multiplying
    their rows by epoch would only add noise to a UI that has never shown history. Matching a
    day-price row to its listing cycle is a separate concern from display, amended by #274 below.
  - `optionChainTickerCap` (`DEFAULT_OPTION_CHAIN_TICKER_CAP`) now bounds distinct tickers, not
    rows: one series can contribute more than one epoch row, so a row-count cap would refuse a
    universe under the real ticker bound just because a handful of its series each split twice. A
    two-step query first bounds the ticker count to `cap + 1` (refusing before it ever
    materialises an epoch row) and only then fetches the epoch rows for exactly those tickers, so
    the follow-on price query's `inArray` bind list stays within the same limit it always has. The
    epoch rows themselves are not separately capped (KISS): `DEFAULT_OPTION_CHAIN_TICKER_CAP`
    tickers times a handful of epochs each is far under the volume
    `DEFAULT_OPTION_PRICE_ROW_CAP` already treats as safe for the heavier follow-on price query,
    which is untouched — `option_daily_prices` is not epoch-joined and its row volume does not
    change.
  - **Amended by #274.** The first cut of this ADR had `buildOperationMarketView`'s price/series
    match (`optionPricesByTicker`) compare a day-price row's strike against the _latest epoch
    visible at `at`_ only, and the chain's own fix compared it against the epoch visible at the
    price row's own `as_of`. Both broke on the live writers' own tie: `ingest.ts` (`~419`/`~436`)
    stamps the registry write and the COTAHIST write for one session with the same `trading.close`,
    so on the session the two sources disagree the pre- and post-event epoch can share the exact
    same `as_of` — a day-price row then depended on undefined SQL order among equal `as_of` values.
    A second cut shared one membership rule (`buildStrikeEpochsByCycle`/`priceMatchesCycle`,
    `option-repository.ts`: a day-price row belongs to a cycle when its strike is a member of _any_
    visible strike epoch of that `(ticker, expiry, right)` cycle, not just the one the engine
    resolves) between the chain and `buildOperationMarketView`; a correctness review caught that
    this let `buildOperationMarketView` hand the engine a premium recorded under a strike different
    from the one `resolveSeries`/`isEarlierOnExactTie` actually resolves for that session, with
    nothing downstream to flag it — `resolveLegMarketPrice` only marks a price stale by session
    mismatch, never by strike mismatch, so a disagreement session would silently feed the IV index
    and operation pricing a premium under the wrong strike. The two call sites now follow different
    rules, split by what consumes them:
    - **`buildOperationMarketView` (engine-facing) matches strictly.** A day-price row is admitted
      only when its own `expiry` and `strike` equal the series row `latestSeriesByTicker` resolves
      at `at` — the same latest-visible epoch, `isEarlierOnExactTie` included — so the engine never
      receives a premium recorded under a strike it is not actually pricing against. On the live
      writers' tie session this excludes the old-strike price entirely rather than admitting it
      against the wrong resolved strike; the IV index (`iv-index-compute.ts`, which reads through
      `buildOperationMarketView`) then sees an incomplete bracket for that leg and skips the session
      for that series rather than persisting a wrong point.
    - **`optionChainForUnderlying` (display-only) keeps the membership rule**, since nothing
      downstream prices against what the chain shows — it only informs what the user picks next.
      `ChainSeries` carries the always-current registry strike in `strike` plus a `lastPriceStrike`,
      set only when the matched price's own strike differs from it, so the picker
      (`apps/web/src/modules/portfolio/builder/legs-table.tsx`) can label a pre-event trade instead
      of silently implying it happened at today's strike or silently hiding it.
    - A cycle whose strike never changed, or that reverted to an earlier strike (`A` → `B` → `A`),
      resolves correctly under either rule: the live writers' `LEAST` fold (above) means a
      recurring strike keeps its _earliest_ epoch row rather than gaining a duplicate.
  - The IV index (`iv-index-compute.ts`) computes through `buildOperationMarketView`, so it
    inherits the strict match above with no change of its own; documented here since the ticket
    called it out explicitly. (Amendment, #270, ADR-0013's 0.9.0 addendum: the engine's own
    `computeImpliedVolatilityIndex` additionally resolves that strike through `resolveOptionStrike`
    before using it, so an ex-date session with no new epoch yet still reads the derived strike,
    not the latest visible epoch's raw one.)
  - `mergeMarketViews` (`portfolio-view.ts`) already deduplicates `optionSeries` on
    `ticker|expiry|strike|asOf`, so several epochs per ticker across merged views collapse
    correctly with no change.

## Trade-offs

- **A series untraded before the event has no old-strike epoch — a blind window, not a leak.** The
  backfill only ever learns a strike from a price row that actually exists or from the registry's
  own current row; a series with no `option_daily_prices` row before the event has nothing to
  derive an old-strike epoch from — its pre-event strike is unknowable from data we hold, not
  merely un-backfilled. Concretely: a series registered before its first trade, whose strike later
  changes, is **absent from `MarketView`** between its registry sighting and its first old-strike
  trade if the registry's own sighting ever lands on the post-event strike before any trade data
  does — `epochAsOfCondition` filters an epoch dated later than the queried instant out of the
  result entirely, it does not fall back to showing that epoch's strike early. A cycle whose strike
  never changes keeps its registry `as_of` from the first sighting onward via step 2's `LEAST`, so
  this blind window only ever applies to a cycle a corporate action actually touches.
- **An inferred current-strike epoch's visibility can predate the real ex-date** (bounded by a
  recorded factor since the #272 addendum below). Step 3 dates the
  current strike from the session after the _last observed old-strike trade_, not from the
  corporate action's actual ex-date; if the old strike stopped trading days before the real event
  (a common illiquid-series pattern), the new strike becomes visible in `MarketView` earlier than
  it was actually listed. `corporate_action_factors.ex_date` (ADR-0052) exists for the underlying
  and could in principle bound step 3 more tightly when a factor row is already on file — not taken
  here (YAGNI): a series in this exact gap has no price row of its own near the event, so it cannot
  fill or mark an operation; the only thing an earlier-than-real visibility can affect is which
  strike a leg-selection step picks, which #69's follow-up (the engine's own corporate-action
  rebasing) is better placed to address alongside the stock-leg case it already handles. The bound
  is one-sided (never later than reality) and self-corrects the moment the old strike's actual last
  trade is captured by a later ingest.
- **A current strike whose last other-strike trade sits on the very last stored session gets no
  backfilled epoch.** Step 3's `next_session` lookup needs a trading session whose close is later
  than that last old-strike trade; if none is stored yet, the `LATERAL` join drops the cycle and
  the current strike stays invisible until the next ingestion run. This self-heals without a
  migration fix: `upsertOptionSeries` writes its own epoch (`LEAST`-folded, same as every other
  registry write) the next time the nightly registry snapshot runs, at the latest by the next
  ingestion cycle — the same convergence the illiquid-series trade-off above already accepts.
- **Dividend-driven strike adjustments are covered for free**, the same epoch mechanism, no extra
  work: B3 lowers a strike for a cash dividend the same way it does for a split, and any such change
  the registry or COTAHIST ever reports becomes its own epoch.
- **Visibility is decided by the epoch's own `as_of` alone** (amended by the #272 addendum:
  `greatest(as_of, not_before)`). The loaders' `epochAsOfCondition`
  reads `coalesce(option_series_strikes.as_of, option_series.as_of)`; `option_series.as_of` no
  longer gates visibility once an epoch row exists for that strike. A strike is visible from its
  own epoch, full stop — there is no second, independent check against the series row's own
  `as_of` a caller could rely on.
- **Epochs are append-only; a COTAHIST strike correction leaves the wrong epoch in place.** Nothing
  in the writers or the backfill ever deletes or revises an epoch once inserted — `as_of` can only
  move earlier (`LEAST`), never the `strike` a given `as_of` was recorded against. If a source ever
  corrects a previously-ingested strike (as opposed to a corporate action genuinely changing it),
  the wrong epoch survives until manually removed; this ADR does not add a correction path.
- **A strike revert reads as an old epoch, resurfacing at its original `as_of`.** B3 has never been
  observed reverting a strike once adjusted; this is an accepted risk, not a modeled case.
- **An ISIN whose expiry or right changes orphans its epochs.** `option_series_strikes` is keyed by
  `(ticker, expiry, right, strike)`, not by `isin`; if a registry correction changes a series'
  `expiry` or `right` under the same ISIN, its existing epochs stay keyed to the old
  `(expiry, right)` and are never migrated to the new one. The series resolves against no epoch
  (falling back to `option_series`'s own row via `COALESCE`) until new epochs accumulate under the
  corrected key. B3 has not been observed changing a listed series' expiry or right in place; this
  is an accepted risk, not a modeled case.
- **Still open, tracked in #69's follow-up:** an _open operation's_ option leg is not rebased across
  a split or dividend the way its stock legs already are (ADR-0014 Q51). `settlement_pending`/
  `option_strike_unadjusted_across_corporate_action` still applies until the engine itself adjusts a
  held option leg's strike; this ADR only fixes what the market view carries, not how an open
  position reads it. Resolved by #69 part 2, ADR-0013 `0.8.0` addendum: strike from the latest
  visible epoch; derived only for a factor ex-dated on the pricing session itself (capped at
  expiry); otherwise kept and flagged `option_strike_unadjusted_across_corporate_action`
  (repurposed).

## Amends ADR-0017

**"Option series identity"** (adapters/b3-instruments section) gains one clause: the strike's own
history sits beside the ISIN key. `option_series.isin` remains the stable identity `ticker` alone
cannot give (B3 reuses a ticker across listing cycles); `option_series_strikes`, keyed by
`(ticker, expiry, right, strike)`, is the strike's own point-in-time history within one listing
cycle — a second, narrower kind of "more than one row can matter for a lookup" than the reused-ticker
case ADR-0017 already documents, and orthogonal to it: a listing-cycle rollover changes the ticker
and the expiry; a corporate action changes the strike alone, in place.

## Considered options

- **Version `option_series` itself, one row per `(isin, strike)`** instead of a separate table:
  rejected — `isin` is the primary key search, the palette and the series page all rely on for a
  single current row, and versioning it would mean every one of those reads filtering to the latest
  version by hand instead of the natural-key primary key they use today. A separate table keeps
  `option_series` exactly as every non-engine reader already needs it.
- **Store the split factor and rebase at read time**, mirroring the stock-leg approach
  (`corporate_action_factors`, ADR-0014 Q51): rejected for this ticket — the owner has no
  labeled-event source for option strikes the way #50 built one for stock corporate actions
  (ADR-0052), and COTAHIST/the registry already hand over the adjusted strike directly, needing no
  factor or rebasing arithmetic at all. Revisit if a future engine change (the #69 follow-up) needs
  a factor rather than a resolved strike.

## Addendum: a recorded corporate action bounds a backfilled epoch (2026-10-22, #272)

The trade-off "an inferred current-strike epoch's visibility can predate the real ex-date" is now
closed for every underlying that has a `corporate_action_factors` row (ADR-0052). Two backfill
shapes were wrong in practice: step 3 dated the new strike at the session after the last old-strike
trade, and step 2 dated a series that only traded after the event at the registry's first
sighting. Both let the post-event strike show before the event. The step-2 shape also broke the
engine's strike rule: a lone early epoch read on the ex-date itself was derived a second time
(14.98 × 0.5 = 7.49), and on later sessions it was flagged
`option_strike_unadjusted_across_corporate_action` for good.

- **`option_series_strikes.not_before`** (migration 0045), nullable. An epoch is visible from
  `greatest(as_of, not_before)`; every loader that filtered or emitted `as_of` reads that
  expression instead (`epochVisibleFrom`, `option-repository.ts`). `as_of` keeps the observed
  date and the live writers still fold it with `LEAST`; they never touch `not_before`.
- **`bound_option_strike_epochs(underlyings text[])`**, a SQL function created by the migration,
  so the migration and the app run the same rule. For each listing cycle of those underlyings,
  epochs ordered by `as_of`, only non-neutralized factors (`factor <> 1`) ex-dated on or before the
  cycle's expiry count. An epoch first gets the factor that explains it, then is bounded to that
  factor's `as_of` (the ex-date's open) only if its own `as_of` is earlier than that open and the
  next epoch (if any) is later:
  - **transition**: the explaining factor is the earliest one ex-dated after the previous epoch
    whose `round(previous strike × factor, 2)` equals this strike (the match `consumedFactors` in
    `packages/engine/src/internal/option-strike.ts` uses; a change to either must change both).
    Picked before the dating checks, so a correctly dated transition is never handed to a later
    factor with the same ratio. Also skipped when this strike traded before that ex-date: an
    adjusted strike cannot, so the match is a dividend re-strike coinciding to the cent;
  - **first epoch**: the latest factor such that the cycle has no price before its ex-date, has one
    at this strike on or after it, and has no later epoch at `round(strike × factor, 2)` (which
    would make this the pre-event strike). A cycle that never traded is left alone: nothing tells
    its registry strike apart from a pre-event one.

  Every other epoch of those cycles gets `not_before = null`. The function recomputes from `as_of`
  and the current factors on every call and is idempotent.

- **Callers.** The migration runs it once over every underlying with a factor.
  `recordCorporateActionFactor`, shared by the owner's form and the ADR-0105 load, runs it for the
  ticker in the same transaction as the factor write, unless no `as_of` of the ticker is older than
  that ex-date's open: such a factor can set or clear no bound, and the function takes minutes on an
  underlying with thousands of series (BBAS3, 2026-12-24). When it changes any bound, it bumps that
  factor's `recorded_at` too (an identical resubmission included), so a chunked run in progress sees
  `dataVersion` change. Neutralizing a factor ("1 para 1") clears the bounds it set, so the observed
  dates come back.
- **Residuals.** The migration's own run moves no `recorded_at`, so a chunked run already in
  progress at deploy time is not invalidated by it. Two epochs of one cycle sharing an exact `as_of`
  before the ex-date are ordered by strike, so a split there may stay unbounded (only seen on the
  ex-date itself so far, #274). A cycle that first trades after the factor is recorded is bounded
  only the next time a factor that reaches one of the ticker's epochs is written. A live
  disagreement between the registry and COTAHIST on the ex-date itself is unchanged (both epochs
  land on that session's close, after the open the bound would set).
- IV index points stored before this bound (or before a later factor or bound change) are
  marked stale and recomputed in place: ADR-0054, #275 addendum.
