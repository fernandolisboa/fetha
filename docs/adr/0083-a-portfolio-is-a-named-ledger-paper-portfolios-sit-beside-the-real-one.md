---
status: accepted
date: 2026-12-02
---

# A portfolio is a named ledger; paper portfolios sit beside the real one (amends 0021, 0022, 0027)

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

1. **One ledger, named.** A new table, `portfolios`, holds `id`, `user_id`, `kind`
   (`real | paper`), `name`, `starting_cash_centavos`, `created_at` and `archived_at`. `fills` and
   `operations` each get a `portfolio_id`, with these constraints:
   - A composite FK `(portfolio_id, user_id) → portfolios(id, user_id)`, `on delete cascade`.
   - A fill's operation must sit in the fill's own portfolio. `fills (operation_id, portfolio_id,
user_id) → operations (id, portfolio_id, user_id)` replaces the old `(operation_id, user_id)`
     FK.
   - A roll stays inside one portfolio. `operations (rolled_from_operation_id, portfolio_id,
user_id)` replaces the old self-FK.
   - A partial unique index on `user_id where kind = 'real'` allows at most one real portfolio per
     user.

   Migration 0054 backfills the data. It creates one real portfolio, named "Real", for every
   existing user and moves every existing fill and operation into it. Both statements are no-ops on
   a second run. `PortfoliosRepository.real()` creates the real portfolio on first use for any
   account registered later.

2. **Every derived path takes a resolved portfolio.** `PortfolioRef` is a branded value that only
   `PortfoliosRepository` can build. It does so after reading the row through the session user.
   `PortfolioRepository`, `loadPortfolio`, `countLiveOpenOperations`, the roll agenda, settlement,
   grouping and every action that writes to the ledger take a `PortfolioRef`, or a
   `portfolioId` that they resolve through the session user before doing anything else. No query
   path accepts a bare portfolio id.

   Every query still filters by `user_id` as well. A forged ref therefore reads nothing and
   cannot write, because the composite FKs refuse the row.

   Some readers stay on the real portfolio only (`realPortfolioFor`): the builder's limit check,
   the plan's "Executei", plan signals, price-now and the risk context.

3. **Paper decisions are scored apart.** A held-operation decision snapshots
   `inputs.portfolioKind`. A decision without it predates this ADR and is real.
   `DecisionScoresRepository.trackRecordStats(ledger)` filters on that snapshot, so:
   - the real track record, which is the Diário's headline, never counts a paper decision;
   - paper decisions get their own panel ("Carteiras simuladas") on `/diario` once one is scored.

   Recording, scoring and the access log work exactly as they do for real decisions (amends 0022).

4. **Settlement is the same, plus a shortcut.** A paper operation settles through the same
   confirm flow as a real one (ADR-0021 item 6). A paper portfolio also offers "Confirmar tudo".
   It confirms every pending settlement exactly as the engine proposed it: outcome, the delivery
   price or the strike, and no costs. The proposal is recomputed server-side for each operation,
   as the one-by-one flow does. A leg that does not settle that way is counted as needing review
   and left pending.

5. **Risk limits read the portfolio's own capital.** The risk profile's limits are fractions of
   capital. A paper portfolio reads them against its own starting cash (`riskProfileFor`). The
   real portfolio keeps the profile's declared capital, unchanged.

6. **Starting cash.** `starting_cash_centavos` is null for the real portfolio, which starts from
   the risk profile's declared capital as before (ADR-0021 item 3). For a paper portfolio it is
   required and positive. A check constraint enforces both rules.

7. **Rename, archive, delete.** A paper portfolio can be renamed and archived; an archived one can
   be restored. It can also be hard-deleted after a confirmation dialog. That deletes its fills
   and operations (cascade) and its journal decisions and their scores, all in one transaction
   and with the operations locked.

   The decisions go first because `decisions.operation_id` keeps ADR-0022's `no action`
   reference. `decisions` is append-only against UPDATE, and a DELETE is allowed. The action
   lives in `decisions`, because `portfolio` cannot import it (ADR-0019), and the page hands it to
   the switcher.

   The real portfolio can never be renamed, archived or deleted. The repository checks this, and
   the database adds a check that a real portfolio is never archived.

8. **At most 10 active paper portfolios.** Archived ones do not count. Create and restore both
   check the cap under the same per-user advisory lock.

9. **Paper fills use the manual-entry form.** The B3 import stays real-only. A paper fill goes
   through the same form and validation as manual entry, with these differences:
   - Its session must be the latest closed session or today, once today's session has opened.
     Backdated simulation is #406.
   - A blank price defaults to the reference close: the engine's own price for that leg at the
     latest closed session's close (`priceOperation`, carried forward when the series did not
     trade).
   - Blank costs default to the default cost model's charge at the fill's own price
     (`engine.fillCosts`, ADR-0013 addendum).
   - A ticker the reference data does not know on that session is refused.
   - Paper fills carry `source = 'paper'`.

10. **"Simular".** A "Simular" button sits next to "Executei" on a plan and on a suggestion card.
    It writes the caller's own stored legs as paper fills grouped into one operation:
    - for a plan, the contemplated operation's legs;
    - for a suggestion, the suggestion's lot.

    Each fill is at the reference close and carries the cost model's costs. The target is either a
    paper portfolio the user picks, or a new one created in the same transaction. A refusal after
    the insert rolls the new portfolio back, the same as `ExecutePlanRefusedError` (ADR-0079).
    "Simular" never links the plan to the operation, so the plan can still be executed for real.

11. **Carteira UI.** `/carteira` reads the selection from the URL as `?carteira=<id>`. The default
    is the real portfolio; an id that is not the user's own is a 404. The page has:
    - a portfolio switcher;
    - a paper marker in a new `--paper` token, not the risk colour (DESIGN.md);
    - create, rename, archive, restore and delete;
    - the paper portfolio's starting cash.

    A paper portfolio's read is logged in the access log exactly like the real one's (amends
    0027). The data export includes the `portfolios` table. Account deletion removes it through
    the `user` cascade.

## Consequences

- Every existing caller of the ledger needs a portfolio. Readers that only ever meant the real
  portfolio say so with `realPortfolioFor`. This ADR does not widen them to paper.
- An analysis request about a deleted paper operation stays in `analysis_requests`, which has no
  FK to operations. It reads as an analysis of an operation that no longer exists.
- Moving fills between portfolios, backdated paper fills, an equity curve per portfolio,
  rebalancing and proventos are out of scope.
