---
status: accepted
date: 2026-12-09
---

# Rebalance targets, nightly proposals and applying them (#407, amends 0027, 0079, 0085)

## Context

ADR-0086 gave the engine `proposeRebalance` and listed what the edge must do with it: store
targets and policies, supply each ticker's round lot, decide when a policy is due, pass
non-negative cash, sum common-share sells for the monthly exemption, show a fractional trade
under its `F` ticker and say that cash from proventos is missing until #410 (which merged first:
ADR-0091 credits proventos to the ledger's cash, so no note is needed). ADR-0085 gave the
portfolios a proposal can belong to, paper fills and "Simular". This ADR is the edge half of
#407: where targets and proposals live, when the nightly run writes one, where the user sees it,
and how "Aplicar", "Executei" and "Ignorar" resolve it.

## Decision

### Storage

Two user-scoped tables in `portfolio` (migration 0067), each with `user_id` and the composite
foreign key `(portfolio_id, user_id) → portfolios(id, user_id) on delete cascade`, so deleting a
paper portfolio or the account removes them:

- `rebalance_targets`: at most one per portfolio (unique index). The assets as
  `[{ ticker, weight }]` (jsonb), `cash_weight`, and the policy: `calendar` (`monthly` |
  `quarterly` | `semiannual` | `annual`, nullable), `band` (absolute weight, nullable), at least
  one of the two (check), `minimum_trade_centavos`, `mode` (`sell_and_buy` | `buy_only`),
  `lots` (`round_lot_and_fractional`, the default, | `round_lot_only`) and
  `last_calendar_check_session` (nullable date, see "When a proposal is due"). Weights and the band are
  `numeric(7, 6)` or six-place decimal strings. `@fetha/contracts`' `rebalanceTargetSchema` is
  the one validator: at most 50 assets, tickers through `tickerSchema`, each ticker once, every
  weight in `[0, 1]` with at most six places, and the weights plus the cash weight summing to
  exactly 1 (integer millionths, no tolerance).
- `rebalance_proposals`: one per portfolio per due session (unique index on
  `(portfolio_id, session)`, so a nightly re-run inserts nothing). The engine's
  `RebalanceProposal` as computed (jsonb, read back through `storedRebalanceProposalSchema`, a
  `z.object` envelope per ADR-0013's "persisted engine artifacts"), its `engine_version`, the
  `trigger` (`calendar` | `band`) and a `status`: `open`, `applied` (paper), `executed` (real),
  `ignored`, or `superseded`. `resolved_at` is set exactly when the status leaves `open`
  (check).

`rebalanceModes`, `lotRules` and `tradeMarkets` are mirrored in contracts by value and pinned by
`rebalance-enum-drift.test.ts` (ADR-0013 #91 addendum).

### When a proposal is due

A nightly step, `evaluateRebalances`, runs after the plan signals, on the same as-of session
(the newest ingested session's close) and the same deadline. For each portfolio that has a target
and is not archived:

- **Calendar.** Checked once per period: due when the target's `last_calendar_check_session`
  falls in an earlier month, quarter (Jan, Apr, Jul, Oct), half-year (Jan, Jul) or year than the
  as-of session. Normally that is the period's first session; when that night was missed (the
  deadline skipped the portfolio, the job failed, candles came late), the next evaluation in the
  period catches up, once. The column is written with the as-of session whenever the calendar
  check ran to a result, a proposal or an empty one, in the same transaction as the proposal it
  stores or the proposals it supersedes (a crash between the two cannot leave a stored proposal
  in a period still read as unchecked), never backwards (a re-run of an older session leaves it
  alone), and not on an error, so a failed check is retried the next night. A
  target never checked (`null`) is due on its first evaluation, so a target created mid-period
  (an annual Magic Formula target in June) proposes the next night instead of waiting for
  January. Saving a target with a different calendar resets the column to `null` (the new
  calendar proposes the next night); saving any other change keeps it, so editing a weight does
  not add a second calendar proposal in the period, unless the save superseded the period's
  open calendar proposal ("Stale proposals"): then it also resets the column to `null`, so the
  next night re-proposes against the edited target instead of leaving the period without one. The engine is called with band `"0"`, so any
  published drift rebalances (ADR-0086 step 1).
- **Band.** Checked every night with the target's band.
- Both set: the calendar wins while its period is unchecked (trigger `calendar`); every other
  night is a band check.

A proposal is stored only when it has trades. `outsideBand: true` with no trades (stranded
proceeds, an unaffordable lot, `buy_only` below the cash target, ADR-0086) is neither a signal
nor a failure: it is counted as `empty`. Storing a new proposal marks the portfolio's older open
proposals `superseded`: only the newest one is actionable, and a band policy that stays outside
its band does not pile up one row per night unseen. The counts (portfolios evaluated, proposals
written, empty, skipped by the deadline, errors) go to the nightly report as `rebalances`.

### Stale proposals

A proposal is computed against one target and one ledger; either can change before the user acts.

- **Saving or removing a target** marks the portfolio's open proposals `superseded` in the same
  transaction: they were computed against a target that no longer exists.
- **A nightly check that finds nothing to trade** (empty, in band) supersedes the open proposals
  it shows to be stale, up to the as-of session: a calendar check (band `"0"`) all of them, a
  band check only the `band` ones. A calendar proposal stays open through its period's in-band
  nights, since it rebalances drift a band check does not look at.
- **An older session never reopens.** `record` inserts nothing when the portfolio already has a
  proposal for a later session, whatever its status, so re-running an older session cannot leave
  an older open proposal beside a newer one.
- **"Aplicar" re-reads the ledger** inside its transaction (free shares as in "Engine inputs",
  cash floored at 0 as the proposal read it) and refuses with `stale` when any ticker's sells
  exceed its free shares, or when the buys plus their costs exceed that cash plus the sells'
  proceeds net of costs. The cash part reads the proposal's own stored trade `value` and `costs`,
  not the prices Aplicar fills at, so a price that moved since the proposal (a typed price, a
  newer close) never makes it stale: only a changed ledger does. The fills themselves are written
  at Aplicar's prices, so paper cash can end slightly off the proposal's `cash.after`, even
  slightly negative after an up-tick on a proposal that spent nearly all of it; the next nightly
  check rebalances from there. The message tells the user to ignore it and use "Calcular agora". The
  ledger read uses the pooled connection, not the transaction's: the guard catches a ledger the
  user changed since the proposal, not a fill written concurrently with the click. "Executei"
  has no such guard: it records what the user actually got, validated like any manual fill.

### Engine inputs come from the ledger and the reference data only

- `held`: the portfolio's stock positions (positive quantities, after the corporate-action
  rebase `loadPortfolio` already applies), minus the stock quantity locked in an open operation
  that has an option leg (a covered call's or a collar's shares). Options and those operations
  are the satellite: never passed in, shown beside the target at their marked value. A short
  stock position is passed as 0 held. The locked quantity is compared with the position on
  today's basis (#529): the operation's stock leg divided by the factors since it opened, read as
  whole when within their rounding (#505) and otherwise rounded up. When that basis cannot be established (a refused rebase of the operation or of the
  position, an unknown series, a refused factor), every share of the ticker is locked. A stored
  `closed` operation is planned again, since a factor recorded after the close can leave a position:
  it locks by the same rule, unless its options' expiry session has passed or the option fills alone
  are flat on each basis. A settled (`expired`) one locks nothing.
- `price`: the price `markToMarket` marks the position with at the session's close (the same
  number the Carteira shows), rounded half-up to the centavo, since the engine wants prices
  quoted to the centavo and COTAHIST's quotation factor can leave more places. A target ticker
  the portfolio does not hold is priced the same way. A ticker with no price at all makes the
  proposal fail (counted as an error), never guessed.
