---
status: accepted
date: 2026-12-23
---

# Moving averages, supports and resistances over an exchange rate (#472, amends 0013, 0061, 0094, 0099)

## Context

ADR-0099 left moving averages out of the chat on an exchange rate: the engine takes candles, and a
candle made of one reference rate would lend a fixing the look of a traded price. The first real
conversation answered "a Fetha não calcula médias nem suportes para câmbio", and the owner asked for
them. The reason still holds against a candle, not against the arithmetic: an average of published
rates and a price zone the rate turned at are both defined on one figure a day.

## Decision

1. **One engine method, over rates, not candles.** `exchangeRateReading({ rates, at })` takes dated
   rates with their `asOf` and returns averages, trend and levels. Its input and output say `rate`,
   never `close`, `high` or `low`. It takes no `MarketView`: PTAX follows Bacen's calendar, not B3's
   (ADR-0061), and no other method needs it. A rate published after `at` is not read.

2. **Every length counts published rates**, not sessions: "the average of the last 50 rates".

3. **Averages** are simple, over 20, 50 and 200 rates, null until there are that many. The trend is
   ADR-0059's rule on the same two lengths: up when the rate is above the 50 average and that is
   above the 200 one, down when it is the mirror, sideways otherwise.

4. **Levels are ADR-0094's, on a line.** A turn is a rate above the 5 before it and not below the 5
   after it, or the mirror, known only once the fifth later rate is out. A level is at least 2 turns
   within tolerance of each other among the last 120 rates. A test is a rate that enters the zone
   from the far side. With no high and low, a turn within the day is not seen. Fewer than 120 rates:
   no level, `lookback: null`.

5. **The tolerance is 0.75% each side of the average of the two rates**, half of ADR-0094's, so two
   turns of one level stand at most 1.5% apart. It is a project default, set by how much the series
   moves (from 2015 on, one standard deviation of a day is 0.93% for both pairs): at 1.5% a side a
   zone is on average 2% wide, more than two ordinary days. It may not be tuned to an outcome.

6. **The record is shown with the reading**, as ADR-0094 asks. The stored series starts in 2024,
   too short to judge a level, so the record comes from the study below, over every PTAX since 1999,
   and the page and the chat say so in words.

7. **The chat reads them in `read_exchange_rate`**, not in one more tool: a question about where the
   dollar is going needs both, and the closed list of tools stays as it is. Averages, trend and
   levels are always those of the latest rate, whatever the period asked for, and the facts say so.

## Study

Bacen SGS series 1 (USD) and 21619 (EUR), the PTAX selling rate from 1999-01-04 to 2026-12-22: 7,024
dollar and 7,020 euro rates, read from the 200th on (1999-10-20). Each day in a trend and each day
with a test is one occurrence, judged by ADR-0094's `edgeOf`, unchanged, one sample per pair,
against the days of the same pair: an up trend and a support test are expected to rise, a down trend
and a resistance test to fall. The intervals use ADR-0094's critical value for 30 comparisons; there
are 24 here. Run with `bench/exchange-rate-reading.calibration.ts`.

