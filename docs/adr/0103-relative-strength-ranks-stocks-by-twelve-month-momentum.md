---
status: accepted
date: 2026-12-23
---

# Relative strength ranks stocks by twelve-month momentum, with its record (#491, amends 0013, 0045)

## Context

The owner chose twelve-month momentum compared across B3 stocks as the second of three techniques.
Jegadeesh and Titman (1993) found that American stocks which had risen the most in the past year
kept ahead for some months. Studies on Brazil disagree. So the rule below was fixed from the
literature first, and measured on B3 data afterwards.

## Decision

**One new frozen method**, `relativeStrength({ view, tickers, at })`: it ranks the tickers it is given.
Who is compared is the caller's choice, stated below.

### The rule

- **Momentum** is `close 21 sessions ago / close 252 sessions ago - 1`: the last twelve months without
  the latest one, which tended to reverse on American stocks (Jegadeesh 1990). It is the formation NEFIN (USP) uses for
  its Brazilian momentum factor, months t-12 to t-2.
- **Closes** are adjusted for corporate actions and by calendar session, as in ADR-0094. The position
  is the same calendar session for every ticker. A ticker with no candle that session uses its newest one
  before it, at most 5 sessions older.
- **Not ranked**, with the first reason that applies: `no_recent_price` (no candle in the last 6
  sessions), `short_history` (no close at either end of the period), `thin_trading` (a candle on fewer
  than 80% of the 253 sessions), `price_jump` (a jump that interrupts, ADR-0094, between the two closes:
  the return would be a missing split factor; a gap of 5 times or more always interrupts).
- **Rank** 1 is the highest momentum, ranked on the reported six decimals, ties by ticker.
- **Groups** are thirds, as NEFIN's: `floor(n / 3)` strongest, `floor(n / 3)` weakest, the rest in the
  middle. Below 30 ranked tickers there are no groups.

Not adjusted for dividends: stocks that pay a lot rank a little lower than their total return would.

### Who is compared