- `roundLot`: **B3's reference data does not carry the trading lot.** The instruments registry's
  `AllcnRndLot` is the allocation lot (1 for PETR4), not the round lot of 100 shares PETR4 trades
  in. The least-guessy source Fetha has is the registry's own classification, already stored in
  `listed_shares` (categories SHARES and UNIT, an ON/PN/UNT specification whose suffix agrees,
  ADR-0087): a ticker there is a company share or unit, which B3 trades in round lots of 100 with
  a fractional market for 1 to 99. Any other ticker (ETFs, FIIs, BDRs) is given a lot of 1,
  which B3 uses for FIIs and ETFs; the BDR lot is the one to verify against B3's trading
  rules when the registry gains a lot column. A wrong lot of 1 only labels a fractional trade as
  round-lot; it never invents a ticker. `roundLotOf` holds the rule in one place.
- `cash`: the ledger's derived cash (`loadPortfolio`: declared capital for the real portfolio,
  starting cash for a paper one, plus every fill's flow and, since ADR-0091, proventos and cash entries), floored at 0, plus the preview's
  optional contribution ("aporte").
- `costModel`: `B3_DEFAULT_COST_MODEL`, the one paper fills and backtests charge.

### Tax warning: common shares by the same classification

The R$ 20.000,00 monthly exemption on gains covers sales of shares (ON, PN, units) in the spot
market, not ETFs, FIIs or BDRs (and never day trades, which Fetha does not separate). "Common
share" is therefore the same `listed_shares` membership as the lot rule. For a proposal on the
real portfolio, the detail sums the current month's real sell fills of listed-share tickers (São
Paulo time, the day the detail is read) plus the proposal's own sells of listed-share tickers,
and warns above R$ 20.000,00, suggesting "só com aportes". The session the user will execute in
is not known until "Executei", so a proposal read late in one month and executed in the next is
counted against the wrong month; this is a known limitation, and the detail says the count is
the current month's and that an execution in another month counts toward that month. No tax is
computed; a paper portfolio pays no tax and gets no warning.

### /sinais and the actions (amends 0079 addendum #381)

