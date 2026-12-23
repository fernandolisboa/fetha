---
status: accepted
date: 2026-12-23
---

# An expected price range from recent volatility, with its record (#481, amends 0013)

## Context

The owner wants Fetha to help him judge a chart by calculation. Direction barely repeats: none of
the chart readings did better than an ordinary session (ADR-0096). The size of the moves does. So
the engine answers "how far does this price usually go in the next sessions?", never "which way?".

## Decision

**One new frozen method**, `expectedRange`, over either source of daily prices: one asset of a
market view, or the PTAX rates of a pair. Same rule, same output.

### The rule

- **Volatility** is the exponentially weighted average of the last 100 squared daily log returns,
  mean taken as zero, each return weighing 0.94 of the next one (J.P. Morgan and Reuters,
  _RiskMetrics Technical Document_, 4th ed., 1996: 0.94 for daily data). The window is fixed, so a
  longer view changes nothing (ADR-0048's principle); the weights beyond it add up to 0.2%.
- **The range** `h` sessions ahead is `price x exp(± k x volatility x sqrt(h))`, for `h` of 5, 10
  and 20 and `k` of 1 and 2. It is centred on the last price: over 20 sessions any drift is small
  next to the width, and estimating one would be a forecast of direction.
- **An asset's prices** are closes adjusted for corporate actions, unrounded, by calendar session, as
  in ADR-0094, and nothing is read across a price jump that interrupts. With sessions missing, a
  return covering `n` sessions counts as `n` of them: `volatility² = Σ w r² / Σ w n`, over the
  returns that start and end inside the last 101 sessions, `w` going by the session each ends at.
  Fewer than 80 returns: no range.
- **PTAX** has one rate a business day, so every step between rates is one session.
- No volatility, and so no range, when the prices did not move enough to show at the price's own
  precision.

Not adjusted for dividends: an ex-date drop counts as movement, as it does for the owner's position.

### The record

For every past session with a range and a price exactly `h` sessions later, whether that price ended
inside, computed by the same function. It comes back with the reading, on the same series:
`sessions` tested, how many of them do not overlap (`windows`), and the share inside each range.
Below 10 windows it is null.

**One series' record is mostly noise.** 640 sessions hold 32 separate stretches of 20, so a true 64%
usually shows anywhere from about 52% to 75% (95% of simulated series). It checks the rule on the
series at hand; it does not rank assets by how predictable they are, and copy must not use it that
way.

### The options' side

The IV index (ADR-0054) is what the options of the asset expect over 30 calendar days, about 20
sessions. When its newest point is at most 5 sessions older than the last close, the reading carries
it with the recent volatility **of that same session**, their ratio, and the 20-session range it
implies around the last price. `higher` from a ratio of 1.10, `lower` up to 0.90, else `similar`.
There is none when the reading has no recent volatility, none for PTAX, and none for 5 or 10
sessions: the index is one tenor.

**A higher implied volatility does not mean expensive options.** Measured below: when the options
expected more than the recent movement, more movement usually followed, by nearly as much. With
`higher`, the median implied was 1.21 times the recent volatility and the median realized 1.15 times
it, and in 30% of those sessions there was less movement than the recent; the share of sessions with
the implied above the realized hardly differs between labels (55% to 60%). Copy says that, and never
"caro" or "barato" from this ratio.

| Number                                            | Source                                                                                                                                               |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0.94; zero mean                                   | RiskMetrics 1996                                                                                                                                     |
| 5, 10, 20 sessions                                | the horizons ADR-0094 measures over                                                                                                                  |
| 1 and 2 deviations; 252 sessions a year           | convention                                                                                                                                           |
| 100 returns; 80 at least; 10 windows; 5 sessions; | **project defaults**                                                                                                                                 |
| 1.10 and 0.90                                     | **project default**, set after an exploratory look at the same options binned at 0.9, 1 and 1.1; the pattern is gradual and does not hinge on either |

## What it has shown

`src/bench/expected-range.calibration.ts`, computed with the engine's own functions. **PTAX**: Bacen
SGS 1 (7,024 USD/BRL rates) and 21619 (7,020 EUR/BRL rates), 1999-01-04 to 2026-12-22. **Assets**:
B3 COTAHIST daily closes, 2,726 sessions from 2016-01-04 to 2026-12-22, adjusted by factors read off
COTAHIST itself: a changed distribution number with an open at 70% or less, or 1/70% or more, of the
previous close; or every strike of the options already listed rescaled by one ratio of 0.92 or less,
or by the 1/1.05 of a 5% bonus. The strikes were read only for the 20 underlyings of the options
sample, so a bonus under 30% on any other asset is still read as a move. A session of year Y counts
for the tickers most traded over the 21 sessions before that year, 99 a year with the index row left
out (200 tickers in all, 198 with a session tested, years 2017 to 2026). **Options**: COTAHIST
option series with 5 or more trades within 8% of the close and expiries 5 to 66 business days ahead,
from 2018-01-02, with the Selic as the rate, on the 20 underlyings with the most sessions of traded
options over the whole of 2018 to 2026, so the sample carries hindsight; 35,789 IV index points,
35,284 of them with a range and 20 later sessions, the last on 2026-11-24. "Inside 1" and "Inside 2"
are the shares of sessions whose later price ended within 1 and 2 deviations.

PTAX, share of sessions whose later rate ended inside

| Pair    | Period     | Sessions ahead | Sessions | Inside 1 | Inside 2 |
| ------- | ---------- | -------------- | -------- | -------- | -------- |
| USD/BRL | all years  | 5              | 6939     | 66.1%    | 92.1%    |
| USD/BRL | all years  | 10             | 6934     | 65.3%    | 91.4%    |
| USD/BRL | all years  | 20             | 6924     | 63.8%    | 89.6%    |
| USD/BRL | since 2017 | 5              | 2497     | 66.0%    | 92.8%    |
| USD/BRL | since 2017 | 10             | 2492     | 65.5%    | 92.5%    |
| USD/BRL | since 2017 | 20             | 2482     | 65.5%    | 92.3%    |
| EUR/BRL | all years  | 5              | 6935     | 68.4%    | 93.0%    |
| EUR/BRL | all years  | 10             | 6930     | 68.1%    | 93.0%    |
| EUR/BRL | all years  | 20             | 6920     | 66.3%    | 92.6%    |
| EUR/BRL | since 2017 | 5              | 2495     | 69.7%    | 92.8%    |
| EUR/BRL | since 2017 | 10             | 2490     | 68.6%    | 93.4%    |
| EUR/BRL | since 2017 | 20             | 2480     | 68.9%    | 92.8%    |

PTAX, lowest and highest calendar year, 20 sessions

| Pair    | Period     | Lowest year, 1 | Highest year, 1 | Lowest year, 2 | Highest year, 2 |
| ------- | ---------- | -------------- | --------------- | -------------- | --------------- |
| USD/BRL | all years  | 44.4% (2001)   | 78.7% (2006)    | 75.5% (2002)   | 99.2% (2023)    |
| USD/BRL | since 2017 | 52.8% (2018)   | 77.1% (2023)    | 81.3% (2020)   | 99.2% (2023)    |
| EUR/BRL | all years  | 46.6% (2005)   | 88.0% (2023)    | 78.3% (2002)   | 100.0% (2023)   |
| EUR/BRL | since 2017 | 57.2% (2020)   | 88.0% (2023)    | 83.1% (2018)   | 100.0% (2023)   |

PTAX, correlation of log recent volatility with log realized volatility of the next 20

| Pair    | Period     | Sessions | Correlation |
| ------- | ---------- | -------- | ----------- |
| USD/BRL | all years  | 6924     | 0.65        |
| USD/BRL | since 2017 | 2482     | 0.51        |
| EUR/BRL | all years  | 6920     | 0.60        |
| EUR/BRL | since 2017 | 2480     | 0.55        |

Assets, share of sessions whose later close ended inside

| Period  | Sessions ahead | Sessions | Inside 1 | Inside 2 |
| ------- | -------------- | -------- | -------- | -------- |
| 2017 on | 5              | 235763   | 70.6%    | 93.8%    |
| 2017 on | 10             | 234963   | 69.3%    | 93.4%    |
| 2017 on | 20             | 233368   | 67.4%    | 92.9%    |
| 2024 on | 5              | 69925    | 70.1%    | 93.2%    |
| 2024 on | 10             | 69330    | 67.2%    | 92.3%    |
| 2024 on | 20             | 68140    | 65.0%    | 91.9%    |

Assets, lowest and highest calendar year, 20 sessions

| Period  | Lowest year, 1 | Highest year, 1 | Lowest year, 2 | Highest year, 2 |
| ------- | -------------- | --------------- | -------------- | --------------- |
| 2017 on | 59.3% (2026)   | 71.9% (2020)    | 87.9% (2026)   | 95.4% (2021)    |

Assets, correlation of log recent volatility with log realized volatility of the next 20

| Period  | Sessions | Correlation |
| ------- | -------- | ----------- |
| 2017 on | 233368   | 0.69        |
| 2024 on | 68140    | 0.70        |

Assets, sessions that ended outside 2 deviations, by side, 2017 on

| Sessions ahead | Above | Below |
| -------------- | ----- | ----- |
| 5              | 3.0%  | 3.2%  |
| 10             | 3.2%  | 3.4%  |
| 20             | 3.3%  | 3.8%  |

Assets, share inside at 20 sessions by ticker, 126 tickers with 640 sessions or more tested

| Deviations | 5th percentile | 50th  | 95th  |
| ---------- | -------------- | ----- | ----- |
| 1          | 62.1%          | 67.6% | 74.5% |
| 2          | 89.4%          | 93.3% | 95.9% |

Options, implied against recent volatility as a forecast of the next 20 sessions

| Period    | Volatility | Sessions | Correlation | QLIKE  | Inside 1 | Inside 2 |
| --------- | ---------- | -------- | ----------- | ------ | -------- | -------- |
| all years | implied    | 35284    | 0.76        | -1.030 | 66.5%    | 93.8%    |
| all years | recent     | 35284    | 0.68        | -0.945 | 65.9%    | 92.4%    |
| 2024 on   | implied    | 13540    | 0.80        | -1.276 | 64.2%    | 92.4%    |
| 2024 on   | recent     | 13540    | 0.70        | -1.133 | 64.1%    | 90.8%    |

Options, share of sessions the implied ended above the realized

| Period    | Share |
| --------- | ----- |
| all years | 58.1% |
| 2024 on   | 52.4% |

Options, by comparison label

| Period    | Label   | Sessions | Distinct dates | Median realized/recent | Median implied/realized | Implied above realized | Median implied/recent | Realized above recent |
| --------- | ------- | -------- | -------------- | ---------------------- | ----------------------- | ---------------------- | --------------------- | --------------------- |
| all years | higher  | 11982    | 1790           | 1.15                   | 1.07                    | 60.0%                  | 1.21                  | 69.9%                 |
| all years | similar | 14708    | 1903           | 0.95                   | 1.06                    | 58.5%                  | 1.00                  | 41.6%                 |
| all years | lower   | 8594     | 1710           | 0.76                   | 1.03                    | 55.0%                  | 0.81                  | 18.7%                 |
| 2024 on   | higher  | 4526     | 672            | 1.20                   | 1.04                    | 55.3%                  | 1.22                  | 73.9%                 |
| 2024 on   | similar | 5313     | 718            | 0.98                   | 1.02                    | 52.6%                  | 1.00                  | 46.9%                 |
| 2024 on   | lower   | 3701     | 666            | 0.77                   | 0.99                    | 48.3%                  | 0.80                  | 21.1%                 |

**What was looked at first.** An exploratory script compared seven volatility estimates (20, 60 and
120 sessions equally weighted, 0.94, 0.97, the whole history, and a mix of 20 and 120) on both
pairs, over all years and since 2017, and six of them on assets in two periods. By QLIKE, all but
the whole history landed within a few points of each other. 0.94 was kept because it is the
published value, not because it won: on assets from 2016 to 2023, slower ones forecast slightly
better, and on PTAX since 2017 the mix of 20 and 120 did too.

## Considered options

- **Equal weights over 20 sessions.** The proposal's first idea. Slightly worse on every PTAX
  comparison by QLIKE, and it jumps when a large move leaves the window.
- **Widening the range until 68% and 95% fall inside.** Rejected: it would fit the past. The record
  says what the two ranges hold.
- **GARCH, or high-low estimators.** Rejected: parameters to estimate per series, or intraday
  extremes PTAX does not have, for a gain a layman would not see.
- **Two methods, one per source.** Rejected: one rule and one output.
- **The implied range as the only one.** Better informed when it exists, but PTAX and most assets have none.

## On the screens and in the chat

1. **Read live, never stored**, like the chart readings: `loadExpectedRange` reads everything the
   ticker has plus its recent IV index points; `readExpectedExchangeRate` reads the stored PTAX. A
   failed read logs and leaves the page without the range. Measured on 2,726 candles and 7,020
   rates, without the database, the two cost about 160 ms and 80 ms of CPU cold, 75 ms and 35 ms
   warm.
2. **Panel "Faixa esperada"** on the asset page, under "Leitura do ativo" (not for a market index),
   and on the exchange-rate page under the chart, its horizons side by side when
   there is room. A horizon carries a date only on an
   asset: PTAX follows Bacen's calendar, not B3's. When the 5-session date is already
   past, the price is old (the asset stopped trading, or the ingestion did): no date and no drawing,
   and the panel and the chat say
   which day the last price is from.
   The pooled figures are of "ativos", since the sample holds ETFs and BDRs.
3. **Chart.** Four lines from the last close through the 5, 10 and 20 sessions the B3 calendar
   holds next, for PTAX too: narrow solid, wide dashed, `--ink` (the greek and
   series tokens collide with the averages or, in every theme, with the accent; the breakout is `--ink` too,
   but lies before the last close and the range after it), only the engine's points.
   They count for the price scale, so they are never cut. No drawing when the calendar holds fewer
   than 20 further sessions, when the last candle is not the reading's session, or on the nominal
   price. The empty future sessions stay on the time axis when the lines are hidden, held by an
   invisible series: without it the view moves when a line is removed.
4. **Chat.** `read_expected_range`, over an asset or USDBRL/EURBRL, last in the tool list, with the
   panel's sentences as facts; `chat@7` says when to use it and what never to conclude from it.

## Consequences

- ADR-0013 gains `expectedRange`. `ENGINE_VERSION` does not move: nothing persisted changes shape.
- The range does not know that earnings or a central bank meeting are due; the options may.
- #479 changes how many sessions have an IV index. The implied side appears more often with it, and
  the study above already picks expiries that traded.
