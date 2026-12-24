---
status: accepted
date: 2026-12-23
---

# The chat on an exchange rate, over the PTAX series (#463, amends 0095, 0097)

## Context

The owner opened the USD/BRL page on 2026-12-22 to use the chat and found no button: ADR-0095 and
ADR-0097 cover assets, options and operations. The exchange-rate pages (ADR-0061) show Bacen's PTAX
selling rate, one figure a day, published around 1pm on Bacen's own calendar. It is a reference rate:
no high, low or volume, and not a market close. Every chat tool reads B3 tickers and speaks of
sessions and closes.

## Decision

1. **One more subject, named by its pair.** `exchange_rate`, with the pair ("USDBRL") where an asset
   has its ticker, for every pair `/cambio/[pair]` serves. A pair with no stored rate is unknown.

2. **One more tool, in every conversation.** `read_exchange_rate` gives the latest PTAX and, over a
   period, the change, the highest and lowest daily rate and sampled rates. It is appended to the
   closed list, so an asset or option conversation may read it too ("o dólar ajudou PETR4?"), and the
   cached prefix stays the same for every subject (ADR-0095 section 12). The prompt forbids stating
   a cause from two series that moved together.

3. **Periods are the investor's calendar, or a count.** This month, last month and this year, by
   today's date in São Paulo, or the last 20, 60, 120 or 250 rates. A calendar change counts from the
   last PTAX before the period, as a monthly return is usually quoted, and the facts name that
   starting point; a count starts at its first rate, like the price history it is compared with. A
   month with no PTAX yet is an error, never last month's figures under this month's name; for the
   same reason the facts name the month or year itself ("dezembro de 2026"), since they are replayed
   to questions asked after it turned. When a highest or lowest rate repeats, the earliest date is
   given.

4. **PTAX is never called a close.** The facts say what it is, the prompt forbids the word, and the
   app prints "PTAX de" with its date under the reply where a ticker gets "pregão de".

5. **Facts expire on the rate too.** ADR-0095 section 6 compares the stock market's newest close,
   which can stand still while a newer or revised PTAX arrives. A conversation on a pair keeps the
   newest rate as its subject state (ADR-0097 section 1), so its facts are left out once that
   changes. In a conversation on another subject a newer PTAX alone expires nothing; as for any read
   (ADR-0095 section 6), a PTAX dated before the newest close leaves out the facts of its exchange.

6. **The terms do not change.** The provider receives nothing new about the user: the question, as
   before, and a public rate. The terms still name only the asset, option and operation pages; that
   sentence is updated with the next version, not by asking everyone to accept again for it.

## Considered options

- Moving averages and RSI over PTAX: they need closes only, but the engine takes candles, and a
  candle made of one reference rate would lend a fixing the look of a traded price. Left out.
- A pair as an `asset`: no migration, but every asset tool would refuse it and the asset questions
  (options, news) make no sense on it.
- Counting a month from its first PTAX: loses the move of the first day.

## Consequences

- An instruction and tool change: every cached prefix is written again once, at the release.
- While the PTAX of the newest session is missing, a follow-up reads it again instead of reusing
  facts.
- The end-to-end run ingests no PTAX, so this subject is covered by unit and integration tests, not
  by a browser test.

## Amendment (2026-12-23, ADR-0101)

Moving averages, left out above, are read over the published rates, never over a candle:
`read_exchange_rate` also gives the latest rate's averages, trend, supports and resistances with
their record. See docs/adr/0101.

## Amendment (2026-12-23, ADR-0104)

For USDBRL, `read_exchange_rate` also says whether the dollar is expensive against its own past and how much it must
rise in 12 months to tie with the CDI, with their record. See docs/adr/0104.
