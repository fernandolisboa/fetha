---
status: accepted
date: 2026-12-02
---

# Forex data is fetched on demand with each user's own provider key (#412, amends 0007, 0068)

## Context

The forex study module (epic #411) needs currency candles, and from a provider that publishes
them, each pair's trading rules (pip, minimum size, margin, financing). Two free sources fit:
Twelve Data's Basic plan (an API key; 8 credits a minute, 800 a day, one credit per symbol per
request; licensed for "internal non-display usage") and OANDA's v20 REST API (a personal token
from a demo or live account; bid/ask candles and per-instrument specs). Both licenses are
personal, Fetha is multi-user by design (CLAUDE.md), and the owner wants no nightly job: data is
fetched when the user asks for it.

Checked on 2026-12-02 against the live APIs and their docs: Twelve Data's forex timestamps
default to the exchange zone (Australia/Sydney for forex), its `timezone` parameter does not apply
to `1day` and longer bars, and a `1day` EUR/USD bar is cut at the exchange's midnight, not at
17:00 New York. OANDA's `count` and Twelve Data's `outputsize` both cap a request at 5000 bars.
Twelve Data's `/api_usage` endpoint costs one credit; its `/batch` endpoint charges the sum of its
requests, so batching saves no credit.

## Decision

1. **Per-user keys, encrypted like the Anthropic key (ADR-0068).** New user-scoped
   `forex_settings` row: the user's pair list, a Twelve Data key, an OANDA token and its
   environment (`practice` or `live`). Keys are sealed with AES-256-GCM under a key derived from
   `BETTER_AUTH_SECRET` by HKDF-SHA256, with their own salt and info string (a forex key never
   opens as an Anthropic key) and an AAD of `user id : provider` (a ciphertext moved to another
   user or the other provider's column fails closed). The cipher moves to `src/lib/secret-box.ts`,
   shared with `ai-models`, whose existing salt and info are kept so stored keys still open.
   Saving checks the key with one live call (Twelve Data `/api_usage`, OANDA `/v3/accounts`) and
   stores nothing on a refusal. No page, client component, log or export ever receives more than
   `{ configured, last4, updatedAt, readable }`.
2. **One source at a time, chosen by which key is saved.** OANDA when its token is saved (it
   quotes both sides and may be charted), Twelve Data otherwise. With neither, the module is off
   and no outbound request is made. A saved key that no longer opens is reported, never silently
   replaced by the other provider.
3. **The owner's reading of the Twelve Data license: option (a), decided 2026-11-27 on #412.**
   Twelve Data's free data feeds computations only (signals, levels, sizes). Candle charts draw
   only OANDA data: `getMyForexChartBars` answers null for any other source, and it is the only
   entry point a chart may read; `getMyForexBars` is for computations. Without an OANDA token there is no candle chart.
4. **Hourly bars only, aggregated on read.** Each provider is asked for closed hourly bars
   (`interval=1h&timezone=UTC`, `granularity=H1&price=MBA`); a bar still forming, or opening while
   the market is closed, is dropped. 240m and D1 bars are built from them on read, aligned to the
   forex day (sessions end at 17:00 New York, 240m bars open at 17, 21, 01, 05, 09 and 13), with
   neither end of the series a partial bar. This one rule sidesteps both providers' own daily
   cuts. Each bar carries its session date and close instant, the fields the engine's `Candle`
   takes. `forex/forex-calendar.ts` answers from the engine's `forexCalendar` (#413, ADR-0088,
   on `main` since #423); the pair and timeframe types in `forex/forex-types.ts` come from
   `@fetha/contracts`, which keeps only the provider- and storage-specific shapes app-local. A
   bar is kept only when its opening and closing hours are both cached, so a gap never yields a
   bar with a wrong open or close.
5. **On demand, within the quota.** No cron. A refresh skips pairs already holding the newest
   closed hourly bar (all of them over the weekend), asks the stalest first, a full 5000-bar page
   for a pair never fetched and only the missing hours otherwise, and never plans more Twelve Data
   credits than are left this minute and today (midnight UTC). Credits are booked in
   `forex_provider_calls` before any request goes out, under a per-user advisory lock, so two
   refreshes at once cannot spend the same credits; the rest of the pairs are reported as
   deferred to the next minute. A provider's 429 also reads as deferred. Errors and limits are
   typed results, never thrown.
6. **The cache is the user's own.** `forex_candles` (hourly, mid OHLC, bid/ask OHLC and tick
   volume when OANDA), `forex_instrument_specs` (OANDA only, refreshed daily or when a pair is added; `pipSize`
   from `10^pipLocation`, margin rate, signed annual financing rates with OANDA's days charged per
   weekday), `forex_provider_calls` (two days kept). Hourly bars older than 730 days are pruned on
   each refresh. Removing a key deletes everything fetched with it, removing a pair its bars and
   rules; deleting the account cascades.
   The tables are unpartitioned: a user's cache is at most a few hundred thousand rows.
