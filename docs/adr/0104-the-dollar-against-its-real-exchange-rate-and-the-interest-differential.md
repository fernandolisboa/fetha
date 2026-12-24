---
status: accepted
date: 2026-12-23
---

# The dollar against its real exchange rate and the interest differential, with its record (#498, amends 0007, 0013, 0017, 0061, 0099)

## Context

The owner asks whether the dollar is expensive. A nominal rate cannot say: R$ 5,66 today and R$ 3,96 in October 2002 are not the same money. The professional answer takes the inflation of both countries out
and compares the result with its own past, next to what the two interest rates pay. It is the third of
three techniques he chose. The real exchange rate, the start in January 1999 and the thirds were set before measuring; the second comparison, over 120 months, was chosen after the exploration described below, which found no period better than another.

## Decision

**One new frozen method**, `exchangeRateValuation({ rates, realIndex, interest, at })`, for the dollar only.

### The real exchange rate

- **The index is Bacen's**, SGS 11753, monthly: the month's average PTAX times US consumer prices over
  the IPCA. Recomputed from SGS 1, the BLS's CPI-U (not seasonally adjusted) and SGS 433, it matches to
  0.1% in every June from 1995 to 2026 but 2020 (0.3%), so Fetha reads one series instead of three.
- **In reais anyone can read.** Month `m` is worth `index_m x (average PTAX of k) / index_k`, `k` being
  the newest month of the index: what the dollar of month `m` cost in the money of month `k`, both
  inflations counted. Today's PTAX is compared with those values as it is.
- **The index lags** about three months (September was the newest on 2026-12-23), and the inflation since `k` is not in the
  comparison. As Brazil's usually runs higher, today reads a little too expensive: 0.85% on average with three months of lag,
  1.73% with six, about 2% at the turn of the year, 7.3% at worst with three (January 2003). Beyond 6 months of lag there is no reading.
- **Compared with every month since January 1999**, when the real began to float: before it the rate was held
  by policy. The last 120 months are read too, and shown beside it, because the answer depends on the period
  chosen and the reader must see when the two disagree.
- **The verdict is by thirds** of those months: expensive when today is above at least two thirds of them,
  cheap when above at most one third, else in the middle. It says where the dollar is, not where it goes.

### The interest differential

How much the dollar must rise in 12 months to pay what the CDI pays: `(1 + CDI) / (1 + EFFR) - 1` for
dollars invested at the US overnight rate, and the CDI itself for idle ones. The EFFR is a simple rate over 360 days, compounded
over 365. No tax, fee or spread. It is arithmetic on today's rates, not a forecast.

### Data

`exchange_rate_context`, shared reference data with no `user_id`: Bacen's whole index, read again every
night because it can be revised, and the newest EFFR from the New York Fed's public API. The source runs after
`ptax`, off the critical path. The New York Fed's terms allow use and redistribution with a notice, which
the panel carries. The CDI is the one already stored. A PTAX more than 15 days old gives no reading, and an interest rate that old no break-even.

| Number                                                            | Source                              |
| ----------------------------------------------------------------- | ----------------------------------- |
| January 1999                                                      | the real floats since then          |
| 12 months                                                         | convention for a rate quoted a year |
| thirds                                                            | the same split as ADR-0103          |
| 120 months; 60 at least; 6 months; 15 rates in the month; 15 days | **project defaults**                |

## What it has shown

`src/bench/exchange-rate-valuation.calibration.ts` with the engine's own functions: SGS 1 to 2026-12-23,
SGS 11753 to 2026-09, SGS 1178 (effective Selic, standing for the CDI) and the Fed's DFF. At every month end the
index is cut to the months at least 3 months old. The first reading is March 2004, the first with 60 months behind it.
The index is today's version, not the one published then.

**Expensive has not meant about to fall.** Share of months after which the PTAX was higher, and its mean log change:

