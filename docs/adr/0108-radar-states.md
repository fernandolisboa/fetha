---
status: accepted
date: 2026-12-29
---

# The radar says what actually happened when it has no suggestion (#514, amends 0066, 0067, 0073)

## Context

With no suggestion to show, the Today panel said "no recipe found an entry at the latest close"
whatever had happened: a clean reading with no entry, a close where no recipe could be evaluated
for lack of history, a session seeded and never read, a radar days behind, or an entry that held
without a lot that could be priced. Only the first of these makes that sentence true. The scan
kept the matches alone, so nothing stored could tell them apart.

## Decision

1. **Each reading records what it could check.** `radar_readings.checks` (jsonb, nullable,
   validated by Zod on write and on read) holds `checked`, the number of recipes whose entry
   condition the engine could answer; `notEvaluable`, the recipe ids it could not; and
   `unpriced`, the ids whose condition held without a lot that could be priced (counted inside
   `checked`). A null or invalid value is unknown, which is every row read before the column.
2. **One status, one rule order.** `radarStatus` (`modules/radar/radar-status.ts`) applies when
   there is no suggestion to show. With R the newest read session, S the newest seeded one, and
   the overdue closes of ADR-0073, counted after R and after S:
   1. no R: `not_run` when nothing was ever seeded; `not_checked` (unread) for S while no close
      after S is overdue; else `late` with no session, counting the closes from S on;
   2. closes overdue after R: `not_checked` (unread) for S when S is later than R and only one
      close is overdue, else `late`;
   3. no recipe checked in R and no match, while at least one reading has known checks: `not_checked`
      (no data);
   4. any match or unpriced entry in R: `found_unpriced`, counting assets;
   5. otherwise `nothing_found`, with the checks left out. Unknown checks add nothing.

   `not_checked` (no data), `found_unpriced` and `nothing_found` also count the assets of R still
   pending, and `nothing_found` with any pending speaks only for the assets read so far.

3. **One message.** Every message names the close it speaks for, when there is one. `late` uses
   the warning color. The Today panel says it; on the radar tab, which shows that panel too, the
   radar panel repeats neither the status nor the pending count the status carries. It goes above
   the suggestions panel when it has rows and there is no suggestion, and then warns that its rows
   are overdue; with suggestions, their panel says it. With no radar at all it renders nothing.

## Consequences

- With suggestions to show, nothing changes.
- A close read before this column, with no match, still reads as "nothing found": what it could
  check is unknown.
- The research panel's empty message (ADR-0075) still does not distinguish these cases.
- A research result computed by the engine alone is never stored (ADR-0076), so switching the
  home page's tabs, which unmounts the suggestions panel, loses it.