| pair | reading         | rates ahead | occurrences | went its way | ordinary | edge, points | interval, points | average return | ordinary average | verdict       |
| ---- | --------------- | ----------: | ----------: | -----------: | -------: | -----------: | ---------------- | -------------: | ---------------: | ------------- |
| EUR  | up trend        |           5 |        2203 |       51.02% |   49.25% |         1.77 | -3.30 to 6.83    |          0.15% |            0.09% | no difference |
| EUR  | up trend        |          10 |        2198 |       52.55% |   49.98% |         2.57 | -4.84 to 9.98    |          0.27% |            0.19% | no difference |
| EUR  | up trend        |          20 |        2188 |       53.75% |   50.81% |         2.94 | -7.16 to 13.04   |          0.65% |            0.38% | no difference |
| EUR  | down trend      |           5 |        1828 |       51.48% |   50.29% |         1.18 | -4.95 to 7.32    |          0.06% |            0.11% | no difference |
| EUR  | down trend      |          10 |        1828 |       50.27% |   49.43% |         0.85 | -7.66 to 9.35    |          0.13% |            0.23% | no difference |
| EUR  | down trend      |          20 |        1828 |       48.47% |   48.33% |         0.14 | -11.44 to 11.72  |          0.38% |            0.46% | no difference |
| EUR  | support test    |           5 |         375 |       47.73% |   49.45% |        -1.72 | -10.55 to 7.11   |         -0.12% |            0.10% | no difference |
| EUR  | support test    |          10 |         375 |       45.87% |   50.30% |        -4.43 | -13.26 to 4.41   |         -0.26% |            0.21% | no difference |
| EUR  | support test    |          20 |         375 |       45.33% |   51.26% |        -5.93 | -15.05 to 3.19   |         -0.05% |            0.43% | no difference |
| EUR  | resistance test |           5 |         358 |       46.09% |   50.48% |        -4.39 | -12.74 to 3.96   |          0.27% |            0.10% | no difference |
| EUR  | resistance test |          10 |         358 |       46.09% |   49.69% |        -3.60 | -12.71 to 5.50   |          0.40% |            0.21% | no difference |
| EUR  | resistance test |          20 |         358 |       44.97% |   48.72% |        -3.75 | -13.66 to 6.16   |          0.57% |            0.43% | no difference |
| USD  | up trend        |           5 |        2072 |       55.45% |   49.66% |         5.80 | 0.07 to 11.52    |          0.27% |            0.09% | better        |
| USD  | up trend        |          10 |        2067 |       55.06% |   48.91% |         6.15 | -2.15 to 14.44   |          0.49% |            0.18% | no difference |
| USD  | up trend        |          20 |        2057 |       56.93% |   48.94% |         7.99 | -3.10 to 19.08   |          0.99% |            0.37% | no difference |
| USD  | down trend      |           5 |        2199 |       51.61% |   49.78% |         1.83 | -3.63 to 7.30    |          0.04% |            0.11% | no difference |
| USD  | down trend      |          10 |        2199 |       52.34% |   50.37% |         1.97 | -5.41 to 9.36    |          0.05% |            0.22% | no difference |
| USD  | down trend      |          20 |        2199 |       53.43% |   50.09% |         3.34 | -7.11 to 13.80   |          0.13% |            0.45% | no difference |
| USD  | support test    |           5 |         335 |       45.07% |   49.92% |        -4.84 | -13.70 to 4.01   |         -0.03% |            0.10% | no difference |
| USD  | support test    |          10 |         335 |       45.97% |   49.29% |        -3.32 | -11.56 to 4.93   |          0.06% |            0.21% | no difference |
| USD  | support test    |          20 |         335 |       44.18% |   49.48% |        -5.30 | -15.14 to 4.54   |         -0.17% |            0.42% | no difference |
| USD  | resistance test |           5 |         308 |       44.48% |   49.99% |        -5.51 | -14.87 to 3.86   |          0.17% |            0.10% | no difference |
| USD  | resistance test |          10 |         308 |       47.08% |   50.64% |        -3.56 | -13.34 to 6.22   |          0.28% |            0.21% | no difference |
| USD  | resistance test |          20 |         308 |       50.65% |   50.51% |         0.14 | -10.45 to 10.74  |          0.49% |            0.42% | no difference |

**What it says.** No support, resistance or down trend showed an edge that can be told from chance,
on either pair. That is not proof that none exists: pooled over both pairs, tests of a level went
their way about 4 points less often than an ordinary day (4.0, 3.8 and 3.9 at 5, 10 and 20 rates,
standard errors 1.4 to 1.5), a figure looked at after the fact whose intervals still include zero.

Of the 24 comparisons only the dollar's up trend, 5 rates ahead, leaves zero out, by 0.07 points.
The same bench splits it into three stretches, afterwards, with the same `edgeOf`:

| USD up trend | edge at 5 rates | at 10 rates | at 20 rates |
| ------------ | --------------: | ----------: | ----------: |
| 1999 to 2007 |            11.7 |        15.8 |        23.5 |
| 2008 to 2016 |             5.7 |         6.6 |         9.1 |
| 2017 on      |             2.7 |         1.2 |        -0.9 |

Every one of these intervals includes zero, and the edge fades with time.

**More was looked at than the table shows.** An exploratory script came first and made 60
comparisons: the readings above, a 60-rate horizon, crossings of the averages, and levels at both
0.75% and 1.5%. The tolerance was chosen from how much the series moves; both widths were then run,
and neither showed an advantage. Counting 60 comparisons instead of 30 widens the dollar's interval
to start at about -0.3, so that edge does not survive the count.

So the page and the chat say that these lines place the rate and have not been shown to predict it,
and name the one exception as small, short and possibly chance. The words are fixed strings; running
the study again with another answer changes them.

## Considered options

- A candle with four equal prices handed to `indicators` and `chartReadings`: rejected in ADR-0099,
  and still. It would also open ATR, ADX and Donchian, which mean nothing on it.
- RSI, Bollinger bands and the other ADR-0094 figures: one technique at a time, each with its record.
- Storing PTAX from 1999 to measure in production: 14,000 more rows for an answer that changes by one
  point a day. The study can be run again instead.

## Consequences

- ADR-0013 gains `exchangeRateReading` (addendum there). `ENGINE_VERSION` does not move: nothing
  checkpointed or persisted changes shape.
- An instruction and tool change: every cached prefix is written again once, at the release.