| months ahead | expensive       | middle          | cheap            | all              |
| ------------ | --------------- | --------------- | ---------------- | ---------------- |
| 3            | 45%, 0.2% (100) | 60%, 2.5% (62)  | 43%, 0.0% (108)  | 47%, 0.7% (270)  |
| 6            | 46%, 0.0% (98)  | 62%, 4.7% (61)  | 43%, 0.4% (108)  | 48%, 1.3% (267)  |
| 12           | 43%, 0.4% (94)  | 69%, 8.4% (59)  | 47%, 1.7% (108)  | 51%, 2.8% (261)  |
| 24           | 50%, 2.6% (82)  | 81%, 17.5% (59) | 61%, 4.9% (108)  | 62%, 7.1% (249)  |
| 36           | 64%, 4.0% (70)  | 86%, 22.2% (59) | 57%, 11.8% (108) | 67%, 12.1% (237) |

Months in brackets; they overlap, and at 12 months they hold about 22 separate windows, at 36 about 7. The slope of the later change
on the distance from the average is negative at every horizon, as theory expects, and never tells itself
from chance (circular shifts, p 0.79 to 0.86). The middle looks best, which no theory predicts: with so few windows it is
two or three episodes, 2014 and 2018 among them.

**Expensive can last.** The dollar has read expensive at 85 of the 88 month ends from August 2019 to November 2026.

**The dollar beat the CDI in 38% of the 323 twelve-month periods** that began at month ends from January 1999
to November 2025, with the dollars invested at the US rate, and in 35% with them idle. The wins come in blocks (2000 to 2001, 2011
to 2014, 2017 to 2019), as they do in crises, which is what a hedge is held for. The differential itself did not tell the later change of the PTAX
from chance either (p 0.15 to 0.37).

**What was looked at first.** Exploratory scripts, kept out of the repository and so not reproduced by the bench, checked the index against its three sources and tried five comparison periods (since 1999, since July 1994, since
1988, the last 120 and the last 180 months) at five horizons, for the PTAX and for the dollar's return over the
CDI: 50 slopes, none distinguishable from chance (p 0.31 to 0.93). With the longer periods the slopes steepen and the dollar
rises more often after cheap than after expensive months at 24 and 36 months, the direction theory expects, on 2 to 4 separate windows of cheap months. High differentials
were followed by a worse dollar against the CDI (p about 0.04 at 12 months), but that return contains the
differential, so this is mostly arithmetic. Forecasts by reversion to the average, fitted only on the past and with the average since 1988, missed by more than guessing no
change at 12, 24 and 36 months (13%, 29% and 49% larger errors).

This agrees with the literature: deviations from purchasing power fade over years (Frankel and Rose 1996,
about four years to halve), and few models beat the guess of no change (Meese and Rogoff 1983 and 1985; Rossi 2013). Real
exchange rates do help to rank many currencies against each other (Menkhoff and others 2017), which is another question.

## On the screen and in the chat

- The panel "O dólar está caro?" sits under the chart of the dollar's page: the verdict, the two comparisons, the history at the prices of the index's month, labelled as corrected so that no one takes it for the quotes of the time, the break-even and the record in fixed words. The euro's page is unchanged.
- The chat reads the same facts in `read_exchange_rate` for USDBRL, and `chat@9` has the model say that expensive is not a forecast.
- Never "vai cair", never buy or sell because of the verdict, and the average is never called a fair price.

## Considered options

- **Effective exchange rate** (a basket of currencies, SGS 11752). Better for trade; the owner's question is about the dollar he can buy.
- **A fair value from fundamentals** (productivity, terms of trade, net foreign assets). Parameters to estimate and more data, for a number that would
  look more certain than it is.
- **US prices and the IPCA stored apart**, to carry the index to the current month. Two more series to remove an error of about 1%.
- **FRED** for the US rate. It republishes the New York Fed's figure under its own terms.
- **One comparison period.** Rejected: since 1999 and the last ten years can disagree, and hiding it would sell certainty.

## Consequences

- ADR-0013 gains `exchangeRateValuation` (addendum there). `ENGINE_VERSION` does not move.
- An instruction and tool change: every cached prefix is written again once, at the release.
- A second currency needs its own Bacen index (11772 for the euro) and its own overnight rate.
