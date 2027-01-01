---
status: accepted
date: 2026-12-03
---

# Backdated paper fills and a per-session equity curve (amends 0013, 0021, 0022, 0085)

## Context

#405 (ADR-0085) lets a paper portfolio trade forward only: a paper fill books on today once
today's session has opened, otherwise on the latest closed session. The owner also wants to ask
"what if I had bought 200 PETR4 on 10/03/2025 and sold on 01/09/2025", and to see how that would
have evolved session by session (#406, epic #404).

The backtester (ADR-0004, ADR-0014) is not the tool for this. It runs a strategy's rules, and this
question has no rule. A backdated paper fill is the same fact as a forward one, only dated in the
past. The paper ledger plus a mark per session answers it with the code that already marks the
Carteira.

## Decision

### Backdated fills

A backdated simulation writes one operation of paper fills into a paper portfolio, new or
existing. It never writes to the real portfolio. Its input:

- the legs: a stock, ETF, FII or BDR ticker, or option series, with side and quantity, or the
  builder's structure ("Simular a partir de");
- an **entry session** `s`;
- an optional **exit session** `e`.

`s` must be a trading session on or after the first ingested session (the calendar's first row,
2024-01-02 today, ADR-0017; #441 may move it back to 2023). It must also be strictly before the
session a forward paper fill would book on (ADR-0085 "Paper fills"). Anything else is refused:
`before_history`, `not_a_session`, or `not_in_past`.

`e`, when given, must satisfy `s < e`. It must be a closed session no later than the forward
booking session's predecessor, and no later than the option legs' expiry (they share one: mixed
expiries are refused). The exit writes the opposite side of every leg at `e`. Without `e` the
operation stays open and continues forward like any paper operation. An option leg that reaches its expiry still open settles through the
ordinary pending-settlement flow (ADR-0021 item 6, ADR-0085 "Settlement").

**The user never types a price.** Each leg's price is the reference at that session, never a
later one:

- **Stock leg:** the candle close **of that exact session**. No candle on `s` (or on `e`) means
  `unpriced`, and the simulation is refused.
- **Option leg:** the option's daily close at that session. The series must be the epoch the
  engine resolves at that session's close, and the leg must have traded (`trades > 0`).
- **Option leg that did not trade that session:** the engine's fair value at that session's close
  (`priceOperation`, `LegValuation.fairValue`). The fill is flagged `fairValue` and shown with a
  note ("sem negócio no dia; preço pelo valor justo"). This is the backtester's own `fair_value`
  fill source. A leg with no fair value either (no candle for the underlying, no rate) is refused
  as `unpriced`.
- Price and costs then go through `engine.fillAt` exactly as a forward paper fill does: an
  option's reference is slipped by `optionSlippageRate` against the side, and costs come from
  `B3_DEFAULT_COST_MODEL` (ADR-0040 addendum).

Backdated fills carry `source = 'paper_backdated'` (new `fill_source` value), so every screen
shows them as retroactive. They obey every ADR-0085 rule a paper fill obeys: archived portfolios
are read-only, the cap of 10 active paper portfolios applies, the quantity bound applies, and
tickers unknown on that session are refused. Corporate-action factors rebase them like any fill
(ADR-0021 #271 addendum).

### Hindsight: backdated operations are studies

An operation holding any `paper_backdated` fill can never be the origin of a journal decision,
or of a held-operation analysis request. Both refuse it as `backdated_study`. Its outcome is
known when it is recorded, so scoring it would be hindsight. This amends ADR-0022 (decision
origins) and ADR-0085 "Paper decisions are scored apart": paper decisions are still scored,
backdated studies never are, and no track record counts them.

### The equity curve

Every paper portfolio gets a per-session curve, forward or backdated. Its sessions run from the
first fill's session to the latest closed session. When every operation and holding is closed,
the curve stops at the session of the last closing fill, or of a later fraction credit
(ADR-0091, #567) or distribution credit (the first session on or after its payment date, once that
session has closed, #570). Each session `t` carries:

- equity;
- cash;
- P&L, which is equity minus starting cash;
- drawdown from the running peak of equity.

It is computed on read and never stored.

**Point in time.** The mark at `t` reads only what was visible at `t`'s close:

- Ledger: only fills with `session ≤ t`.
- Market data: candles, option series epochs, option prices and macro points whose `asOf` is at or
  before `t`'s close. The engine already enforces this (`latestVisible`).
- Corporate actions: only factors with `isAtOrBefore(factor.asOf, close(t))`. That covers the
  engine's rebase (`visibleFactorsFor`) and the edge's own forward rebase of bare holdings
  (`rollHoldings`). Until now the edge read every factor with no `asOf` filter
  (ADR-0021 #271 addendum, last paragraph), which is right for "now" and a look-ahead leak for a
  past `t`. The curve passes `t` as the rebase target and filters the factors by `asOf` first. A
  factor's `asOf` is its ex-date session's open (corporate-action-actions.ts), so this matches
  what the market knew.

**Engine surface: unchanged.** The curve loads one `MarketView` for the whole window
(`loadMarketView` with a `DataWindow` over the portfolio's underlyings, `IBOV11` and the macro
series, from the first session to the last). It then calls `markToMarket` once per session, with
`at` = that session's close. There is no new engine method and no `ENGINE_VERSION` bump.

**Performance budget.** 500 sessions with a 4-leg option operation must build the curve in under
**8 s**, measured by an integration test against the local Postgres. If a later change breaks the
budget, the next step is a `markToMarketSeries` engine method (ADR-0013 addendum, version bump),
not caching. The curve is served by its own rate-limited, access-logged route handler with
`maxDuration = 60`, so the Carteira page never waits on it.

**Benchmarks.** Both start at the curve's first-session equity and cover the same sessions:

- CDI: compounded per session at that session's visible SGS annual rate,
  `(1 + r)^(1/252)`, the business-day convention CDI is quoted in.
- IBOV: `IBOV11` close at `t` over its close on the first session (ADR-0062).

Both are computed by a pure, decimal helper at the edge, beside the drawdown helper the backtest
report already uses. They are drawn in the backtest report's chart language (visx, DESIGN.md
chart rules): equity in `--chart-stroke`, benchmarks in `--series-2` and `--series-3`, no dual
axis.

**Splits without a factor.** Factors are owner-entered (ADR-0052). For each underlying held on
`t`, a close-to-close move beyond ±25% with no factor whose ex-date is `t` is flagged. The curve
shows a warning naming the ticker and session ("possível desdobramento sem fator cadastrado"). The
threshold catches 3:2 and larger splits and groupings; a rare real crash is a false positive that
costs one line of text.

**Proventos.** #410 (ADR-0091) stores cash entries for the real portfolio only; a paper
portfolio's Carteira cash adds credits derived from reference data instead. The curve applies
the same credits per session: the dated distributions of the ledger's stocks are loaded once for
the window (the loader `loadPortfolio` uses), and the cash at `t` adds what
`creditPaperDistributions` derives with `t` as today, and the fraction credits read
at `t`'s close (ADR-0091, #567). The proventos credit counts only distributions whose payment date is on or before `t`, from the position at the end of the last "com" session (fills
of a session on or before `t`; a fill after the "com" session gets nothing), split-adjusted with
only the factors visible at `t`'s close. The curve's last point therefore carries the Carteira's
cash, and the "sem proventos" note is gone (ADR-0091 Display).

### History depth

Simulations stop at the first ingested session. On 2026-12-03 the owner chose to backfill only
2023 now (#441), measuring its size before the production import. Neon Free caps a project at
1 GB, and production was at 349 MB. No code here assumes 2024; the floor is read from the
calendar.

## Consequences

- `fill_source` gains `paper_backdated` (migration).
- Decision and analysis origins check for backdated fills; a forward paper operation is
  unaffected.
- The curve is the first per-session reader of the paper ledger. It reuses `markToMarket`, the
  window loader and the `fillAt` pricing, so a backdated fill, a forward paper fill and a
  backtest fill of the same leg agree.
- Moving fills between portfolios and backfilling older years stay out of scope.

## Implementation notes (#406)

- **The fair-value flag is not stored.** A leg priced at fair value is reported in the simulation's
  result, where the dialog shows the note; the fill itself keeps only `source = 'paper_backdated'`
  and its price. No column records how the price was found.
- **Exit quantity.** The exit sells what the entry became: each leg's quantity divided by the
  factors ex-dated in `(s, e]` and visible at `e`'s close, option legs included, as the engine
  rebases them. A result that is not a whole count is refused as `fractional_exit`. _Amended by
  #564 (ADR-0021): the exit sells the whole count each event delivers; `fractional_exit` is left
  for a leg under one unit or an event that cannot be applied._ Option legs
  with different expiries are refused as `mixed_expiries` before any pricing.
- **Fractions on the curve.** Each session's cash includes the fraction credits derived at its
  close (ADR-0091, #567), from the session whose close prices them. When every holding is closed,
  the curve still reaches a credit dated after the last fill, or the latest closed session while no
  close exists.
- **Distributions on the curve (#570).** When every holding is closed, the curve also reaches the
  first session on or after the latest payment date credited as of the latest closed session. A
  later payment, or one the position was not entitled to, does not extend it. Until that session
  closes, the Carteira, which credits on the calendar payment date (ADR-0091), is ahead of the curve
  by that credit.
- **Exit refusals.** `exit_not_after_entry` (`e ≤ s`) and `exit_after_expiry` (`e` after the option
  legs' single expiry; mixed expiries are refused first as `mixed_expiries`); `not_a_session` and
  `not_in_past` apply to `e` as to `s`.
- **The curve loads only the held option series.** `loadMarketView` takes an optional
  `optionSeries` list of `(ticker, expiry)` pairs. The curve passes the series the portfolio holds,
  so a liquid chain over 500 sessions stays under the option price row cap. They are keyed by
  cycle: the engine resolves prices by ticker alone, so a reused ticker's other cycles (ADR-0017)
  are kept out of the series, the in-window prices and the lookback. The engine prices a leg from its own series,
  so the marks are the same. Each held series also carries its last price row from before the
  window, so a leg filled at fair value because it did not trade is marked from that last trade,
  which is also what its fair value is solved from (the engine solves the implied volatility from
  the last trade at the session's own spot and time to expiry, so the two agree). A position with
  no visible price at all has no fair value either: that session is refused as `unpriced` rather
  than totalled at zero.
- **A stale option mark across a factor is refused.** The engine rebases an operation's legs
  across a factor but not a bare position's stale price, while the position's quantity already is
  rebased. A session where a held option position's price is from a session before a visible
  factor ex-dated in `(stale session, t]` is refused as `unpriced`, never marked at a value off by
  the factor.
- **Window.** It starts one session before the first fill, so the first session has a previous
  close (split warning) and a visible CDI point. A session whose CDI point dated the previous
  session is not visible at its close makes the CDI benchmark `null`, rather than flat or
  compounded at an older, stale rate. A missing `IBOV11` close carries the last one forward.
- **Pending settlement.** From an option leg's expiry session until its settlement is confirmed,
  the leg is out of the mark (the ordinary flow, ADR-0021 item 6). The curve lists those sessions
  (`pendingSettlement`) and the panel says "liquidação pendente: confirme na Carteira" rather than
  dropping the leg silently.
- **Measured budget.** 500 sessions with a 4-leg option operation build in about 1.5 s against
  the local Postgres (budget 8 s; `paper-equity-curve.performance.integration.test.ts`).
- **Route.** `GET /api/portfolios/[id]/equity-curve`, 10 reads a minute per account, cross-site
  requests refused, logged as a portfolio read. A portfolio over more than 20 distinct
  underlyings is refused as `too_large` (422) before any market data loads, as is a window the
  loader's own caps refuse. An archived paper portfolio's curve stays readable.
- **Backdated studies stay studies.** Grouping refuses to add `paper_backdated` fills to an
  operation that holds none (`mixed_backdated`), so a study's fills never land in an operation that
  may carry decisions. Forward fills may join a backdated operation, so an open study can be closed
  going forward; it stays a study, since any `paper_backdated` fill makes it one.

## Addendum: the CDI benchmark accrues on bank days (2026-12-29, #517)

This replaces "compounded per session" above. CDI is paid per bank day, and 12-24 and 12-31 are bank days without a
B3 session. Into each session accrues every CDI point dated from the session before up to it and visible at its
close, each as `(1 + r)^(1/252)`. The point of the session before is required, and so is that of a 12-24 or 12-31
weekday in between; otherwise there is no CDI line. The points are read apart from the market view, which keeps one
per `(series, asOf)`.
