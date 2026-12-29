---
status: accepted
date: 2026-12-23
---

# Operations for one asset, on demand (#469, extends 0075)

## Context

The asset page shows readings and the ready-made recipes, but not which operations Fetha could
suggest for that asset today. The radar only reads liquid optionable underlyings, and ADR-0075
re-checks only what the radar found.

## Decision

1. **Every recipe of the book, on one asset, when asked.** Nothing runs on page load. A click
   checks each recipe at the asset's newest close with the engine, prices one standard lot against
   the user's risk profile (the default one when none is declared) and open operations, and applies
   ADR-0075's drops and alerts. The radar's liquidity rule does not apply; thin trading is said.

2. **No current price, no operation.** An asset whose newest candle trails the newest ingested
   session is answered as stale, never priced at the old close.

3. **Nothing is left out silently.** Recipes that hold are cards; those that hold but cannot be
   shown are named with the reason; those that do not hold name the failed condition; those the
   engine cannot evaluate name the missing data. The order is the recipe book's, never a ranking.

4. **The engine says which condition failed.** The entry is split into the parts of its top-level
   `and` and each is evaluated as a recipe's whole entry. The web app compares no figures.

5. **A registry that trails the close is said.** Series listed after the option registry's newest
   session are unknown to every recipe, and a strike adjusted since then may be wrong, so the answer
   carries that date and the panel warns.

6. **The builder link carries no leg.** `?receita=` re-prices the lot on the server.

No AI call, nothing stored, no engine change.

## Considered options

- Comparing indicators to thresholds in the web app: a second evaluator that would drift.
- Storing each check like Fetha's research: nothing here is scored.

## Consequences

- A check costs one pricing per recipe plus one evaluation per distinct condition, so it is rate
  limited and stops at 30 s.
- An evaluation that ends in `insufficient_market_data_for_proposal` now counts as a rule that held,
  here and in ADR-0075's research: the engine records it only after the entry condition held. The
  research therefore drops such a finding as `unpriced`, not as `not_evaluable`.

## Addendum (2026-12-29, #515): filtering by the answer is stated on screen

The check still runs every recipe of the book (decision 1); the asset page narrows what it shows
to the expectation the user stated, except for "não sei". Decision 3 holds: a narrowed answer says
it counts the recipes for that expectation, and when recipes outside it hold (set up or left out)
it says how many and that "Não sei" shows them all.
