---
status: accepted
date: 2026-12-22
---

# Chart readings: read nightly, drawn live, always shown with their record (#454, amends 0045, 0095)

## Context

ADR-0094 gave the engine chart readings and their outcome over history. The owner wants them on the
chart and pointed out to him, with a layman's explanation. On B3 data since 2024 no kind did better
or worse than an ordinary session, so the way they are shown matters more than the drawing: a
notice that reads like a signal would claim what the measurement denies.

## Decision

1. **A `chart-readings` module** owns the step, the two tables, the drawings and the copy. It depends
   on `market-data` and `watchlist`; the page and the nightly job compose it.
2. **The asset page reads live; Início reads what the night stored.** One reading takes about 24 ms, so
   the page computes it for any ticker and a factor typed in a minute ago counts. Início covers up
   to 100 watched tickers, so it reads stored rows. They differ when a factor or a candle was
   corrected after the row was read (a stored reading is not recomputed), when a new candle is in and
   the night has not read the ticker yet (Início still shows the previous session, or counts it as not
   read), and for a ticker that does not count for that user yet (section 3).
3. **The measured set is the 100 most traded tickers**, by close times traded quantity over the 21
   sessions ending at the one read, market indexes excluded (they have no high or low). Not the radar's
   universe, which the ticket named: that one is about 45 tickers, waits for the implied volatility
   index, and is below the size ADR-0094 calibrated and at which the figures reach a sample. The
   outcomes never include a watched ticker outside the set, so a figure everyone sees does not depend
   on anyone's list. Readings are stored for that set and for every watched ticker. A stored reading
   counts for a user only when the ticker entered their watchlist before the session's close, so it
   would have been read for them anyway. Every other watched ticker, indexes aside, is shown as not
   read yet and joins the next close, whichever of the night's runs seeded its row. Without this rule Início would tell whether someone else watches
   a ticker outside the set.
4. **Two reference tables without `user_id`**, the radar's class: written only by the night, no entry
   point exposes a writer.
   - `chart_readings` (`ticker`, `session`, `reading`, null while pending): deleted after
     7 days, since a reading can be recomputed from the candles.
   - `chart_reading_outcomes`, one row per session: the 30 outcomes, how many tickers, the dates covered
     and the engine version. Kept, about 2 KB a night. Occurrences are not stored.
5. **The nightly step** runs after the radar and before sentiment, under the same deadline. Watched
   tickers are read first. The reading loop also stops after 60 s of its own, so many watchlists
   cannot take the time of the steps after it. The outcomes are one engine call that cannot be interrupted, so they start
   only with 60 s left. Whatever is missing, the next of the night's three runs does. Over the real
   100 tickers and 743 sessions the whole step took 8 s on a 4-core container.
6. **A notice is a reading that holds at the newest session read** on a ticker the user watches. Nothing
   is marked as delivered or dismissed: when the rule stops being true the next close drops it. A
   ticker that did not trade that session gives none.
7. **No reading is shown without its record.** The number of times, the rate, the ordinary session's
   rate and the engine's verdict, or "amostra insuficiente" with no percentage. The copy says what chart
   readers expect, never what the user should do, uses no gain or loss colour, and never quotes a
   confidence level: at this size about 7% of nights would show a false edge (ADR-0094). A
   notice carries the verdict in words and links to the figures.
8. **Drawings are data.** `chartDrawings` turns a reading into lines whose prices are the engine's own
   strings; the chart only places them. They are drawn on the adjusted price only, the scale they were
   read on. Which groups are hidden is kept in the browser, not in the account.

9. **The chat reads them** (#454, amends ADR-0095). The tool `read_chart_readings` gives the asset
   panel's own texts and each kind's record; an insufficient sample carries no rate. Levels go as
   lists, since a fact holds 200 characters and no figure is ever cut. `chat@2` makes the model say
   what the record shows whenever it mentions a reading.
10. **"Perguntar sobre isso" only drafts.** A question costs money and quota, so it is never sent by
    itself. Início links carry the reading kind in the address (`?perguntar=breakout_up`), never
    text, so a crafted link cannot write the user's question. `chart-readings` does not import
    `chat`: the asset page hands the panel the button.

## Considered options

- **Compute Início live too.** Rejected: 100 readings and views in a page render.
- **Store the notices per user.** Rejected: it would need user-scoped rows, isolation, export and
  cleanup for something one query over the watchlist answers.
- **A price alert or a push.** Out of scope: the data is one close a day.
- **Hide the readings that do not beat chance.** Rejected: that is all of them today, and saying so is
  the useful part.

## Consequences

- ADR-0045's report gains `chartReadings`.
- A correction to a past candle or factor reaches the stored outcomes only at the next session.
- The set is chosen by today's volume, so it carries survivorship bias (ADR-0094).