7. **The data export says what is cached, not the prices.** Cached bars are the provider's market
   data licensed to the key, not the user's personal data: the export carries, per source and pair,
   the bar count and first/last bar, plus the settings (key status only), the specs and the credit
   log.
8. **OANDA's account id is not stored.** The specs endpoint needs it; it is looked up with the
   token on each call instead.

## Consequences

- The module's screen (#415) reads through `getMyForexBars` for computations and
  `getMyForexChartBars` for a chart, and maps specs to the engine's `ForexInstrument` there
  (`marginRate` as `{ kind: "rate" }`, financing as `{ kind: "annual_rate" }`, days charged as
  rollover nights).
- A first refresh with Twelve Data fetches 8 default pairs in one minute; a ninth waits a minute.
  Credits the user spends with the same key outside Fetha are invisible here and surface as a
  provider 429 (deferred).
- The privacy policy names both optional keys and what goes to each provider (the key and the
  pairs, nothing about the user); terms version `2026-12-02.1`.
- Rotating `BETTER_AUTH_SECRET` makes stored forex keys unreadable, as for the Anthropic key.
- History deeper than one 5000-bar page (about ten months) accrues only as the user keeps
  refreshing; a backfill for long backtests (#414) is a later decision.

## Considered options

- One app-level key with a shared cache: both licenses are personal and per key; serving one
  key's data to other users is redistribution.
- Twelve Data's own `1day`/`4h` bars: cut at the exchange's midnight, not 17:00 New York, and
  three credits per pair instead of one.
- Twelve Data and OANDA side by side, mixing sources per pair: two prices for the same pair, and
  the chart would show bars the computations did not use.
- A nightly job: the owner asked for on-demand only; nothing polls while the module is closed.

## Amendment 2026-12-03: backfill, forward catch-up and the history restart (#415, ADR-0090 section 4)

ADR-0090 part 1 changes the planner and the cache rules of items 5 and 6; the rest stands.

- **Requests.** `ForexDataProvider.hourlyBars` takes `{ kind: "newest"; count }` or
  `{ kind: "range"; from; to }` (Twelve Data `start_date`/`end_date` in UTC, OANDA `from`/`to`).
  Twelve Data's code-400 "No data is available on the specified dates" is read as no bar
  (unverified live).
- **Plan.** Forward requests first, stalest first, as in item 5; then at most one backfill page
  per pair per sync (a window of at most 290 days ending at the pair's oldest cached hour, clamped
  to the 730-day cap), least history first, within the credits left. A pair is complete in three
  requests over three syncs, on either provider. A pair more than one page behind is caught up
  forward in range windows from its newest cached hour instead of asking the newest page and
  leaving a hole; a pair whose newest hour is past the cap is fetched as new.
- **Backfill state.** New user-scoped `forex_backfill_state` (`user_id, source, pair`,
  `exhausted_before`, `checked_at`): a backfill page with no bar strictly older than its window's
  end marks the pair exhausted. Any save of a key clears that source's state, as do removing the
  key or the pair; it is in the data export.
- **What leaves the cache.** Item 6's list (the 730-day prune, removing the key or the pair)
  gains the history restart: a forward window whose answer has no hour within 96 hours of its
  start deletes the pair's older hours and its backfill state, stores the answer and reports
  `history_restarted`.
- **The report.** A 429 still reads as deferred; each pair reports `deferred` (`quota_minute`,
  `quota_day`, `provider_rate_limited`, `history_restarted`) and `history: { months, complete }`,
  and the result carries `retryAfterSeconds` (60 after the minute quota or a provider 429).
- Consequence "a backfill for long backtests (#414) is a later decision" is closed by ADR-0090.
