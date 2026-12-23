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
  the return would be a missing split factor).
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

STUDY

## Considered options

- **Return against the Ibovespa.** The usual meaning of "relative strength". Rejected: the index is a few
  large companies, and what was measured is the order among stocks, not the distance to an index. The
  median of the group is shown instead.
- **Rank every asset, ETFs and BDRs included.** Rejected: the evidence, here and abroad, is about stocks.
- **Risk-adjusted momentum, 6-month momentum, or a mix.** Rejected: a choice among variants on the same
  history would be fitted to it.
- **A nightly record of outcomes, as ADR-0096.** Rejected: production holds about three years, where a
  monthly edge this small cannot be told from chance. The study is quoted instead.
- **Computing on request.** Rejected: 25,000 candles a page view.

## Consequences

- ADR-0013 gains `relativeStrength`. `ENGINE_VERSION` does not move.
- A stock whose ticker changed has no history under the new one and is not ranked for a year.
- The nightly report gains `relativeStrength` (ADR-0045).
