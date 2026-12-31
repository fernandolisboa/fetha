---
status: accepted
date: 2026-12-24
---

# Past splits, groupings and bonuses come from a reviewed table loaded once; the nightly run will read new ones from B3 (#496)

Amends 0052 (the owner's form is no longer the only writer), 0054 (when a factor marks IV index
points stale) and 0091 (the listed-company service also serves share events).

## Context

#492 loaded daily prices since 2024-01-02, while `corporate_action_factors` stayed empty. Every
average, trend, backtest and relative-strength ranking that spans a split reads it as a move
(SBSP3 fell 80% on 2026-04-29 on paper).

ADR-0052 turned B3's listed-company service down as scraping. ADR-0091 later accepted the same
service, on the owner's approval, under B3's Market Data policy (end-of-day and historical data).
Its `stockDividends` rows carry label, factor and the last session with the right.

What the service was found to do, asked for every issuer of the files on 2026-12-23 and 24:

- it leaves out about 45 factors since 2024, among them ITUB3/4 on 2025-03-18, ITSA3/4 on
  2024-12-03, POMO3/4 on 2024-03-08 and KLBN11 on 2024-05-07;
- it slows to timeouts after about 1,500 requests in an hour and recovers in less than one;
- it lists share events that are not a rescaling: spin-offs, redemptions, incorporations.

COTAHIST marks the ex-date in `ESPECI` (`EB`, `EG`, `EDB`) without the ratio. A security that did not trade in
the marked days carries no mark at all.

## Decision

**A reviewed table, in the repository.** `corporate-action-history.json` holds one row per ticker
and ex-date, as shares before and after, with its source: `b3-listed-companies`, `issuer-notice`
for an event the service leaves out, or `inferred-from-cotahist` where only the mark and the price
show it. Every row was compared with the first open on or after the ex-date over the last close
before it.

**Conventions.** A split or bonus of f% is 100 for 100 + f; a grouping is n for 1, with B3's
rounded factor taken back to the whole number; events of the same day multiply. The ex-date is the
first session after `lastDatePrior`. TIMS3 on 2025-07-03 nets to 1 and has no row.

**Bonus in another class** (AXIA3, AXIA5 and AXIA6 in AXIA7, CYRE3 in CYRE4, RENT3 in RENT4): the
factor is that of an ordinary bonus. The class given traded within 7% of the class held, which puts
the factor at most 1.5% away from the exact one, against a false loss of 4% to 21% without it. For the
quantity it is wrong: the holder did not receive more of the same share. A holding that does not
rebase to whole shares stays as recorded, with a notice (ADR-0021; since #564 the whole shares are
kept and the fraction leaves). The backtester and an operation
opened before the ex-date rebase their legs, so they count the bonus as more of the class held; the
value is right within that 1.5%, the quantity is not.

**Left out.** Spin-offs, subscription rights, and the amortizations of funds are not a rescaling
(AZEV3/4 2025-02-14, VAMO3 2024-12-16, ATOM3 2024-12-11, VIVR3 2025-04-29, OPCT3 2026-09-17, SNLG11
2025-04-03, VIUR11 2026-04-09). A grouping
that came together with one of them is left out too, because the factor alone would create a jump
that the price does not show: BTAG11 2025-02-10, ULEV34 2025-12-11, HONB34 2026-06-26. So is an event
from before the ticker's first candle, which has nothing to rescale: the warrant AMER11 2024-08-27,
BIET39 2024-03-07.

**What the comparison shows.** 21 of 351 rows are more than 15% away from the factor, and the dry run
marks them. They are shares at one to five cents, where one tick is a large move (PDGR3, RCSL4), BDRs whose last trade was weeks before, first trades at the old price (A1PH34 2026-09-02),
and AZUL53 2026-02-19, which rose while being grouped 75 to 1. The factor is right and the adjusted
series keeps the rest of the move.

**The load.** `loadCorporateActionHistory` runs from the hand-started `load-corporate-actions.yml`,
dry run by default, after the owner approves the write. It refuses the whole table if any ex-date is
not a session or any ticker has no candle, waits for a nightly run in progress and keeps the next one
out until it commits, writes in one transaction, and only inserts: a factor
already stored for the same ticker and ex-date wins, a neutral `1` included, and is reported. It
shares `recordCorporateActionFactor` with the owner's form, so `as_of`, strike epoch bounds and
`recorded_at` follow ADR-0052 and ADR-0056. The workflow run and the commit of the table are its audit
record; the access log stays for what a user does.

**Stale IV index points.** A factor marks the ticker's points stale only when it moved a strike
bound or when some strike epoch of the ticker is older than the ex-date's open. Without one, the
factor reaches no strike, and a point reads the spot of its own session, which no earlier factor
scales. The first epoch is from 2026-08-26, so without this rule the load would recompute every
session since then for nothing.

**New events: the nightly run will read them (follow-up issue #501).** From the session's own file, the
securities marked `EB`, `EG` or `EDB` name the issuers to ask, a handful a night; the factor is
inserted only when absent, so the owner's form stays the correction path. An event the service
leaves out has to be shown to the owner rather than dropped, since COTAHIST marks it anyway.

## Considered options

- **Only the owner's form.** More than 300 entries by hand.
- **Ask the service at load time.** It leaves events out, throttles, and nobody would have reviewed
  what it answered.
- **Deriving factors from price jumps.** A 3% bonus is lost in the day's move, and a spin-off or a
  crash looks like a split.
- **A migration.** It would also run in preview and CI, where the candles do not exist, and would be
  written without a dry run.

## Consequences

- Averages, trend, backtests and relative strength change for the tickers of the table. Relative
  strength stops leaving them out as `price_jump` at the next nightly run.
- A chunked backtest in progress during the load fails with `data_version_changed` (ADR-0052).
- A factor is stored with 8 decimals, so a holding under a bonus or a 3 for 1 split misses the whole
  number by a hair and is left as recorded, and an operation is floored one share short. That was so
  before; the table makes it common. Follow-up #505. Done: a count within the factor's rounding of
  a whole number is read as that number (ADR-0013, `0.25.0` addendum).
- An event that both the service and the file's marks miss stays a price jump until someone enters it.
- Loading prices from before 2024 (#441) needs the events of those years first.
