---
status: accepted
date: 2026-09-02
---

# Backtest hygiene is enforced by the engine

A backtest run is deterministic and immutable: the same strategy version, universe, period,
capital, cost model and sizing rule over the same data always produce the same operations,
equity curve and metrics, and that is a test. The engine makes look-ahead impossible by
construction: a signal computed at the close of session D can only be filled in session D+1, and
the strategy evaluator receives a data view truncated at D. Fills: stocks at the next session's
open; options at the next session's average traded price (COTAHIST `PREMED`) plus configurable
slippage; a series with no trades that day produces no fill and the missed entry is recorded.
Costs are always charged: B3 fees, brokerage per order (defaults: zero for stocks, a flat
per-order fee for options, `optionPerOrder`, never scaled by contract count) and a simplified income tax (15% on monthly net gains; the R$ 20.000 monthly sales
exemption applies to stocks only, never to options; no loss carry-forward yet). Risk-profile
limits are enforced by default and a run may be configured to only warn. Every dataset used by
backtests documents its survivorship-bias properties (COTAHIST includes delisted instruments and
is not adjusted for corporate actions; adjustments are applied and versioned by the ingestion
layer). Corporate-action factors are recorded by the owner, not ingestion #12 (ADR-0017): the
`corporate_action_factors` table exists and the engine reads it (ADR-0013), and #50 (ADR-0052)
gives the owner an entry form on `/configuracoes` instead of an automatic source.
(Amended by ADR-0105, #496: the factors since January 2024 also come from a reviewed table loaded once,
from B3's listed-company service, issuer notices and, for a few rows, COTAHIST's own marks. An event
it misses still reads as a price jump.)

(Amended by ADR-0089, 2026-12-03, #414, for forex: a forex backtest, `runForexBacktest`, is the
same hygiene with its own costs. The spread is required: a run whose `instrument.spreadPips` is
absent is `invalid_input`, since an "ideal" run is what this ADR forbids. Slippage defaults to
0.5 pip per market fill, a project default with no published source. Commission and tax are not
modeled, and every run carries the note `forex_costs_simplified` to say so. When one bar reaches
both the stop and the target, the stop is assumed first.)

## Considered options

- Fill options at the COTAHIST close: unreliable in illiquid series, systematically optimistic.
- Same-day fills at the close that generated the signal: the classic look-ahead leak; rejected.
- Leaving costs and limits optional: an "ideal" backtest is a marketing number, not a decision
  input.
