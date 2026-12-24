---
status: accepted
date: 2026-12-22
---

# Chart readings by written rules, with their outcome over history (#452, amends 0013)

## Context

The owner wants Fetha to point out what a chart reader would: a support being tested, a breakout, a
Fibonacci retracement, a head and shoulders. ADR-0009 rules out letting the AI look for them: a
model reading a chart finds what it is asked for, differently each time, and nothing it says can be
tested. A written rule gives the same reading for the same candles, and can be checked against what
the price did next. That check matters more than the reading: most chart figures have weak or no
evidence behind them, so a reading shown without its track record would claim more than is known.

## Decision

**Two new frozen methods**, because they answer different questions at different costs:

- `chartReadings({ view, ticker, at })` reads one ticker at the last session visible at `at`. It is
  what a page draws.
- `chartReadingOutcomes({ view, tickers, at })` finds every past occurrence on every ticker given
  and compares what followed with an ordinary session. It takes the whole set at once because its
  uncertainty depends on how the tickers move together, which per-ticker results cannot recover.

Both read sessions through one function (`internal/chart/chart-scan.ts`), so an occurrence counted
in the history is by construction a reading the engine would have given at that close.

### What is read

Prices are daily candles adjusted for corporate actions and **not rounded** after adjusting: every
rule compares prices or their ratios, so a later split leaves an earlier detection unchanged only
if the factor scales the window exactly. All counts are of calendar sessions.

| Piece              | Rule                                                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Swing              | a high above the highs of the 5 sessions before it and not below the 5 after it (a low mirrored); known at the close of the 5th session after it; needs a candle on all 11                 |
| Price level        | swings of either kind within tolerance of each other, on at least 2 sessions of the 120-session lookback; the densest group first, no swing in two levels; its price is their average      |
| Support test       | the close before stood above the level's zone, the session's low reached it, its close did not end below it; a resistance test is the mirror                                               |
| Breakout           | a close beyond the highest high, or lowest low, of the 20 sessions before it (`donchian_high`/`donchian_low`); its quantity over their average is reported beside it                       |
| Retracement        | between the lookback's highest swing high and lowest swing low, toward the later one, while neither has been exceeded; the reading holds with the close from 38.2% to 61.8% back           |
| Head and shoulders | five consecutive alternating swings, the middle one beyond the first and last, first and last within tolerance, second and fourth within tolerance; neckline through the second and fourth |
| Double top         | two swing highs within tolerance, more than 22 sessions apart, nothing higher between them, the lowest low between them (the neckline) further from them than the tolerance                |

"Within tolerance" is each price within 1.5% of the average of the two. The inverse head and
shoulders and the double bottom are the mirrors.

**A figure exists only once confirmed**: at the first close beyond its neckline, from the session
its last swing is known at to 20 sessions after that swing. A close past the last shoulder (the
higher top, for a double) undoes it, before or after. A confirmed figure holds for 20 sessions, the
longest horizon its outcome is measured over.

`holding` lists the kinds true at the session; `started` those that were not true the session
before. An **occurrence** is a start: a price that stays above its channel for a week broke out
once. After a session without a candle only a figure can start, being read from closes further back;
whether another kind already held is unknown, so it starts nothing.

### Where each number comes from

