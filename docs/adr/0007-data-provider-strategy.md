---
status: accepted
date: 2026-09-02
---

# Data providers: public B3 and Bacen files as the shared backbone, a paid intraday tier per user

Reference data (daily candles for stocks and ETFs, option series, daily option prices, corporate
action factors, CDI/Selic/IPCA, the trading calendar) comes from public, licensed-for-personal-use
sources ingested by the daily job: B3 COTAHIST and the B3 instruments registry, Bacen SGS and the
ANBIMA holiday file. It is shared by all users and read-only. Live quotes, the live chain and
intraday candles come from a paid provider through the same `MarketDataProvider` interface,
with a token each user supplies in their settings; the first adapter is brapi.dev Pro (intraday
candles from 1 minute to 1 hour, options chain, ~5-minute refresh, R$ 116,66/month at the time of
writing). Data fetched with a user's token is cached for that user only, so licensing stays
per subscriber. Without a token the app works on reference data alone. Greeks and implied
volatility are always computed by the engine from prices; they are never bought.

## Amendment (2026-09-09, ADR-0017)

`MarketDataProvider` is the **per-user intraday** seam only: live quotes, the live chain and
intraday candles, fetched with a token each user supplies, behind one interface because it has (or
is expected to gain) more than one implementation (brapi.dev today, OpLab a candidate second
adapter). The four reference-data sources (COTAHIST, the B3 instruments registry, Bacen SGS, the
ANBIMA calendar) are **not** behind that interface: each is a fetch-and-parse function private to
the `market-data` module (`adapters/<source>/fetch.ts` + `parser.ts`), called directly by the
nightly ingestion job. None of them takes a per-user token, none has a second implementation to
justify an interface, and ADR-0006's "deep modules, thin interfaces" principle argues against one
here. ADR-0017 records their operational detail (parsing, partitioning, retries, freshness).

## Amendment (2026-10-13, #305, ADR-0061)

USD/BRL and EUR/BRL PTAX (Bacen's own daily fixing, SGS series 1 and 21619) join the reference-data
sources: shared, read-only, ingested nightly by a new `ptax` source alongside `sgs`, not behind
`MarketDataProvider` either. ADR-0061 records the full decision.

## Considered options

- OpLab as the intraday adapter: real-time quotes and chain with greeks, but no intraday
  candles, more expensive (R$ 185/month) and personal-use terms; remains a candidate second
  adapter.
- brapi as the backbone: the free plan covers four tickers and the chain is paid; the public B3
  files cover the same history for free and are the source of truth.
- One app-level provider key with a shared cache: simpler and cheaper for many users, but the
  provider's terms on serving cached data to third parties are not published; revisit if the
  user base grows beyond family and friends.
- Scraping broker or B3 web pages: excluded by the terms-of-service rule.

## Addendum: the CVM is a third public publisher (2026-10-13, #309, ADR-0060)

Besides B3 and Bacen, the reference backbone now reads the CVM's open data (ODbL): listed
companies' filings and the FCA's ticker-to-CNPJ table, fetched and parsed by `market-data` like the
other reference sources, not behind `MarketDataProvider`.

## Addendum: GDELT and a news-provider seam (2026-10-13, #310, ADR-0065)

Sentiment adds two news sources outside `MarketDataProvider`, both read by the `sentiment` module:
GDELT's DOC 2.0 API (free, no key, news tone per company) and a `NewsSentimentProvider` interface
for paid news feeds, selected by which key is set (Marketaux first, Economatica later). Neither is
scraped.

## Amendment (2026-10-13, #307, ADR-0062): B3's public JSON data services, narrowed

"Scraping broker or B3 web pages" above excluded HTML-page scraping and intraday displays, not
B3's own public JSON data services. That exclusion is narrowed: B3's index statistics service
(`sistemaswebb3-listados.b3.com.br/indexStatisticsProxy`) may be read for end-of-day and
historical values only — one request per index and calendar year, from the nightly job alone,
never while the app is in use, never for an intraday value — on the same footing as COTAHIST: a
public B3 data service under its Market Data policy v3.0.4 §7.9/7.10 (end-of-day and historical
data redistributed free, no prior authorisation), not its paid index-services tier (§7.3,
real-time/delayed intraday display, which this never does). HTML pages and intraday endpoints
stay excluded. ADR-0062 records the full decision (the daily Ibovespa level, source `indexes`).

## Amendment (2026-12-02, #412, ADR-0084): forex through each user's own key

Forex candles and instrument rules come from Twelve Data (free Basic plan) and, optionally, OANDA,
each with a key the user saves in Configurações, encrypted at rest. The `ForexDataProvider`
interface in the `forex` module is this seam's forex side: one adapter per provider, data cached
in the user's own space, fetched on demand only. Twelve Data's free data feeds computations only;
candle charts draw OANDA data alone. ADR-0084 records the full decision.

## Amendment (2026-12-03, #410, ADR-0091): B3's listed-company service for proventos

B3's listed-company service (`sistemaswebb3-listados.b3.com.br/listedCompaniesProxy`, call
`GetListedSupplementCompany`) joins the index service as a public B3 JSON data service read on
the same footing: cash distributions (dividends, JCP, FII income) per issuer, one request per
issuer per night, from the nightly job alone, source `proventos`. HTML pages and intraday
endpoints stay excluded. ADR-0091 records the full decision.

## Amendment (2026-12-23, #498, ADR-0104): the New York Fed, and Bacen's real dollar index

The effective federal funds rate (EFFR) comes from the New York Fed's public rates API: shared reference
data, no key, read once a night by the nightly job alone and not behind `MarketDataProvider`. Its terms allow use and
redistribution with a notice, which the dollar's page carries. Bacen's SGS adds one series, the
monthly real exchange rate of the dollar (11753).

## Amendment (2026-12-29, #517): GDELT is retired

GDELT's DOC 2.0 API stopped being a source: it practically never answered in production. The
`NewsSentimentProvider` seam and Marketaux are unchanged. See the ADR-0065 addendum of the same
date.
