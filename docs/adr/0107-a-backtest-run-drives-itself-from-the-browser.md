---
status: accepted
date: 2026-12-29
---

# A backtest run drives itself from the browser (#516, extends 0037 and 0064)

## Context

A run advanced one chunk per click of "Executar" or "Continuar", each chunk up to 250 sessions.
A layman read a paused run as a failure, saw no progress while it computed and could not stop it.

## Decision

- A chunk is bounded by wall clock: 30 seconds measured from after the market data is loaded, so
  a big universe does useful work for each load, and never past 240 seconds from the chunk's own
  start. It saves a checkpoint after every 50 sessions and always runs at least one such step. The
  run route allows 6 calls a minute per account and two runs may be active, so chunks this long
  keep a client that loops under the limit. A restart after `checkpoint_mismatch` goes through the
  same loop and deadline.
- The loop lives in the client. The run page starts it for a pending, paused or running run and
  posts the next chunk as soon as one answers `paused`, until the run completes or fails.
- "Parar" is a flag kept in the browser, per run. It takes effect when the current chunk ends and
  survives a reload. Closing the tab does not set it, so coming back resumes.
- `GET /api/backtests/[id]/run` returns the run's status and session counts. The page polls it to
  move the progress bar and to wait for a chunk another tab, or a closed one, left running.
- The GET has no rate limit: each call is one indexed read, and the page calls it every 2 seconds
  only while a part runs (every 4 while it waits for another one).

## Consequences

- A run advances only while its page is open. No queue, cron or worker.
- An unfinished run still holds one of the two active slots (ADR-0037).
- Stopping takes up to one chunk.
- A flag kept per browser does not follow the user to another device, which resumes the run.
