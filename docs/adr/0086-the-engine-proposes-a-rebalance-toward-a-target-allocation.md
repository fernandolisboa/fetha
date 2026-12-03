---
status: accepted
date: 2026-12-03
---

# The engine proposes a rebalance toward a target allocation (#407, amends 0013)

## Context

Issue #407 (epic #404) asks for target weights and periodic rebalancing on the real portfolio
and on paper portfolios. Fetha never sends an order (ADR-0003): it proposes trades, and the user
executes them at the broker or applies them to a paper portfolio. Deciding which trades bring a
portfolio back to target, with lots, costs and integer quantities, is a computation whose
numbers the user acts on, so it belongs to the engine (CLAUDE.md principle 1; issue decision 4).
ADR-0021 keeps ledger arithmetic (positions and cash from fills) at the edge; that does not move.

This ADR covers the engine part only. The targets table, the nightly check, the `/sinais` entry,
"Aplicar" and "Executei" are the edge PR's.

## Decision

`Engine` gains `proposeRebalance(input: ProposeRebalanceInput): Promise<Result<RebalanceProposal>>`
(ADR-0013 addendum). Pure, deterministic, independent of the order of its inputs; money in
integer `Centavos`, prices and weights as `DecimalString`, quantities as integers.

### Input

- `assets`: one row per ticker the target names or the portfolio holds, for stocks, units,
  ETFs, FIIs and BDRs: `held` (integer, 0 for a target not yet held), `price` (positive, quoted
  to the centavo), `roundLot` (the instrument's standard lot, 100 for shares, 1 for most FIIs),
  `targetWeight`. A holding the target does not name has weight 0, so a triggered rebalance
  sells it.
- `cash`: non-negative centavos, already including any new contribution ("só com aportes"):
  the edge adds it. Negative cash is refused: the edge decides what to pass when the ledger's
  derived cash is negative.
- `cashWeight`: the target cash weight. Every weight and the band lie in `[0, 1]` with at most
  six decimal places (the scale the artifact reports weights at), and the asset weights plus the
  cash weight sum to exactly 1 (decimal equality, no tolerance). The scale limit is what makes
  "exactly 1" meaningful: at decimal.js's 20 significant digits, a weight such as `1e-23` beside a
  weight of 1 would otherwise be lost in the sum.
- `policy`: `band` (absolute weight, `"0.05"` = 5 percentage points, issue decision 5),
  `minimumTrade` (centavos, per trade), `mode` (`sell_and_buy` | `buy_only`), `lots`
  (`round_lot_and_fractional`, the default the edge offers, or `round_lot_only`, issue
  decision 2).
- `costModel`: the same `CostModel` backtests use; each trade costs `fillCosts(..., "stock")`,
  i.e. `round_half_up(value × b3FeeRate) + brokerage.stockPerOrder` (ADR-0040). ETFs, FIIs and
  BDRs are charged the same share rate; the per-class difference is not modeled.

Options and option operations are a satellite: never traded and not passed in. The weights are
weights of the targeted sleeve (assets plus cash), which is what "summing to 100%" means; the
edge shows the satellite's marked value beside it. A share locked in an operation (a covered
call's stock leg) is the edge's to leave out of `assets`.

The engine takes prices, not a `MarketView`: the edge already marks the portfolio at a session
close, and handing the engine that one price per ticker keeps one source for the number the
proposal and the portfolio screen both show.

### Algorithm

Let `T` be the sleeve's value before trading (`Σ held × price + cash`), and for each asset its
value `v`, target value `t = targetWeight × T`, gap `g = t − v`, and drift
`v / T − targetWeight` rounded half-up to six places, exactly as the artifact publishes it (cash
likewise).

1. **Trigger.** If no asset's drift and not the cash drift exceeds the band in absolute value
   (a published drift equal to the band is inside), the proposal has no trades. Otherwise every
   asset is
   rebalanced toward its target, not only the ones outside the band. The calendar is the edge's:
   a calendar-only policy calls with band `"0"` on its due session; a band policy calls nightly
   with its band; `outsideBand` (overall and per line) reports what triggered.
2. **Sells** (`sell_and_buy` only; `buy_only` never sells). Each asset with `g < 0` sells
   `floor(−g / price)` units, never crossing its target and never more than held. The quantity is
   split into `floor(q / roundLot) × roundLot` in the round-lot market and the remainder in the
   fractional market (dropped under `round_lot_only`; a lot of 1 has no remainder). A trade is
   dropped if its value is below `minimumTrade` or if its costs reach its value (a sale that only
   loses cash). Sells are listed by ticker.
3. **Budget.** Cash after sales, net of their costs, minus a reserve of
   `ceil(cashWeight × T)` centavos, floored at zero. The cash target is a target too: buys never
   spend it.
4. **Buys, greedy by largest underweight.** Assets with `g > 0`, ordered by `g` descending, ties
   by ticker (UTF-16 code unit order, independent of locale). Each wants `floor(g / price)`
   units. First the largest whole number of round lots within that quantity whose value plus
   costs fits the budget left; then, if the fractional
   market is allowed and the lot is above 1, the largest fractional quantity, at most
   `roundLot − 1` and at most the units still wanted, that fits what is left. "Fits" is a
   bisection: one trade's value plus costs never falls as its quantity grows. A trade below
   `minimumTrade` is dropped. One pass: an asset never buys past its own target, so cash left
   after the last asset cannot buy more of an earlier one.
5. **Report.** `trades` (sells then buys, in the order cash was used), each with market,
   quantity, price, value and costs; per asset the held quantity, target weight, weight and drift
   before and after (all at six places); the cash before and after with its weights;
   `valueBefore`, `valueAfter = valueBefore − costs`; and total `costs`. No tax is computed and
   no sale total is reported: the edge, which knows which tickers are common shares, sums their
   sell trades and warns when the month's share sales cross the exemption (issue decision 1).
   They are trades Fetha proposes, never orders it sends (ADR-0003).

An optimizer could fit lots and budget more tightly; a greedy pass is chosen because every trade
it proposes can be explained in one sentence ("WEGE3 is the most underweight, so it is bought
first, 200 in round lots and 82 fractional, which is what it needs").

### Invariants (property tests)

`packages/engine/src/invariants/propose-rebalance.property.test.ts`:

- no ticker sells more than it holds, and held after = held before − sold + bought;
- buys spend at most the budget of step 3, cash after is never negative, and
  `valueAfter = valueBefore − costs`;
- every quantity is a positive integer, a round-lot trade is a multiple of its lot, a fractional
  trade is below one lot and exists only under `round_lot_and_fractional`, and every trade is
  worth at least `minimumTrade`;
- a portfolio whose every published drift is within the band proposes nothing;
- with a cost-free model no asset's absolute drift grows; with costs it grows by at most
  `costs / valueAfter` (paying costs shrinks the total every weight is measured against);
- buys never take cash below its target: cash after is at least the lesser of the cash after
  sales and the reserve;
- the cash line has no clean upper bound in general (see "Stranded proceeds" below). With no
  costs, no minimum trade, the fractional market and `sell_and_buy`, cash after is at most the
  reserve plus one unit's price of each asset that started underweight: each such asset is either
  bought up to `floor(gap / price)` or runs out of budget with less than one unit's price left;
- `buy_only` never sells;
- the same input gives the same proposal, and so does any permutation of `assets`.

### Worked example

The reference fixture in `packages/engine/src/internal/propose-rebalance.test.ts`. Cost model
`b3FeeRate = 0.0003`, brokerage R$ 2,50 per trade (`stockPerOrder`); band 5 pp, minimum trade
R$ 100,00, `sell_and_buy`, round lots of 100 plus fractional.

| asset | held | price | value        | target | target value | gap           | drift before |
| ----- | ---- | ----- | ------------ | ------ | ------------ | ------------- | ------------ |
| ITUB4 | 300  | 32,50 | R$ 9.750,00  | 30%    | R$ 11.625,00 | +R$ 1.875,00  | −0,048387    |
| PETR4 | 500  | 38,00 | R$ 19.000,00 | 35%    | R$ 13.562,50 | −R$ 5.437,50  | +0,140323    |
| WEGE3 | 0    | 41,20 | R$ 0,00      | 30%    | R$ 11.625,00 | +R$ 11.625,00 | −0,300000    |
| cash  |      |       | R$ 10.000,00 | 5%     | R$ 1.937,50  |               | +0,208065    |

`T = R$ 38.750,00`. PETR4, WEGE3 and cash are outside the band: triggered.

Sells: PETR4 `floor(5.437,50 / 38,00) = 143` → 100 round lot + 43 fractional.

| trade          | value       | B3 fee                          | costs   |
| -------------- | ----------- | ------------------------------- | ------- |
| sell 100 PETR4 | R$ 3.800,00 | 380.000 × 0,0003 = 114,00 → 114 | R$ 3,64 |
| sell 43 PETR4F | R$ 1.634,00 | 163.400 × 0,0003 = 49,02 → 49   | R$ 2,99 |

Cash after sales: 1.000.000 + 380.000 − 364 + 163.400 − 299 = 1.542.737 centavos. Reserve:
`ceil(0,05 × 3.875.000) = 193.750`. Budget: 1.348.987.

Buys, WEGE3 (gap R$ 11.625,00) before ITUB4 (R$ 1.875,00):

- WEGE3 wants `floor(11.625,00 / 41,20) = 282`. Two round lots: 824.000 + 247 (247,2) + 250 =
  824.497 ≤ 1.348.987 → buy 200; left 524.490. Fractional, at most `min(82, 99)`: 82 costs
  337.840 + 101 (101,352) + 250 = 338.191 ≤ 524.490 → buy 82; left 186.299.
- ITUB4 wants `floor(1.875,00 / 32,50) = 57`, no round lot. Fractional 57 costs
  185.250 + 56 (55,575) + 250 = 185.556 ≤ 186.299 → buy 57; left 743.

Result: costs 364 + 299 + 497 + 351 + 306 = R$ 18,17; cash after 193.750 + 743 = R$ 1.944,93;
value after R$ 38.750,00 − R$ 18,17 = R$ 38.731,83.

| asset | held after | value after  | weight after | drift after |
| ----- | ---------- | ------------ | ------------ | ----------- |
| ITUB4 | 357        | R$ 11.602,50 | 0,299560     | −0,000440   |
| PETR4 | 357        | R$ 13.566,00 | 0,350255     | +0,000255   |
| WEGE3 | 282        | R$ 11.618,40 | 0,299970     | −0,000030   |
| cash  |            | R$ 1.944,93  | 0,050215     | +0,000215   |

These figures were computed by hand-checked arithmetic (independently of the engine, in exact
decimals) before the implementation existed, and the fixture asserts them exactly.

### `ENGINE_VERSION`

Unchanged. ADR-0013's change policy bumps it for a checkpoint- or persistence-breaking change to
an existing artifact's shape, never for additivity alone; a new method with a new artifact
breaks nothing stored (the `assetReading` precedent). The edge PR will persist proposals; each
carries the version that computed it in `provenance.engineVersion`, and a later change to
`RebalanceProposal`'s shape will bump it.

## Considered options

- **Rebalance only the assets outside the band.** Leaves in-band assets drifting and cash
  piling up after sales; once the user is trading anyway, bringing everything to target costs
  at most two more trades per asset, and the minimum trade filters the trivial ones.
- **Band relative to the target weight.** Harder to read; issue decision 5 chose absolute points.
- **An integer optimizer over lots and budget.** Tighter fills, but no one-sentence explanation
  per trade, and a solver dependency in a pure package.
- **Weights over the whole portfolio, satellite included.** The target would then have to name
  a weight for positions the rebalance is forbidden to trade.
- **A sale total for the monthly exemption.** The engine does not know which tickers are common
  shares, so a total of every sale would read like `MonthlyTax.stockSales` without meaning the
  same; the edge sums the right sell trades itself.
- **Reading prices from a `MarketView`.** Consistent with the other methods, but the edge already
  holds the mark it shows; a second resolution could disagree with it.

## Consequences

- The edge PR must: store targets and policies (mirroring `rebalanceModes`, `lotRules` and
  `tradeMarkets` in `packages/contracts` with a drift test, as for every persisted engine
  vocabulary, ADR-0013 #91 addendum); supply each ticker's round lot; decide when a policy is
  due; pass non-negative cash that already includes any contribution; sum the sell trades of
  common shares for the exemption warning; turn a fractional trade into its `F` ticker for
  display; and show that cash from proventos is missing until #410 (issue decision 6).
- Brokerage is charged per order, so a split trade (round lot plus fractional) pays it twice;
  the minimum trade is the user's lever against tiny fractional trades.
- Buys never dip into the cash target, so a `buy_only` rebalance with cash at or below its
  target proposes nothing even when assets are underweight.
- **Stranded proceeds.** A sale can leave its proceeds in cash when the lot rule, the minimum
  trade or the reserve blocks reinvesting them, which can push the cash line out of its band.
  The unit fixture "strands sale proceeds in cash when the lot rule blocks reinvestment" pins
  one: `round_lot_only`, band 5 pp, minimum trade R$ 100,00, ITUB4 300 at 60,00 (target 40%),
  PETR4 600 at 38,00 (30%), cash R$ 17.485,71 (30%). PETR4 sells 100; ITUB4 wants 88, under one
  round lot, so nothing is bought; cash ends at R$ 21.282,07 and its drift moves from 0,000000 to
  +0,065156. Run again on that result, it proposes no trades.
- So `outsideBand: true` with `trades: []` is a reachable steady state: stranded proceeds, an
  unaffordable lot, a sale whose costs would eat its value, or `buy_only` with cash under its
  target. The edge treats it as nothing
  actionable (no signal), not as a failure.