`/sinais` lists open proposals beside the plan signals, one line each in the plan-signal style:
"Rebalancear Carteira X: vender 100 ITUB4, comprar 37 WEGE3", a fractional trade under its `F`
ticker (`PETR4F`). The detail shows the trades with value and costs, the weights before and
after, the cash and, on the real portfolio, the tax warning. Every action
re-resolves the proposal through the session user (`RebalanceProposalsRepository.findOpen`),
refuses one already resolved (`not_found`), and resolves it with a conditional update on
`status = 'open'`, so a double submit resolves it once.

- **Aplicar** (paper only): writes the trades as paper fills in that portfolio, as standalone
  fills (a rebalance spans several underlyings, so it is not an operation), each under its base
  ticker (a fractional trade is the same share). Pricing follows ADR-0085, **not** the issue's
  recommended "next session's open": while the latest close is current, each trade fills at its
  reference close (a stock, so no slippage) with the cost model's costs at that price, booked on
  the latest closed session; once today's session has opened, the dialog asks for one price per
  ticker, the last close shown as a hint (`prices_required`), and books on today. This is the
  rule every paper fill already follows, so a rebalanced paper portfolio and a hand-entered one
  cannot disagree; a "pending until the next open" state would be a second pricing rule for one
  kind of paper fill. The portfolio is resolved through `resolveWritable`: an archived portfolio
  is refused.
- **Executei** (real only): the plan "Executei" pattern. The dialog is prefilled with the trades
  (base ticker, side, quantity, the proposal's price); the user enters the quantities, prices and
  costs actually obtained and the session; a quantity of 0 leaves a trade out. The fills are real
  manual fills, validated like any manual fill: a recorded trade with a blank cost is refused
  (ADR-0021, #552).
  _Amended by ADR-0021 "recording by hand after the import" (#561): a trade the B3 import already
  brought is asked about before anything is written._
- **Ignorar**: resolves the proposal as `ignored`; nothing is written to the ledger.
- **Not a journaled decision (v1).** Unlike a recorded decision (CLAUDE.md principle 4, the
  decision journal), resolving a rebalance proposal writes no `decisions` row. The proposal is the
  engine's mechanical consequence of a target the user already chose, not a thesis: there is no
  claim to score against an outcome. What the user did is recorded where it belongs: the fills
  "Aplicar" or "Executei" write are the ledger's own record, and the proposal's status and
  `resolved_at` keep which one was acted on and when.

### The Carteira's target editor and history

The Carteira shows a "Carteira-alvo" panel for the selected portfolio: the target's rows (ticker
and weight in percent), the cash weight, their sum (which must read 100%), the policy, and
"Calcular agora", a preview at the latest closed session with an optional contribution added to
cash, computed and shown, never stored, rate-limited per account. Below it, the portfolio's
proposal history (session, trigger, status, trades). An archived portfolio shows the panel
read-only. Saving replaces the portfolio's target; removing it stops the nightly checks and
leaves past proposals in the history.

Addendum 2026-12-29 (#518): the panel, its proposals and their history are the Carteira's second
tab, `?aba=alvo`.

### "Criar carteira-alvo" from the Magic Formula (#409)

The Fundamentos tab offers "Criar carteira-alvo" over the top N tickers of the ranking shown
(default 20): equal weights of `floor(1.000000 / N)` at six places, the remainder to cash so the
sum is exactly 1, an annual calendar, no band, no minimum trade, `sell_and_buy`, round lots plus
fractional (Greenblatt's own yearly procedure). The target goes on a portfolio the user picks or
on a new paper portfolio created in the same transaction (the 10-active cap and
`parseStartingCash` apply, as for "Simular").

### LGPD (amends 0027)

The data export includes `rebalance_targets` and `rebalance_proposals`. Account deletion removes
them through the `user` cascade, and deleting a paper portfolio through the portfolio cascade.
Reading targets or proposals reads holdings, so it is logged as `portfolio_read`, as the Carteira
is; so is "Calcular agora", which computes from the holdings.

## Considered options

- **Next session's open for "Aplicar".** Better backtest hygiene in principle, but ADR-0085
  already removed look-ahead from paper fills (the latest close only while no newer session has
  opened), and a pending state would be a rule no other paper fill has.
- **A hardcoded lot of 100 for everything.** Splits an ETF or FII trade into an `F` ticker that
  does not exist. A new ingested lot column would be exact but is a market-data change of its
  own; the classification already stored is enough to separate shares from the rest.
- **Keep every nightly band proposal open.** One row per night while a band stays breached, none
  of them the newest the user should act on.
- **Group "Aplicar" into an operation.** An operation has one underlying; a rebalance spans many.

## Consequences

- A target's tickers are validated against the reference data when saved (a ticker without a
  candle is refused), the same check a manual fill gets.
- A rebalance never trades options; a covered call's shares stay out of `held` until the
  operation closes, so the target sees only the free shares.
- Backdated policy simulation (#406) remains open.
