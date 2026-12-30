---
status: accepted
date: 2026-12-02
---

# A portfolio is a named ledger; paper portfolios sit beside the real one (amends 0013, 0021, 0022, 0027)

## Context

ADR-0021 made the real portfolio a pure ledger. Fills are the only stored fact, and positions,
cash and operation legs are derived on read. Each user has exactly one such ledger: every
`fills` and `operations` row belongs to it implicitly, through `user_id`.

The owner wants to try ideas without touching the real record (#405, epic #404). Examples: a plan
he is not going to execute, or a suggestion he wants to follow for a few weeks. He wants to see
those ideas marked by the same closes, settled at the same expiries and decided on in the same
journal as real operations. They must never be mixed into the real positions, cash or track
record.

A backtest is not the answer. It runs a strategy version over history with no hand on it. This
need is the Carteira itself, run on a separate set of fills.

## Decision

### One ledger, named

A new table, `portfolios`, holds `id`, `user_id`, `kind` (`real | paper`), `name`,
`starting_cash_centavos`, `created_at` and `archived_at`. `fills` and `operations` each get a
`portfolio_id`, with these constraints:

- A composite FK `(portfolio_id, user_id) → portfolios(id, user_id)`, `on delete cascade`.
- A fill's operation must sit in the fill's own portfolio. `fills (operation_id, portfolio_id,
user_id) → operations (id, portfolio_id, user_id)` replaces the old `(operation_id, user_id)` FK.
- A roll stays inside one portfolio. `operations (rolled_from_operation_id, portfolio_id,
user_id)` replaces the old self-FK.
- A partial unique index on `user_id where kind = 'real'` allows at most one real portfolio per
  user.

Migration 0062 backfills the data. It creates one real portfolio, named "Real", for every existing
user and moves every existing fill and operation into it. Both statements are no-ops on a second
run. `PortfoliosRepository.real()` creates the real portfolio on first use for any account
registered later. This amends ADR-0021 item 2.

### Every derived path takes a resolved portfolio

`PortfolioRef` is a branded value that only `PortfoliosRepository` can build. It does so after
reading the row through the session user. `PortfolioRepository`, `loadPortfolio`,
`countLiveOpenOperations`, the roll agenda, settlement, grouping and every action that writes to
the ledger take a `PortfolioRef`, or a `portfolioId` that they resolve through the session user
before doing anything else. No query path accepts a bare portfolio id.

Every query still filters by `user_id` as well. A forged ref therefore reads nothing and cannot
write, because the composite FKs refuse the row.

Some readers stay on the real portfolio only (`realPortfolioFor`): the builder's limit check, the
plan's "Executei", plan signals, price-now and the risk context.

### Paper decisions are scored apart

A held-operation decision snapshots `inputs.portfolioKind`. A decision without it predates this
ADR and is real. `DecisionScoresRepository.trackRecordStats(ledger)` filters on that snapshot, so:

- the real track record, which is the Diário's headline, never counts a paper decision;
- paper decisions get their own panel ("Carteiras simuladas") on `/diario` once one is scored.

Recording, scoring and the access log work exactly as they do for real decisions (amends ADR-0022
item 6).

### Settlement

A paper operation settles through the same confirm flow as a real one (ADR-0021 item 6). A paper
portfolio also offers "Confirmar tudo". It confirms every pending settlement exactly as the engine
proposed it: the outcome and the delivery price or the strike. The proposal is recomputed
server-side for each operation, as the one-by-one flow does. A leg that does not settle that way is
counted as needing review and left pending.

Costs follow the default cost model, as every other paper fill does: an exercised or assigned leg
delivers shares and is charged as a stock fill at the delivery price (`paperSettlementCosts`); a leg
that expires worthless or settles in cash (ADR-0062) trades nothing and costs nothing. The
one-by-one dialog prefills the same figure for a paper operation, and the user can still edit it;
left blank, the server books it (#552; a real settlement refuses a blank cost, ADR-0021).

### Risk limits

The risk profile's limits are fractions of capital. A paper portfolio reads them against its own
starting cash (`riskProfileFor`). The real portfolio keeps the profile's declared capital,
unchanged.

### Starting cash

`starting_cash_centavos` is null for the real portfolio, which starts from the risk profile's
declared capital as before (ADR-0021 item 3). For a paper portfolio it is required and positive. A
check constraint enforces both rules.

Both ways a paper portfolio is created (the switcher and "Simular") parse the typed amount through
one helper, `parseStartingCash`: valid `Centavos`, positive and at most R$ 1.000.000.000,00. That
ceiling is far above any portfolio the app is for and far below `Number.MAX_SAFE_INTEGER` centavos,
so every figure derived from it stays an exact integer. Anything else answers `invalid_input`.

### Rename, archive, delete

A paper portfolio can be renamed and archived; an archived one can be restored. It can also be
hard-deleted after a confirmation dialog. That deletes, all in one transaction and with the
operations locked:

- its fills and operations (cascade);
- its journal decisions and their scores;
- this user's analysis requests about its operations (subject `held_operation`), with their
  results and scores.

The decisions go first because `decisions.operation_id` keeps ADR-0022's `no action` reference
(amends ADR-0022 item 2). `decisions` and the analysis tables are append-only against UPDATE, and a
DELETE is allowed. The action lives in `decisions`, because `portfolio` cannot import it
(ADR-0019), and the page hands it to the switcher.

**An archived paper portfolio is read-only.** Every ledger write on it is refused as `not_found`:
recording or deleting a fill, the default price lookup, grouping, ungrouping, settling one by one
or all at once, rolling, and "Simular" into it. The rule lives in one place:
`PortfoliosRepository.resolveWritable` and `writableOfOperation` return nothing for an archived
portfolio, and every write resolves its target through them. The Carteira hides the write controls
of an archived portfolio; restoring it brings them back.

The real portfolio can never be renamed, archived or deleted. The repository checks this, and the
database adds a check that a real portfolio is never archived.

### At most 10 active paper portfolios

Archived ones do not count. Create and restore both check the cap under the same per-user advisory
lock.

### Paper fills

The B3 import stays real-only. A paper fill goes through the same form and validation as manual
entry (amends ADR-0021 item 8), with these differences:

- Its session is today once today's session has opened, and the latest closed session until
  then; no other session is accepted (`not_paper_session`). Backdated simulation is #406.
- **No look-ahead.** The latest close stands for a price only while no newer session has opened.
  Until then a blank price defaults to the reference close: the engine's own price for that leg at
  the latest closed session's close (`priceOperation`). Once today's session has opened, that close
  is stale and the price is required: the form asks for it, showing the last close only as a
  labelled hint, and a blank price is refused (`price_required`).
- A leg whose reference close is carried forward from an earlier session, or that did not trade on
  the session, has no reference price: as once today's session has opened, the form asks for the
  price (`price_required`), the last close shown as a hint. With a typed price, blank costs still
  come from the cost model at that price. `unpriced` is left for a leg the engine cannot price at
  all.
- An option's default price is the reference close moved against the side by the cost model's
  `optionSlippageRate`, the same adjustment the backtester applies to its option fills, so a paper
  fill and a backtest fill of the same leg agree. A stock fills at the reference itself. A price the
  user types is taken as is.
- Blank costs default to the cost model's charge at the fill's own price. Price and costs both come
  from `engine.fillAt` (ADR-0013 addendum).
- The cost model is `B3_DEFAULT_COST_MODEL`. It moves from `apps/web`'s backtests to
  `@fetha/contracts` (ADR-0040 addendum) because `portfolio` cannot import `backtests`, and a paper
  fill must charge exactly what a backtest's default does.
- Quantity is bounded like every other leg (`quantitySchema`, at most 1.000.000).
- A ticker the reference data does not know on that session is refused.
- Paper fills carry `source = 'paper'`.

### Simular

A "Simular" button sits next to "Executei" on a plan and on a suggestion card. It writes the
caller's own stored legs as paper fills grouped into one operation:

- for a plan, the contemplated operation's legs;
- for a suggestion, the suggestion's lot.

Each leg is priced as a paper fill with a blank price: at the reference close, slipped for an
option, with the cost model's costs, while the latest close is current. Once today's session has
opened, the dialog asks for every leg's price, showing each leg's last close as a hint, and books
the fills on today. While today is still closed, a leg whose series did not trade at the latest
close gets the same request (`prices_required`); a leg the user leaves blank that does have a
current close still defaults to it.

The risk profile's limits, read against the target's own starting cash (`riskProfileFor`) and its
live open operations, are checked as advice: a breach is shown with the result and never blocks
the simulation.

The target is either a paper portfolio the user picks, or a new one created in the same
transaction. A refusal after the insert rolls the new portfolio back, the same as
`ExecutePlanRefusedError` (ADR-0079). "Simular" never links the plan to the operation, so the plan
can still be executed for real.

### Carteira UI

`/carteira` reads the selection from the URL as `?carteira=<id>`. The default is the real
portfolio; an id that is not the user's own is a 404. The page has:

- a portfolio switcher;
- a paper marker in a new `--paper` token, not the risk colour (DESIGN.md), also on a paper
  operation's own page;
- create, rename, archive, restore and delete;
- the paper portfolio's starting cash.

A paper portfolio's read is logged in the access log exactly like the real one's (amends
ADR-0027). The data export includes the `portfolios` table. Account deletion removes it through the
`user` cascade.

## Consequences

- Every existing caller of the ledger needs a portfolio. Readers that only ever meant the real
  portfolio say so with `realPortfolioFor`. This ADR does not widen them to paper.
- `fillAt` is the engine's twelfth method (amends ADR-0013).
- A paper fill booked while today's session is open is marked like any other position, by the
  closes of later sessions as they arrive.
- Moving fills between portfolios, backdated paper fills, an equity curve per portfolio and
  rebalancing are out of scope. Proventos credited to a paper portfolio are in scope, derived
  rather than imported (docs/adr/0091 "Paper portfolios: derived, never stored").

2026-12-29 (#511): pages under a `loading.tsx` stream, so their not-found screen answers 200; only an
address that matches no route answers 404.