| Number                                                                                                            | Source                                                                                                          |
| ----------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 1.5% tolerance; 22 sessions between tops                                                                          | Lo, Mamaysky and Wang, _Foundations of Technical Analysis_, Journal of Finance 55(4), 2000, definitions 1 and 5 |
| Closing beyond the neckline as confirmation                                                                       | Edwards and Magee, _Technical Analysis of Stock Trends_                                                         |
| 20-session channel                                                                                                | Donchian                                                                                                        |
| 38.2%, 50%, 61.8%                                                                                                 | chart convention                                                                                                |
| 5-session swings, 120-session lookback, 2 turns, 20-session deadline and holding, 1.5% for levels, 70% price jump | **project defaults**, chosen before any outcome on market data was looked at                                    |
| 20 sessions of range to judge a price jump by                                                                     | **project default**, added after looking at the price jumps of 2024 to 2026 (below)                             |
| a gap of 5 times always interrupts                                                                                | **project default**, set after looking at the jumps of 1998 to 2026, which hold no counterexample to it (#502)  |

Two deviations from Lo, Mamaysky and Wang, both on purpose: they find extremes on a kernel
regression of closes, here a swing is a raw high or low with 5 sessions clear of it, which needs no
bandwidth and can be checked by eye; and they do not ask for a neckline break. Their figures end up
within 38 sessions, these within the 120-session lookback.

All of them live once, in `chartReadingThresholds` and `chartOutcomeThresholds`. **None may be tuned
to improve an outcome**: the outcome would then measure the tuning. Changing one is an ADR change
and re-runs the calibration below (`pnpm --filter @fetha/engine calibrate`).

### Not enough history

A reading needs 175 sessions of calendar ending at the one read (`requiredSessions`: lookback,
the confirmation deadline past the session the last swing is known at, the holding, and the 20
sessions a price jump is judged by). With fewer it is empty, `lookback: null`, not an error (ADR-0059's convention). With them, the reading
is the same however much earlier the view starts (ADR-0048's principle). `lookback.candles` says
how many of the 120 sessions had a candle.

### A missing corporate-action factor

Factors are typed in by the owner (ADR-0052), so a split can be missing, and an unadjusted 2-for-1
split is a perfect breakout down. A session that opens at 70% or less of the previous close, or at
1/70% or more, is a **price jump**, always listed in `priceJumps`. A jump is one of two things, and
`interrupts` says how it was read. A gap of 5 times or more (open over previous close, or its
inverse, 5 included) is always the first, whatever the session's range (#502, below). Under that:

- **A missing factor** (`true`): the price changed scale and the session traded as usual. Nothing is
  read or measured across it. The ticker's readings restart from that session, and a return that
  would span it is unknown. Entering the factor removes the jump and brings the history back.
- **A collapse or a surge** (`false`): the session also ranged, high over low, wider than any of the
  20 sessions before it. Changing the scale of a price does not widen a session; repricing a company
  does. It is read and measured like any other session. With a candle missing on any of the 20 the
  two cannot be told apart, and the jump is taken for a missing factor.

The second case is not a detail. On 2026-10-26 the B3 market broke its circuit breaker and 33 of the
100 most traded tickers opened at 70% or less of the previous close. The first version of this rule,
the 70% alone, took all of them for splits: it cut the history of a third of the tickers in the
middle of the lookback, and left their worst sessions out of the measurement, which more than doubled the average 20-session return of an ordinary session (0.9% against 0.4%, weighted as the support tests are). The range rule was added after
seeing that, to tell two kinds of data apart, not to change an outcome: no verdict moved.

Against B3's own file for those 100 tickers from 2024-01-02 to 2026-12-21, unadjusted, the rule reads
all six splits and reverse splits as missing factors, and 33 of the 34 collapses as collapses. The
wrong one (AZZA3) had a wider session in the 20 before. A stock bonus under about 43% is under the
bound and is not seen at all.

The opposite mistake, a missing split on a session wider than the 20 before it, was first expected
about once in 21 splits. That was wrong, and #502 measured it (the next section).

### A missing corporate-action factor, measured over 28 years (#502)

On 2026-12-23 AZEV3 led the relative strength ranking in production at +5,737%: its 20-for-1 reverse
split of 2026-06-26, with no factor recorded, opened at 20 times the previous close on a session that
ranged wider than the 20 before it (1.186 against 1.167), so the range rule read it as a surge.

The source is B3 COTAHIST, 1998 to 2026, with the same rows and prices as ADR-0103's Source bullets.
A script, not in the repository, counted the jumps at or beyond 0.7 or 1/0.7 and set apart those on a
new distribution number (DISMES). A new number is not by itself a change of scale: it also moves on
dividends, rights and spin-offs. The jumps the range rule calls a market move were:

| Gap             | Jumps without one | Jumps on a new DISMES (splits, bonuses, spin-offs, rights) |
| --------------- | ----------------- | ---------------------------------------------------------- |
| under 5 times   | 125               | 87                                                         |
| 5 times or more | 0                 | 78                                                         |

Of the 78 at 5 times or more, 73 also carry COTAHIST's split or bonus flag (EG or EB in ESPECI), and
all 78 are the size of a change of scale. The file holds 97 more gaps of 5 times or more without a
new DISMES, none with a candle on all of the 20 sessions before, so all of them interrupted already:
the range rule was never put to a real 5-times gap. So such a gap now interrupts whatever the range
(`priceJumpInterruptRatio`, `"0.2"`), and the range rule keeps deciding below it.

**The bound was set after looking at this data, and the data has no counterexample to it.** It is not
evidence that a real move of 5 times cannot happen: one would be taken for a missing factor, and
nothing would be read across it. The remaining limit is a split whose opening gap is under 5 times,
which includes a 5-for-1 that opens a little against the split: on a session wider than the 20 before
it, it still passes as a move. Only recording the factors (#496) fixes those.

The calibration below was not run again, because the bound cannot reach it: the largest gap in its
1,200 simulated markets (seeds 20001 to 20200) is 1.19 times. Nor can it reach ADR-0102's study, whose
adjusted prices hold no gap of 5 times. ADR-0103's was run again, with every figure unchanged.

### Outcomes

For each kind and each horizon of 5, 10 and 20 sessions:

- **It went the expected way** when the close `h` sessions later is strictly on the kind's side
  (`chartReadingDirections`) of the close it started at. An unchanged price went neither way.
- **An ordinary session** is any session of the same ticker the readings could be taken at,
  occurrences included, except those whose return falls inside the 175 sessions the occurrence was
  read from. Without the exception the comparison is biased against every reading that follows a
  move: a breakout up comes after a rise, that rise counts as ordinary, and random prices score 1
  to 1.6 points below chance.
- **The edge** is the rate of occurrences minus the ordinary rate, each ticker weighing in the
  second as it does in the first.

**The uncertainty does not treat occurrences as independent.** They are not: B3 tickers move
together, and 20-session returns a day apart share 19 sessions. The edge is written as a sum of one
term per session over all tickers, and its variance is Newey and West's over that series with a
Bartlett window of three horizons (Driscoll and Kraay 1998), divided by the 8/9 such a window sees of
fully overlapping returns. A second ticker that copies the first adds no certainty; a test says so.
The interval uses Student's t at 1.5 degrees of freedom per window the occurrences are worth,
(sum n)² / sum n² over the windows they fall in, never more than the history holds.

**Thirty comparisons are made at once** (ten kinds, three horizons), so at 95% each, one or two
would look like an edge by luck. The interval is widened (Bonferroni) so that the chance of even one
false edge in a call is 5%.

**The verdict** is `better_than_ordinary` or `worse_than_ordinary` when the interval leaves zero
out, `no_difference` otherwise, and `insufficient_sample`, with no figure at all, below 30 distinct
sessions with an occurrence, when the occurrences are worth fewer than five windows of three horizons, or when
the history is shorter than five of them (300 sessions for 20). The second bound is for a rare figure that many tickers complete around one turn of the market: many
occurrences, one observation. The type makes a percentage without a sample impossible to show.

**Calibration.** Simulated markets with nothing to find, 200 of each, seeds 20001 to 20200, not used
while designing. The regimes are calm and nervous stretches that last weeks and that all tickers
share, with a higher correlation (0.5 against 0.35):

| Tickers x sessions | Calls with a false edge | The same, with regimes |
| ------------------ | ----------------------- | ---------------------- |
| 20 x 500           | 0.5%                    | 2.5%                   |
| 20 x 735           | 3.5%                    | 5.0%                   |
| 100 x 735          | 7.0%                    | 7.5%                   |

**At the size production runs at, the chance of a false edge is nearer 7% than the 5% aimed at**
(29 of 400, a 95% interval of 5% to 10%). It is left there: the markets that show it are the ones a
further correction would be fitted to. A single verdict is to be read with that in mind, and the
copy must not promise 95%.

Among kinds judged in at least half of the markets, the standard error was 0.85 to 1.31 times the
actual spread of the edges, and the average edge within 0.8 points of zero, up to 1.8 for the
figures, whose samples are small. The head and shoulders kinds reach a sample with 100 tickers and
never did with 20. Before the ordinary-session exception and the 8/9 correction, 10.2% of calls at
20 x 735 reported a false edge. The test suite keeps three such markets, and one whose breakouts do
carry on, which is found.

### What an outcome is not

A measurement, not a backtest: from close to close, with no fill, cost, tax or position, so an edge
here is not a profit. Prices are not adjusted for dividends, which pulls down returns after an
ex-date for occurrences and ordinary sessions alike. Tickers chosen for being liquid today carry
survivorship bias, again on both sides. A restated candle (ADR-0055) is read at its latest version.
History starts on 2024-01-02, so readings start 175 sessions later, and the sample is one stretch of
one market.

## Considered options

- **One method returning both.** Rejected: the asset page would pay for the history on every
  request, and the uncertainty needs all tickers together.
- **Per-ticker outcomes aggregated by a third method.** Resumable, but every session's return would
  have to cross the seam, and there is no need: over 735 sessions, 100 tickers take 7.4 s in one
  call (and their readings 2.4 s, one call each) on a 4-core cloud container, against the nightly
  job's 300 s.
- **Kernel regression, as in the paper.** Rejected: its bandwidth is, in the authors' words, ad hoc,
  and a smoothed extreme moves as later candles arrive, which the no-look-ahead rule forbids without
  refitting at every session.
- **Counting occurrences on tickers as independent** (a binomial interval). Rejected: it would call
  a week in which the whole market broke out a hundred confirmations.
- **A `Note` for a price jump.** Rejected: a caller has to name the ticker and session, so it is
  data.

## Consequences

- ADR-0013 gains `chartReadings` and `chartReadingOutcomes` (addendum there). `ENGINE_VERSION` does
  not move: nothing checkpointed or persisted changes shape.
- `buildCandleSeries` also returns each candle's adjustment factor.
- #454 draws the readings, stores the outcomes nightly and shows the verdict beside each reading.
  "No difference" is the expected answer for most kinds, and the copy has to be ready to say it.