The 100 most traded companies by close times traded quantity over the 21 sessions ending at the reading,
each by its most traded share or unit (ADR-0087's registry of ON, PN and units; no ETF, BDR or fund).
One per company: PETR3 and PETR4 move together, and counting both would count one company twice.

| Number                                         | Source                                       |
| ---------------------------------------------- | -------------------------------------------- |
| 12 months less the latest one                  | Jegadeesh and Titman 1993; NEFIN methodology |
| 252 and 21 sessions                            | convention                                   |
| thirds; 80% of sessions; one share per company | NEFIN methodology                            |
| 100 companies; 21 sessions of volume           | ADR-0096's set                               |
| 5 sessions; 30 tickers                         | **project defaults**                         |

## What it has shown

**A small edge for a group, almost none for one stock.** Over 21 sessions the strongest third returned
0.37 points more than the average of the ranked stocks and the weakest 0.47 less (t 2.4 and -2.7).
But a stock of the strongest third beat the day's median in 51.4% of the cases, and one of the weakest
in 47.0%: the shift is small against how much stocks differ from each other in a month, so a position
says close to nothing about a single stock.

**It is not steady.** Between 1999 and 2009 it cannot be told from chance, and neither can the strongest
third's edge from 2017 on alone (t 1.5), though its size is about the same. It fails hardest when the
market rebounds: in 2009 the weakest third rose 160% and the strongest 60%, in 2016 103% and 43%.
At 126 sessions nothing can be told from chance over all years.

**NEFIN's factor agrees.** It includes dividends and a wider set of stocks, and is positive over
2001 to 2026 (t 2.1 weighted by value, 3.7 with equal weights). An exploratory monthly version of the rule
above moved with the equally weighted one with a correlation of 0.87.

**What was looked at.** The rule was fixed before any return was computed. The exploratory script then read
it at three horizons and four periods, with 60 and 150 companies, with fifths, with every share class of a
company, with a liquidity floor of R$ 1 million a day since 2006, and starting at each of the 21 possible
sessions: the difference between the strongest and the weakest group stayed between 0.6 and 1.0 points a
month in all of them. None of these replaced the rule.

**Costs.** About 23% of the strongest third changes every 21 sessions, so its average edge over holding all
the stocks disappears at a cost of at most about 0.81% of each trade. That counts only the stocks replaced,
not the trades that bring the ones kept back to equal weights. Taxes are not counted.

Source: `packages/engine/src/bench/relative-strength.calibration.ts` over B3's COTAHIST cash rows of company shares and units, 1998-03-16 to 2026-12-22 (641 tickers, 7,130 sessions, prices per share, delisted ones included), and NEFIN's monthly WML files, 2001-01 to 2026-08. Splits are read from COTAHIST itself: a new distribution number (DISMES) with an opening price at or beyond 0.7 times, or 1/0.7 times, the close before it. Every 21 sessions from 1999-03-25 to 2026-12-08 (328 dates), the 100 companies of the set above were ranked with the engine's own functions, and nine of those dates were checked against `relativeStrength` itself. The return over the next h sessions is that of the adjusted close, the last one at or before each date (a delisted stock keeps its last price), jumps included; a date without h complete sessions is left out of that h. No dividends and no costs. A t is Newey-West's with lag h/21 - 1. Periods go by the year of the date. All figures are in %, except counts and t.

The data is not in the repository (as for ADR-0102). `cotahist-stocks.json` is built from B3's yearly
COTAHIST files, 1997 to 2026 (no row before 1998-03-16 passes: tickers had another form until then):

- **Rows**: record type 01, market 010, BDI 02, 05, 06, 07, 08, 09 or 11, specification ON, PN or UN,
  ticker `[A-Z][A-Z0-9]{3}([3-8]|11)`, a unit (UN) only with the suffix 11, close above 0; one row per
  ticker and date.
- **Prices**: the file's integers divided by 100 and by the quotation factor (FATCOT, 0 read as 1),
  written with at most 8 decimals.
- **Factors**: when a ticker's DISMES differs from its previous row's and the ratio of the open to the
  previous close is at most 0.7 or at least 1/0.7, that ratio is the factor (6 decimals), ex-date that day.
- **Universe**: every 21 sessions from the 253rd, the 100 largest sums of VOLTOT over the 21 sessions
  ending there, one per first four characters of the ticker.
- **JSON**: the calibration file's `StocksFile` type, with the candles and factors of the tickers that
  are in some universe.

A. Mean return of each third less that of all ranked, in %

| Period    | h   | Dates | Mean ranked | Strongest - all | t    | Middle - all | t    | Weakest - all | t    | Strongest - weakest | t    |
| --------- | --- | ----- | ----------- | --------------- | ---- | ------------ | ---- | ------------- | ---- | ------------------- | ---- |
| all years | 21  | 327   | 89.0        | 0.37            | 2.4  | 0.10         | 1.0  | -0.47         | -2.7 | 0.84                | 2.7  |
| all years | 63  | 325   | 89.0        | 0.84            | 2.1  | 0.23         | 0.9  | -1.07         | -2.3 | 1.91                | 2.3  |
| all years | 126 | 322   | 89.0        | 1.09            | 1.3  | 0.16         | 0.4  | -1.27         | -1.3 | 2.36                | 1.3  |
| 1998-2009 | 21  | 128   | 81.0        | 0.25            | 0.9  | -0.04        | -0.2 | -0.21         | -0.7 | 0.46                | 0.8  |
| 1998-2009 | 63  | 128   | 81.0        | 0.46            | 0.6  | -0.12        | -0.3 | -0.34         | -0.4 | 0.80                | 0.5  |
| 1998-2009 | 126 | 128   | 81.0        | -0.41           | -0.3 | -0.53        | -0.9 | 0.95          | 0.5  | -1.36               | -0.4 |
| 2010-2016 | 21  | 82    | 94.0        | 0.58            | 2.1  | 0.22         | 1.1  | -0.82         | -2.4 | 1.41                | 2.4  |
| 2010-2016 | 63  | 82    | 94.0        | 1.54            | 2.1  | 0.79         | 1.7  | -2.35         | -2.4 | 3.89                | 2.3  |
| 2010-2016 | 126 | 82    | 94.0        | 2.62            | 1.8  | 1.27         | 1.5  | -3.93         | -1.9 | 6.55                | 1.9  |
| 2017 on   | 21  | 117   | 94.4        | 0.35            | 1.5  | 0.15         | 0.9  | -0.51         | -1.9 | 0.85                | 1.8  |
| 2017 on   | 63  | 115   | 94.3        | 0.76            | 1.4  | 0.20         | 0.5  | -0.97         | -1.8 | 1.73                | 1.7  |
| 2017 on   | 126 | 112   | 94.3        | 1.70            | 1.8  | 0.15         | 0.2  | -1.85         | -2.1 | 3.54                | 2.2  |

B. Share of stock and date pairs that beat the date's median, and of dates the strongest third beat all, in %

| Period    | h   | Strongest | Middle | Weakest | Dates strongest beat all |
| --------- | --- | --------- | ------ | ------- | ------------------------ |
| all years | 21  | 51.4      | 50.7   | 47.0    | 58.4                     |
| all years | 63  | 52.4      | 50.6   | 46.2    | 62.5                     |
| all years | 126 | 52.7      | 51.3   | 45.2    | 64.3                     |
| 1998-2009 | 21  | 50.9      | 49.9   | 48.3    | 53.9                     |
| 1998-2009 | 63  | 51.1      | 49.1   | 49.0    | 57.8                     |
| 1998-2009 | 126 | 49.9      | 50.4   | 48.8    | 52.3                     |
| 2010-2016 | 21  | 53.2      | 51.0   | 45.1    | 63.4                     |
| 2010-2016 | 63  | 54.9      | 51.5   | 42.8    | 72.0                     |
| 2010-2016 | 126 | 56.5      | 52.1   | 40.5    | 80.5                     |
| 2017 on   | 21  | 50.5      | 51.4   | 47.2    | 59.8                     |
| 2017 on   | 63  | 51.9      | 51.3   | 45.9    | 60.9                     |
| 2017 on   | 126 | 52.5      | 51.5   | 45.1    | 66.1                     |

C. Calendar years, 21 sessions compounded, in %

| Year | Dates | Strongest | All   | Weakest |
| ---- | ----- | --------- | ----- | ------- |
| 1999 | 10    | 94.1      | 78.4  | 63.5    |
| 2000 | 11    | 5.6       | 8.8   | 8.4     |
| 2001 | 12    | -8.1      | -8.6  | -8.0    |
| 2002 | 12    | 34.9      | 0.6   | -21.9   |
| 2003 | 12    | 119.7     | 104.1 | 74.0    |
| 2004 | 12    | 38.2      | 21.8  | 11.2    |
| 2005 | 12    | 45.8      | 31.4  | 21.6    |
| 2006 | 11    | 7.3       | 18.1  | 21.1    |
| 2007 | 12    | 15.3      | 11.5  | 6.4     |
| 2008 | 12    | -40.0     | -37.7 | -40.5   |
| 2009 | 12    | 60.0      | 94.9  | 159.9   |
| 2010 | 11    | 12.8      | 8.7   | -0.5    |
| 2011 | 12    | 12.5      | -9.2  | -29.5   |
| 2012 | 12    | 26.8      | 16.7  | 2.8     |
| 2013 | 12    | -13.3     | -19.2 | -28.6   |
| 2014 | 11    | -0.4      | -7.2  | -21.1   |
| 2015 | 12    | -11.0     | -23.2 | -41.4   |
| 2016 | 12    | 42.6      | 61.0  | 102.5   |
| 2017 | 12    | 33.4      | 27.7  | 22.2    |
| 2018 | 11    | 5.1       | 6.1   | 5.4     |
| 2019 | 12    | 54.8      | 41.1  | 33.4    |
| 2020 | 12    | 21.3      | 1.3   | -4.2    |
| 2021 | 12    | -17.9     | -18.5 | -21.3   |
| 2022 | 12    | -4.7      | -14.9 | -39.9   |
| 2023 | 12    | -2.3      | 6.9   | 8.0     |
| 2024 | 12    | -5.9      | -12.9 | -20.1   |
| 2025 | 11    | 9.4       | 13.9  | 11.7    |
| 2026 | 11    | -7.7      | -11.3 | -20.7   |

C. The 6 worst dates of strongest - weakest, 21 sessions, in %

| Date       | Strongest | All   | Weakest | Strongest - weakest |
| ---------- | --------- | ----- | ------- | ------------------- |
| 2009-03-25 | 5.39      | 18.00 | 36.56   | -31.17              |
| 2023-04-26 | 7.03      | 14.30 | 24.17   | -17.13              |
| 2003-03-20 | 1.33      | 9.71  | 16.92   | -15.59              |
| 2016-03-15 | 0.43      | 8.85  | 15.18   | -14.75              |
| 2002-12-13 | 0.53      | 5.77  | 14.20   | -13.66              |
| 2003-08-21 | 11.25     | 16.03 | 24.05   | -12.80              |

D. Turnover of the strongest third and break-even cost, in %

| Period    | Turnover | Strongest - all, h 21 | Break-even cost per trade, one way |
| --------- | -------- | --------------------- | ---------------------------------- |
| all years | 22.8     | 0.37                  | 0.81                               |
| 1998-2009 | 24.1     | 0.25                  | 0.52                               |
| 2010-2016 | 21.7     | 0.58                  | 1.34                               |
| 2017 on   | 22.1     | 0.35                  | 0.78                               |

E. NEFIN WML, in %

| Weighting        | Period    | Months | Mean a month | t   | Months positive |
| ---------------- | --------- | ------ | ------------ | --- | --------------- |
| value weighted   | all years | 308    | 0.81         | 2.1 | 57.8            |
| value weighted   | 2001-2009 | 108    | 0.07         | 0.1 | 52.8            |
| value weighted   | 2010-2016 | 84     | 1.10         | 1.3 | 61.9            |
| value weighted   | 2017 on   | 116    | 1.29         | 2.5 | 59.5            |
| equally weighted | all years | 308    | 1.18         | 3.7 | 63.0            |
| equally weighted | 2001-2009 | 108    | 0.66         | 1.0 | 53.7            |
| equally weighted | 2010-2016 | 84     | 1.65         | 2.6 | 64.3            |
| equally weighted | 2017 on   | 116    | 1.33         | 3.2 | 70.7            |

F. Share of dates x tickers not ranked, by reason, in %

| Period    | Dates x tickers | no_recent_price | short_history | thin_trading | price_jump | All not ranked |
| --------- | --------------- | --------------- | ------------- | ------------ | ---------- | -------------- |
| all years | 32800           | 0.37            | 8.04          | 2.25         | 0.27       | 10.93          |
| 1998-2009 | 12800           | 0.73            | 12.21         | 5.59         | 0.49       | 19.02          |
| 2010-2016 | 8200            | 0.16            | 5.54          | 0.16         | 0.10       | 5.95           |
| 2017 on   | 11800           | 0.14            | 5.25          | 0.08         | 0.14       | 5.60           |

## On the screens and in the chat

- A `relative-strength` module (depends on `market-data`, on `shell` for its panels and on `auth` for the
  e2e seed) owns the step, the table
  `relative_strength_rankings` (shared reference data: the newest session's reading only, moving
  forward only), the reader, the sentences and the two panels. The nightly step runs after the
  fundamentals snapshot and reads the newest session again on every run, so a split factor corrected during
  the night is picked up by a rerun.
- "Força relativa" is a tab of the start page, labelled Watchlist (the thirds, who is out and why, how it is calculated) and a
  side panel of the asset page (the stock's place, or why it has none). Both quote the record above
  at 21 sessions, from constants in one file, and colour no third as good or bad. The technique's text in
  Aprender is the second place that quotes the record, tied to those constants by a test.
- The chat reads it with `read_relative_strength`, and `chat@8` has the model say that the edge is a
  group's, nearly a coin toss for one stock, and that it failed in 2009 and 2016.

## Considered options

- **Return against the Ibovespa.** The usual meaning of "relative strength". Rejected: the index is a few
  large companies, and what was measured is the order among stocks, not the distance to an index. The
  median of the group is shown instead.
- **Rank every asset, ETFs and BDRs included.** Rejected: the evidence, here and abroad, is about stocks.
- **Risk-adjusted momentum, 6-month momentum, or a mix.** Rejected: a choice among variants on the same
  history would be fitted to it.
- **A nightly record of outcomes, as ADR-0096.** Rejected: production holds daily prices only since
  August 2026 (since 2024 once #492 is done), and a monthly edge this small needs decades to be told from chance. The study is quoted instead.
- **Computing on request.** Rejected: 25,000 candles a page view.

## Consequences

- ADR-0013 gains `relativeStrength`. `ENGINE_VERSION` does not move.
- A stock whose ticker changed has no history under the new one and is not ranked for a year.
- Until production holds 253 sessions of prices (#492) the ranking is empty and the screens say so.
- The nightly report gains `relativeStrength` (ADR-0045).
