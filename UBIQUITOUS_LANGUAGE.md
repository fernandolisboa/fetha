# Fetha — Ubiquitous Language

The glossary. Every domain term used in code, tickets and UI copy has one entry: canonical name,
definition, rejected synonyms. Code, schema and copy use the canonical name (English in code,
its pt-BR translation in the UI). When a needed concept is missing here, that is a signal: either
the language is being invented or the glossary has a gap; resolve it in a grilling session, never
silently.

The product's own name is masculine in pt-BR: o Fetha, do Fetha, no Fetha.

### Instruments and market data

**Instrument**:
Anything tradable on B3 that Fetha knows about: a stock, an ETF or a stock or index option.
Identified by its B3 ticker. A market index is not an instrument (below): it is never tradable,
only followed for its daily close.
_Avoid_: asset, paper, security, symbol

**Underlying**:
The stock, ETF or market index an option series is written on.
_Avoid_: base asset, spot

**Market index**:
A benchmark Fetha follows for its daily closing level alone, never traded: today, the Ibovespa
under `IBOV11` (the B3 registry's own join key for index options, ADR-0062), read nightly from
B3's own index service and stored as a close-only candle (`open = high = low = close`,
`tradedQuantity = 0`). Only `indexes` writes it: COTAHIST's own row for the index is ignored, and a
stored row with a traded quantity counts as no level at all. Which tickers are market indexes is a code constant
(`market-data/market-index.ts`), checked at a handful of edges: no stock leg or stock fill may
name one, it never enters an evaluated strategy's universe, a backtest or the radar, and its level
is always shown in points, never `R$`.
_Avoid_: IBOV (B3's own index-service request code, distinct from the registry's `IBOV11`),
Ibovespa (the label), index points as a price

**Company filing**:
A document a listed company delivered to the CVM in one of four categories (material fact,
market notice, shareholder notice, shareholder meeting), identified by its protocol and version
and reached from an instrument through the company's CNPJ (ADR-0060). Shown as "Eventos
recentes" on the asset page; that title is UI copy, not the domain term.
_Avoid_: news, event, announcement

**Company statement**:
The curated lines of one financial statement a listed company delivered to the CVM: a quarterly
ITR or an annual DFP (its form), for one period end and one version (ADR-0083). Consolidated when the company
files one, else individual; its chart is standard, or financial for banks and insurers, which carry
no EBIT or working-capital lines. Amounts are exact reais.
_Avoid_: balance sheet (one part of it), report, filing (that is a company filing)

**Delivery date**:
The day the CVM received one version of a company statement (`DT_RECEB`). The version is visible
to every point-in-time read from that day on, never before; a restatement is a new version with
its own delivery date, and the version it replaces stays visible until then (ADR-0083).
_Avoid_: publication date, reference date (that is the period end)

**Trailing twelve months**:
A company's income over the four quarters ending at its newest visible statement, or the year of
an annual statement when that is the newest; a fiscal year's fourth quarter is its annual
statement minus the nine months of its third quarterly one (ADR-0083). Balance-sheet lines come
from the newest statement.
_Avoid_: LTM, annualized, last year

**Shares outstanding**:
A company's ON or PN shares issued minus those it holds in treasury. For market capitalization the
issued count is the class's listed shares, reduced by the treasury share of the newest company
statement's capital table (ADR-0087). The capital table alone has no unit marker (units or
thousands); the counts inferred from it against earnings per share (ADR-0083) stay stored and are
not what a ranking reads.
_Avoid_: float, free float, shares issued

**Listed shares**:
The number of shares issued for one share class (ON or PN) as B3's instruments registry reports it
on a ticker, in units. Every PN-class ticker of a company carries the same PN total, so classes are
never summed across tickers; a unit's count is a number of units and is never priced as shares
(ADR-0087).
_Avoid_: free float, shares in circulation

**Company sector**:
`financial`, `utility` or `other`, classified from the activity label the company files with the
CVM (ADR-0087). A company whose newest statement uses the financial chart is financial whatever
the label says.
_Avoid_: industry, segment (B3's listing segment is another thing)

**Operating profit (EBIT)**:
A company's trailing-twelve-month result before financial result and taxes, without the
equity-method result: profit of the operations its balance sheet consolidates (ADR-0087).
_Avoid_: EBITDA, operating income as filed (account `3.05` includes the equity-method result)

**Market capitalization** (pt-BR: _valor de mercado_):
Shares outstanding times the class price, summed over a company's ON and PN classes (ADR-0087).
_Avoid_: market value of one ticker, size

**Enterprise value** (pt-BR: _valor da firma_, EV):
Market capitalization plus loans and financing plus non-controlling interests, minus cash and
short-term investments (ADR-0087).
_Avoid_: firm price, total value

**Capital employed** (pt-BR: _capital empregado_):
Net working capital (current assets without cash, minus current liabilities without debt) plus the
operating long-lived assets: PP&E, investment property, intangibles without goodwill and the
long-term part of the operating cycle (ADR-0087).
_Avoid_: invested capital, tangible capital (it includes concession intangibles), equity

**Earnings yield** (pt-BR: _EBIT/EV_):
Operating profit over enterprise value: how much operating profit a real of the whole company
buys. Empty when enterprise value is not positive (ADR-0087).
_Avoid_: dividend yield, P/E (and its inverse)

**Return on capital** (pt-BR: _retorno sobre o capital_, ROC):
Operating profit over capital employed. Empty when capital employed is not positive (ADR-0087).
_Avoid_: ROE, ROIC (a tax-adjusted measure Fetha does not compute)

**Average daily traded value** (pt-BR: _liquidez_):
The average, over the last 42 sessions, of close times traded quantity of a company's most liquid
ticker; a session without a trade counts zero (ADR-0087).
_Avoid_: volume (a quantity), turnover

**Magic Formula** (pt-BR: _Magic Formula_):
Greenblatt's ranking: companies ordered by the sum of their earnings yield rank and their return
on capital rank, financial companies out (ADR-0087). "Valor" and "Qualidade" are the same
companies ordered by one of the two ranks.
_Avoid_: recommendation, score, top picks

**Fundamentals snapshot**:
The nightly reading of every listed company's fundamentals at the newest session's close, the only
thing the ranking screen and the asset page's fundamentals panel read (ADR-0087). Each company has
one status: computed, or the first reason it could not be.
_Avoid_: cache, live fundamentals

**Filing label**:
What the AI says one company filing is about, from closed lists: a topic, a tone for a
shareholder (positive, neutral, negative) and one pt-BR sentence with no figure (ADR-0065). A
filing ends labelled, rejected (the reply broke the contract) or unreadable, and that outcome is
never rewritten.
_Avoid_: sentiment score, rating, AI opinion

**Option series**:
One listed option contract on an underlying: call or put, strike, expiry, exercise style. B3
reuses a ticker across listing cycles (ADR-0017), so a lookup by ticker alone (the Ctrl K search
and the series page, #241) means the cycle still alive today, the nearest expiry first, or the
most recently expired one when none is; the latest registry snapshot breaks a tie. A corporate
action on the underlying (a split, a bonus, a cash dividend) adjusts a series' strike without
changing its ticker or ISIN; the strike's own history is a **strike epoch** — the first instant a
listing cycle is known to have carried a given strike (ADR-0056), so the engine can see the strike
that was actually live at a given instant rather than only the latest one — bounded by what has
been ingested (ADR-0056's trade-offs): a strike never traded and never re-fetched by the registry
before an event has no epoch to recover it from. When a corporate action is recorded for the
underlying, an epoch the backfill dated before that event is not visible until the ex-date's open
(ADR-0056 #272 addendum).
_Avoid_: option contract, series code, option ticker (that is its identifier, not the concept)

**Closing chain**:
The option series of one underlying with their prices at a session's close, laid out by expiry and
strike. On the asset page (#470) it holds only series that traded in the asset's newest session, at
the strike the price row carries, never an earlier price or the registry's strike, which can trail
a corporate action. When the registry itself trails that session, the page says since when.
_Avoid_: option board, grade de opções (in code), live chain (that is the intraday tier)

**Price factor**:
An index option's own quotation unit (index points, e.g. Ibovespa) per real of premium as
stored (B3's registry `PricFctr`; ADR-0063) — absent for every equity option, which is quoted
and priced in reais directly. Spot and strike stay in the series' own quotation unit (points
for an index option, reais for an equity option) regardless; the price factor converts only
where a premium or a model value meets them, never the strike or spot themselves.
_Avoid_: quotation factor (that is COTAHIST's own `FATCOT`, a distinct, row-level lot-grouping
divisor applied to a price field at ingestion, not this series-level field)

**Settlement style**:
How an option series' in-the-money leg settles at expiry: `"physical"` (absent; the underlying
changes hands at the strike, every equity option) or `"cash"` (B3's rule for every index option,
e.g. Ibovespa — there is no underlying to deliver, so the leg settles for its intrinsic value in
cash instead). A series with a price factor other than 1 must be cash-settled; never inferred
from the price factor itself, a separate, registry-sourced fact (ADR-0063).
_Avoid_: settlement (that is the event — `proposeSettlement`, `LegSettlement` — not this
series-level field, named `settlementStyle` precisely to keep the two apart)

**Chain**:
The set of option series listed on one underlying on a given day, with their quotes.
A series is listed on a session when B3's registry of that session, or a later one, carries it and it
was first seen by that session's close. Only the implied volatility index applies this today; the
other readers still include series B3 delisted (ADR-0054, #494).
_Avoid_: option board, grade de opções

**Distance to spot / in, at, out of the money** (pt-BR: _distância_, _dentro / no / fora do
dinheiro_):
Display labels in the builder's series picker and on the option series page. Distance is strike / last close − 1, shown as a
signed percent; a series is at the money when that percent, rounded to two decimals, is under 1%,
otherwise a call above the close (a put below it) is out of the money. The close is the
underlying's latest daily candle, withheld when it trails the calendar by more than one session or
a corporate action falls after it (it would be on the pre-event scale). A preview, not the engine's resolved spot, and unrelated to the `moneyness`
strike-selection kind.
_Avoid_: ATM/ITM/OTM in pt-BR copy

**Candle**:
The open, high, low, close and traded quantity (count of shares or contracts) of an instrument
over one timeframe interval: a trading session (daily) or an intraday interval of 15, 30 or 60
minutes. Stored and exchanged in nominal form; the adjusted form is derived. A forex candle is
the mid price of a currency pair over one forex session, or over a 60- or 240-minute slice of
it, with the tick volume (or zero) in the place of the traded quantity (ADR-0088).
_Avoid_: bar, OHLC, quote history, volume (ambiguous between quantity and financial value)

**Restatement**:
A later version of a daily candle for the same session, published with a later `asOf` (a corrected
COTAHIST file, a late adjustment). A daily candle is identified by `(ticker, session)`: from its own
`asOf` on, the restatement replaces the earlier version in the session's place, and it is never an
evaluation instant of its own (ADR-0055). Intraday candles have none: two bars of one session are
two candles.
_Avoid_: revision, correction, updated candle

**Timeframe**:
The interval a candle, an indicator or a strategy is defined on. The shared vocabulary is `15m`,
`30m`, `60m`, `240m` and `D1`; a B3 strategy definition takes `15m`, `30m`, `60m` and `D1` only,
and `240m` exists for forex candles (ADR-0089). The forex module has its own list, `60m`, `240m`
and `D1` (ADR-0088).
_Avoid_: resolution, interval, period (reserved for the backtest date range)

**Donchian channel** (pt-BR: _Canal de Donchian_):
The highest high and the lowest low of the `N` candles before the current one, the current candle
excluded, so that a close above the upper line can be a breakout. Indicator kinds
`donchian_high` and `donchian_low`, each with a `length`; `null` with fewer than `N` earlier
candles (ADR-0089).
_Avoid_: price channel

**Bollinger bands** (pt-BR: _Bandas de Bollinger_):
A simple moving average of `N` closes, the middle band (`sma(N)`), with the upper and lower bands
`k` population standard deviations of those closes above and below it. Indicator kinds
`bollinger_upper` and `bollinger_lower`, each with a `length` (at least 2) and `deviations`
(ADR-0089).
_Avoid_: BB

**ADX**:
Wilder's average directional index: a 0 to 100 reading of trend strength over `N` candles. It does
not say whether the trend is up or down. Indicator kind `adx`, with a `length` (ADR-0089).
_Avoid_: trend direction (the asset reading's up or down label comes from SMA 50/200, not ADX)

**Reference data**:
Market data shared by all users and read-only to them: daily candles, option series, daily
option prices, corporate-action factors, macro series, the trading calendar and the
implied-volatility index, Bacen's real dollar index and the US overnight rate, ingested from
public B3, Bacen and New York Fed sources or, for the implied-volatility index, computed nightly
from the others (no adapter, ADR-0054), except
corporate-action factors, which come from a reviewed table for the events since January 2024
(ADR-0105) and from the owner's form on `/configuracoes` (#50, ADR-0052); the table is
still read by the engine like every other reference collection (ADR-0013).
_Avoid_: shared data, public data

**Intraday tier**:
Live quotes, chain and intraday candles fetched from a paid provider with a token the user
supplies. Optional per user: without a token Fetha works on reference data only. Data fetched
with a user's token is cached for that user alone.
_Avoid_: real-time feed, premium data, live data

**Trading session**:
One B3 business day according to the trading calendar. A forex session (see Forex) has the
same shape but comes from its own rule, not from the trading calendar.
_Avoid_: trading day, pregão (in code)

**Trading calendar**:
The list of B3 holidays and special sessions (ingested from the ANBIMA holiday file and B3
notices) that determines which days are trading sessions and their hours.
_Avoid_: holiday list, business calendar

**Corporate-action factor**:
The multiplier applied to earlier prices and quantities of an instrument to compensate for a
split, reverse split or bonus, so that a series stays comparable across the event. Loaded once from
a reviewed table for the events since January 2024 (ADR-0105), or entered by the
owner on `/configuracoes` from the company's own public notice, one ticker and ex-date at a time
(#50, ADR-0052); applied by the engine point in time, so a factor is invisible to any computation
dated before its ex-date session open (ADR-0013). A factor of `1` is the owner's own way to
neutralize a mistaken entry (there is no delete) and is kept out of every collection the engine
reads, though the row itself, and its write-time `recorded_at`, stay in storage.
_Avoid_: adjustment ratio, FATCOT (that is the COTAHIST field, not the concept)

**Dividend protection**:
B3 lowers the strike of every listed option on an underlying by each cash distribution (dividend,
JCP), rounded to the cent, on its ex-date, so the payment neither helps nor hurts the option
holder. The engine therefore prices B3 options with dividend yield `q = 0` by design (ADR-0070);
the strike change itself is a strike epoch (ADR-0056).
_Avoid_: dividend adjustment (ambiguous with an adjusted series)

**Adjusted series / nominal series**:
The two forms of an instrument's candle history: nominal keeps the prices as traded and is the
basis for option strikes, prices, fills and settlement; adjusted is derived by the engine from
the nominal series and the corporate-action factors visible at the evaluation instant, and is
the default for charts, indicators and conditions.
_Avoid_: raw series, unadjusted, real prices

**Macro series**:
A reference rate or index published by Bacen and used as risk-free rate or benchmark: CDI, Selic,
IPCA.
_Avoid_: indicator (reserved for technical indicators), rate

**Exchange rate (PTAX)**:
Bacen's own daily fixing for a currency pair against the real (USD/BRL, EUR/BRL), the "venda"
(selling) rate, published around 1pm on Bacen's own business-day calendar — not a B3 trading-
session close and not a macro series (ADR-0061). Shared, read-only reference data like the macro
series, but tracked for its own sake (findable, charted, with an exchange-rate reading of its
own), never as a strategy input, a backtest instrument or an option underlying.
_Avoid_: FX rate, currency quote, dollar price

### Structures and strategies

**Structure**:
A template for a multi-leg options operation: an ordered list of legs described relatively
(buy call at the lower strike, sell call at the higher strike, same expiry), with no ticker,
strikes or dates. Collar, trava de alta com calls, butterfly and box spread are structures. A single stock
purchase is the trivial structure with one stock leg.
_Avoid_: strategy (that is a rule, not a shape), setup, combo, montagem

**Leg template**:
One component of a structure, described relatively: an instrument role (stock, call or put), a
side (buy or sell), a quantity ratio and, for option roles, a strike rank that orders the
structure's strikes ascending (legs sharing a rank share a strike, as in a straddle).
_Avoid_: abstract leg, leg spec

**Leg**:
A leg template instantiated: role, side, a concrete instrument (stock or option series) and a
quantity; with an entry price once it belongs to an operation.
_Avoid_: ponta (in code), position (a leg is not a position)

**Strategy**:
A declarative, versioned decision rule: when to enter, which structure to enter with, how to
size, when to exit or adjust. Strategies are data, backtestable and comparable; they are never
code.
_Avoid_: system, algorithm, playbook, bot

**Strategy version**:
One immutable revision of a strategy definition. Backtests, signals and decisions reference a
version, never a mutable strategy.
_Avoid_: strategy snapshot, revision

**Active strategy**:
A strategy flagged for the nightly evaluation (daily strategies) or catch-up evaluation
(intraday strategies) over the owner's watchlist. The flag lives on the strategy, not one
version: flipping it takes effect the next evaluation using whatever version is latest then, the
same way the editor always edits the latest version.
_Avoid_: enabled strategy, running strategy, live strategy

**Archived strategy**:
A strategy the owner marked out of active use (docs/adr/0043): read-only, deactivated, excluded
from the per-user strategy cap and from sharing, and refused as the target of a new backtest run.
Its versions, runs, signals and decisions stay reachable; unarchiving restores it, re-checked
against the same cap a new strategy would face. Never deleted.
_Avoid_: deleted strategy, disabled strategy (that is the unrelated `active` flag)

**Catalog**:
The shared, read-only library of structures and reference strategies available to every user.
Each entry is a structure with its published source and a default strike and expiry selection;
that default selection is what makes it a reference strategy (docs/adr/0053).
_Avoid_: library, templates

**Recipe**:
A complete, shared, read-only strategy definition (entry, structure, strikes, expiry, sizing,
exits) chosen by the expected move it serves and the IV regime it enters on (ADR-0064). A user
copies one into their own strategies in one click from the asset page; the copy is an ordinary
strategy. The radar and suggestions match recipes, not copies. Shown as "receita".
_Avoid_: template, preset, reference strategy (in B3 that is a catalog entry's default selection;
in forex, see Reference strategy (forex))

**Radar** (pt-BR: _Radar_):
The nightly, shared read of every liquid optionable underlying against the recipes (ADR-0066):
its universe is the underlyings with an IV index point on the session whose options traded on at
least 17 of the last 21 sessions. A recipe "found an entry" on an underlying when its entry
condition held at the close and one unit of its structure resolves to listed series. A match the
engine fully prices for one standard lot becomes a suggestion (ADR-0067). Shown as a tab of the
watchlist page; reference data, never a user's strategy.
_Avoid_: screener, scanner, ranking, suggestion (that is the priced match, its own entry)

**Radar status**:
Why there is no suggestion to show (ADR-0108): not run, not checked, late, nothing found, or
found but not priced. Each names the close it speaks for, when there is one.
_Avoid_: empty state, no results

**First steps** (pt-BR: _Para começar_):
The four things a new account is invited to do on the home page: declare capital, add an asset,
see an asset's reading, try a suggestion. Gone once all are done or the user dismisses it
(ADR-0046 addendum). Not the lesson level "Primeiros passos".
_Avoid_: onboarding, checklist, tour (that is the guided tour)

**Suggestion** (pt-BR: _Sugestão_):
A radar match made concrete, titled "<estrutura> em <TICKER>" with Fetha's own voice in the
payoff sentence under it (e.g. "Você paga R$ 1,98 e ganha até R$ 5,00 se VALE3 fechar entre
R$ 14,25 e R$ 16,80 em 16/01/2027. Fora dessa faixa, perde até R$ 26,98.", ADR-0067, amended
2026-11-21): the structure one B3 standard lot (100 units per ratio unit)
resolves to on the scanned session's closing chain, the engine's pricing of it, a thesis claim
(`close_above`/`close_below` its single break-even, or `operation_pnl_positive`) and a horizon, the
options' shared expiry. Exists only when every leg was priced, the max loss is bounded and the
options share one expiry. Shared reference data written by the nightly scan, the same for every
user, ordered by traded series, never by a score; a user's risk-profile breaches on it are
computed when shown. A user answers it with a decision (enter / do not enter), may request an
analysis of it, test its recipe or open it in the builder. Scored at its horizon like a decision,
as the lot entered at the engine's prices, with its confidence asserted. The AI never ranks or
orders suggestions; it gives a verdict only on a research's ideas (below, ADR-0076). Open until the radar reads a newer close, then archived (pt-BR: _arquivada_):
off today's suggestions, no new decision, still scored (ADR-0073). Archived here follows from the
radar's next reading alone, never a user action or the date, unlike an archived strategy. Shown
as a full card by default, or as a one-line **compact row** (pt-BR: _linha compacta_) per a
per-user Aparência preference ("Sugestões: completas | compactas", ADR-0067, amended
2026-11-21): the row's title, a short "Arrisca/ganha até" line, the profit zone, a small payoff
spark and a toggle that opens the same full card inline. The single suggestion's own page always
shows the full card.
_Avoid_: recommendation, tip, idea (in code, except the suggestion research's own idea below), pick, match (the radar row before pricing)

**Suggestion research** (pt-BR: _Pesquisa de sugestões_, the button "Obter sugestões"):
The on-demand, per-user re-check of what the radar found over its last 5 read sessions (ADR-0075).
Each finding, deduplicated by underlying and recipe with the newest kept, is evaluated again at
the newest close with the nightly scan's own code and priced for one standard lot against the
user's risk profile (the risk form's default one when none is declared, said on screen). It
returns two groups of **ideas**, the re-priced findings (pt-BR: _ideias_): the ones that still
hold today and the ones whose rule no longer does, each with computed alerts (the rule no longer
holds, a limit breach, near expiry), plus a count of what was dropped by reason (no price,
expires in fewer than 5 sessions, max loss above the declared capital). An idea is not a
suggestion. The engine part is computed on each click, rate limited and never ordered by a score;
the verdicts on it are **Fetha's research** (below), which is what stores it.
_Avoid_: screener, scan, new suggestions, recommendation, refresh

**Operations for one asset** (pt-BR: _Operações para <código>_, the button "Ver operações
possíveis"):
The on-demand check of every recipe of the book on one asset at its newest close (ADR-0100), each
priced for one standard lot. It shows what holds, what was left out and why, what failed and what
lacks data, in the book's order. Engine only, nothing stored; not a suggestion and not an idea.
_Avoid_: recommendation, ranking, screener

**Fetha's research** (pt-BR: _Pesquisa do Fetha_, panel "Pesquisas do Fetha" in the journal):
The suggestion research plus one AI call, the analysis subject `research`, that gives each idea a
**research verdict** and a justification (ADR-0076). Stored per user with its ideas when the AI
answers; counts as one analysis against the monthly analysis cap, though it is of a set of ideas,
not of one object, and is asked only through "Obter sugestões" (a subject kind that is not an
object kind). At most 20 ideas are sent, the rest stay engine-only. The model never orders the ideas and writes no number. Shown on the home page
until the radar reads a newer close. The journal panel scores every idea at its expiry, the
discarded ones too, so the user sees whether the verdicts age well.
_Avoid_: AI suggestions, AI picks, analysis (a research is not one object's analysis), report

**Research verdict** (pt-BR: _veredito da pesquisa_): `enter` ("Vale a pena", _Eu entraria_),
`wait` ("Com ressalva", _Eu esperaria_) or `do_not_enter` ("Descartadas", _Eu não entraria_): the
closed list the AI answers with for each research idea, always with a justification in words,
never a rating or a score. Not a decision: the user's own decision on the idea is theirs.
_Avoid_: rating, score, ranking, recommendation, signal

**Research idea** (pt-BR: _ideia da pesquisa_):
An idea of a stored research: the lot re-priced at the research's newest close, its engine alerts,
its verdict, justification and AI alerts, the claim and the horizon (the options' expiry) it is
scored on. Unlike an unstored idea it has an id, takes a decision (`enter` or `do_not_enter`, once
per user) and opens the builder. Scored at its horizon like a suggestion, with its confidence
asserted, whatever its verdict.
_Avoid_: suggestion (the radar's priced match), recommendation, pick

**Sighting** (pt-BR: _primeira visualização_):
The first time at least half of a suggestion's card (or half of the screen, for a taller card)
was on a user's screen while the page was visible, recorded only while that user has the archive
of seen suggestions on (ADR-0074). One per user and suggestion, never moved by a later view;
erased when the user turns the option off.
_Avoid_: view, impression, read (the radar's reading)

**Archived for you** (pt-BR: _arquivada para você_):
A suggestion taken off one user's "Sugestões de hoje" because they saw it longer ago than the
delay they chose (ADR-0074). Only that user's panel changes: it is still open, still takes
decisions and is scored for everyone, unlike an archived suggestion.
_Avoid_: hidden, dismissed, archived (alone: the radar's archive of ADR-0073)

**Expected move** (UI label "Cenário", ADR-0067 amendment 2026-11-21):
What the user expects an instrument to do when choosing a recipe: `up`, `down`, `sideways` or
`big_move` (either way). Stated by the user; a recipe only maps it to a structure. On a
suggestion or research idea card it shows as a "Cenário: alta / queda / preço parado / movimento
forte" chip, never "Aposta"/"bet" (Thesis's avoid-list).
_Avoid_: view, market view (MarketView is the engine's data snapshot), outlook (an analysis's
scored claim), thesis, bet, aposta

**IV regime**:
The implied-volatility condition a recipe enters on: `low` (the DSL's `iv_rank` over 63
sessions below 50, i.e. IV below its own median for the quarter), `high` (at or above 50) or
`any`, from the sign of the structure's vega (ADR-0064). `iv_rank` is a percentile, not the
min–max IV rank.
_Avoid_: volatility view, vol regime

**Shared strategy**:
A user's strategy made visible, read-only, to every registered user, who may copy it into their
own space. Sharing is by visibility, not by invitation.
_Avoid_: published strategy, community strategy, public strategy

### Signals and watchlist

**Watchlist**:
The tickers a user follows: instruments and, since ADR-0062, a market index. Active strategies
are evaluated only over the user's watchlist. A watchlist may hold a market index, for following
its level alone: a market index is not an instrument, and is excluded wherever the watchlist
feeds a strategy, a backtest or the radar.
_Avoid_: universe (reserved for backtests), favorites, radar

**Signal**:
An evaluation of one strategy version on one instrument at one evaluation time whose outcome is
actionable: an entry condition met with a priced proposal, or an exit or adjustment condition
met on an open operation; with the indicator values that fired. A signal waits in the user's
inbox until a decision answers it. Every evaluation produces an evaluation record; only these
outcomes also produce a signal, and an entry from a session older than the inbox horizon
(ADR-0044) produces none.
_Avoid_: alert, trigger, recommendation, setup, suggestion (that comes from the radar and the
recipes, not from the user's own strategy)

**Proposal**:
The sized, priced set of legs an entry signal carries: quantities and an `OperationPricing`
(spot, greeks, payoff, break-evens, max loss/gain, limit breaches). Produced by the engine
(`priceOperation` or `evaluateStrategy`'s own stock-leg pricing), never by the AI; a decision
either enters it as-is or is answered `do_not_enter`.
_Avoid_: quote, order, ticket

**Evaluation record**:
The outcome of one evaluation of one strategy version on one instrument at one evaluation time:
a signal, conditions not met, no series match, degenerate strikes, insufficient data or
unsizeable; with a reason, a stable code identifying why (ADR-0013's #80 addendum). A row the
engine never got to evaluate at all (its structure was deleted from the catalog, an engine error,
a clamped catch-up, an unfillable market-data collection, or a market view `apps/web` itself
could not load — too many option series to load in one call, or no market data at all for the
window) carries one of `apps/web`'s own web-authored reason codes instead (ADR-0039). An entry the
engine did evaluate as a signal, but whose session is past the inbox horizon, keeps its `signal`
outcome and has its reason replaced by the web-authored `entry_past_inbox_horizon` (ADR-0044).
Visible in the evaluation log, never in the inbox.
_Avoid_: signal (reserved for the actionable outcomes), evaluation log entry, detail (removed from
the engine's own `EvaluationRecord`, ADR-0039; `detail` survives only as a plain log column)

**Inbox horizon**:
How many of the newest trading sessions, counted back from the wall clock, a nightly catch-up may
send entry signals from: five (ADR-0044). Separate from the catch-up limit (21 sessions), which bounds how far back evaluation
and the log reach.
_Avoid_: signal expiry, freshness window

**Re-evaluation**:
Recomputing one strategy on one session it was already evaluated on, after its market data was
corrected, triggered by the user from the evaluation log (ADR-0047). Append-only: a changed
evaluation record or proposal is superseded by a new row, a signal the result no longer carries is
retracted, and an unchanged proposal keeps its row and read state. Only an authoritative result
changes anything; every attempt, failed or not, is recorded in the audit trail.
_Avoid_: re-run, force, recompute, backfill

**Evaluation time**:
The moment a strategy's conditions are computed against the data available then: the close of a
trading session for daily strategies, the close of each candle for intraday strategies.
_Avoid_: run time, tick

**Catch-up evaluation**:
Evaluating an intraday strategy over the candles that closed while the app was not in use, when
it is opened again. Signals found this way are marked late.
_Avoid_: backfill, replay

**Missed entry**:
An entry signal in a backtest that produced no operation, with the sessions tried and one
reason: no trades in the selected series in the fill session and the following sessions (up to
three while the condition held); a risk-profile limit refused it (enforce mode); no listed
series matched the selection at the attempt's session; two strike ranks collapsed onto one
strike (degenerate strikes); or the sizing rule yielded no units (unsizeable). Never filled
retroactively (ADR-0014).
_Avoid_: skipped trade, failed fill, rejected order

### Operations and portfolio

**Operation**:
A structure instantiated for real or in simulation: concrete underlying, option series, strikes,
expiry, quantities, entry prices and entry date. It has a lifecycle: open, adjusted, closed or
expired. A rolled operation is a new operation that records which operation it rolled from.
"Not adjusted" (não ajustada) is not a lifecycle state: it is shown when the fills cannot prove the
operation closed across a corporate action.
_Avoid_: trade (reserved for a single fill), position, order, montagem, operação (in code)

**Contemplated operation**:
A priced structure snapshot the builder saves before a decision is made: the structure, the
underlying, the legs the user picked, the engine's valuation at the moment of pricing (net
premium, max loss, max gain, any limit breaches) and the session it was priced in. Distinct from
an Operation: it carries no lifecycle and no fills, and saving one does not open a position.
Only deleting the account deletes it; the investor may take it out of the list (_hidden_, pt-BR:
_Tirar da lista_),
and the journal, a plan's rules and alerts, and scoring still find it.
_Avoid_: operation, draft, simulation

**Operation plan**:
A contemplated operation plus the rules Fetha chose for it: a one-sentence reason, the recipe's
exit rules (profit target, stop, days before expiry) each resolved to a session, and, for a
structure that rolls (covered call, credit spreads), a roll rule and its date. Generated
deterministically (ADR-0079) from a suggestion or from the user's stated view of an underlying
("sobe / cai / fica de lado / se mexe muito / não sei"; for a plan, "não sei" considers only
`sideways` and `big_move`) and the current IV regime; the user may move a strike,
the lot count or the expiry before saving (drag-to-adjust, #380), but every number shown, before
or after an edit, still comes from the engine — the user picks which listed series and lot count
to price, never a number itself. Saving one records both the contemplated operation and an
`enter` decision in the Diário, so Fetha's original plan is later scored against the user's edits.
"Executei" (#381) turns a saved plan into a real, held operation: one fill per plan order, the
user's own corrected prices, grouped into one operation and linked back to the plan, which then
shows as executed. A plan never executes a roll (#382, #383).
_Avoid_: strategy, recommendation, trade idea

**Plan signal**:
A nightly alert (#381) that a saved plan's own rules fired against the real operation "Executei"
made of it: target hit, stop hit, or roll due (sessions to the held expiry at or past the plan's
own roll trigger). Read-only — Fetha never sends an order — and shown in its own panel in
`/sinais`, deduplicated per operation and kind rather than re-alerting every night. Distinct from
a strategy's own Signal: it carries no proposal and belongs to no strategy version.
_Avoid_: order, trade alert, trigger

**Held operation**:
An open operation of one of the user's portfolios, real or paper (ADR-0085), whose expiry session
has not closed and that has a leg left, as the user sees it in `/carteira` and on its own page: its legs, with quantity and entry price on today's basis after splits and bonuses, and the fills behind them. The one kind of operation a
hold, adjust or exit decision is recorded on (ADR-0022). One pending settlement is no longer held,
and an open operation with no leg left is not held.
_Avoid_: position (one instrument only), open trade

**Realized result** (resultado realizado):
The net cash of the fills of an operation no longer open, costs included and distributions not.
There is none while shares the operation delivered are outside it, or while a corporate action
could not be applied to its quantities and the fills do not prove it flat (a settled operation
needs that proof only of its stock). Not the realized P&L of a scored decision, nor the roll
chain's monthly net.
_Avoid_: profit, closed P&L

**Correction** (pt-BR: _Reabrir_ on a closed or expired operation, _Corrigir execuções_ on an open one):
Changing the price, quantity or costs of an operation's fills, or taking one out, after they were
recorded (ADR-0021). One atomic step, confirmed after the server says what changes; it undoes the
operation's settlement and derives its status again. It is not a new trade and keeps no history of
the earlier values. A score computed from the earlier fills is outdated until recalculated.
_Avoid_: reopened (as a stored status), edit operation, adjust (a decision kind)

**Roll**:
Closing a held operation's option legs and opening a new operation at the next monthly expiry's
nearest strike, leg by leg (ADR-0080): never by inferred structure. The new operation records the
closed one as `rolledFromOperationId`; a covered call's stock leg carries forward into the new
operation untouched. Recorded with the user's own execution price and session, never priced or
executed by Fetha (CLAUDE.md, "no order execution"). `runBacktest` executes a strategy's own roll
rule the same way on its own, session by session, with no hand on it (#383): a separate code path
from the Carteira's roll above, it resolves the new legs through the strategy's own `expiry`/
`strikes` selection rather than ADR-0080's nearest-strike/next-monthly reading.
_Avoid_: adjust (a decision kind, never journaled by a roll), rollover

**Roll agenda**:
The list, on `/carteira` and, when it has an item, on the home page, of open operations whose expiry is within its own agenda window,
each with a suggested action (roll, let it expire, watch, or close now for assignment risk)
computed from sessions to expiry and each short leg's moneyness (ADR-0080).
_Avoid_: roll reminders, expiring positions

**Roll chain**:
The linked list of operations one or more rolls connects, from a position's very first operation
to its still-open last link, read from any link in the chain. Shown on an operation's own page as
its roll history, grouped by month with a running total (ADR-0080).
_Avoid_: roll history (reserved for the screen that shows it), lineage

**Fill**:
One executed buy or sell of one instrument at one price and quantity, on one date. Fills are the
atomic facts behind operations and positions.
_Avoid_: trade, execution, order

**Fraction** (pt-BR: _fração_):
What a split, reverse split or bonus leaves of a holding beyond the whole shares delivered. It
leaves the position, B3 sells it at auction weeks later, and the cash arrives as a fraction credit
in the "Movimentação" export. Until then the Carteira names it and states no value (ADR-0021,
#564). A paper portfolio has no auction: it is paid at the close of the first session with trades
from the ex-date (ADR-0091, #567).
_Avoid_: odd lot (lote fracionário, a tradable whole quantity under 100), residue

**Position**:
The net quantity a user currently holds in one instrument, with its average cost, as the result
of all fills in that instrument. Signed: positive when net long, negative when net short (a
written option); never zero, since a closed position is no position. An option position is per
series (ticker and expiry), since B3 reuses option tickers across listing cycles. Derived from
fills on read, never stored (ADR-0021).
_Avoid_: holding, exposure, custody

**Portfolio**:
A named ledger of one user's fills and operations: its open positions and open operations, marked
to market with the latest data, plus cash. Every user has exactly one real portfolio and may keep
paper portfolios beside it (ADR-0085). A fill and its operation always sit in the same portfolio,
and nothing moves between portfolios.
_Avoid_: account, wallet, carteira (in code)

**Real portfolio**:
The portfolio of the user's actual trades, entered by hand or imported from the B3 export. Its
cash starts from the risk profile's declared capital, and its decisions make the track record.
It cannot be renamed, archived or deleted. Shown as "Real" in the Carteira's switcher.
_Avoid_: main portfolio, default account

**Paper portfolio** (pt-BR: _carteira simulada_):
A portfolio for trying ideas without touching the real one (ADR-0085). It has its own name and
starting cash, and the risk profile's limits are read as fractions of that cash. Its operations
are marked, settled and decided on like real ones. Their decisions are scored in their own track
record, never the real one. Filled by hand at the reference close or by "Simular". It can be
archived (read-only until restored), restored or deleted for good, at most 10 active per user.
Marked with the `Simulada` chip in `--paper`. "Simulated" here always qualifies the portfolio or
its fills (carteira simulada, execução simulada, "Simular"); the bare noun "simulation" stays
unused, since a backtest run is not one either.
_Avoid_: simulation (as a bare noun), demo account, virtual portfolio, sandbox

**Reference close**:
The price a paper fill starts from: the engine's own price for that instrument at the latest
closed session's close, slipped against the side for an option as the backtester does. It stands
for a price only while no newer session has opened, and only for a series that traded that
session; otherwise the user types the price, the last close shown as a hint (ADR-0085). The user
may always override it; costs then come from the default cost model at the fill's own price.
_Avoid_: last price, quote, market price

**Simular**:
Writing a plan's or a suggestion's own stored legs into a paper portfolio as paper fills at the
reference close (or, once today's session has opened, at the prices the user types), grouped into
one operation (ADR-0085). The risk limits are checked as advice, never as a block. It sits next to "Executei". Unlike
"Executei", it never links the plan to the operation, so the plan can still be executed for real.
_Avoid_: paper trade, backtest, dry run

**Backdated fill** (pt-BR: _execução retroativa_):
A paper fill dated at a past session, at that session's reference data, never a later one: a
stock's candle close of that exact session; an option's close that session when it traded, else
the engine's fair value at that close, flagged (ADR-0092). The user never types its price. A
backdated simulation writes the entry and an optional exit as one operation in a paper portfolio,
stored with the `paper_backdated` source.
_Avoid_: retroactive trade, historical fill, backtest

**Backdated study**:
An operation holding any backdated fill. Its outcome is known when it is recorded, so it is never
the origin of a journal decision or an analysis and no track record counts it (ADR-0092).
_Avoid_: backdated decision, hindsight trade

**Mark to market**:
Valuing positions and operations at the latest available prices from ingested data.
_Avoid_: revaluation, current value

**Target allocation** (pt-BR: _carteira-alvo_):
The weights a portfolio aims at: one per stock, unit, ETF, FII or BDR, plus a cash weight, summing
to exactly 100% of the targeted sleeve. Options and option operations are outside it (the
satellite): shown beside it at their marked value, never traded by a rebalance (ADR-0086). Each
portfolio has at most one, with its policy: a calendar (due on the period's first trading
session), a band, a minimum trade, "vender e comprar" or "só com aportes", and the lot rule
(ADR-0093).
_Avoid_: model portfolio, asset allocation (too broad), carteira-alvo (in code)

**Drift**:
How far an asset's (or cash's) current weight in the targeted sleeve sits from its target weight,
in absolute weight: current weight minus target weight, signed. Not the drift of a price process
(the risk-neutral drift in pricing).
_Avoid_: deviation, tracking error

**Band**:
The tolerance, in absolute percentage points, a drift may reach before a rebalance is due: a 5 pp
band on a 30% target tolerates 25% to 35%. A drift equal to the band, as reported (six decimal
places), is inside it. A calendar-only
policy is a band of zero checked on the due session (ADR-0086).
_Avoid_: threshold, corridor, relative band

**Rebalance proposal**:
The engine's answer to "what trades bring this portfolio back to its target allocation": the
trades (ticker, buy or sell, integer quantity, round-lot or fractional market, value and costs),
the weights and drift of every asset and of cash before and after, and the cash left. Sells first
(unless "só com aportes", which never sells), then buys by largest underweight, never spending
the cash target. Fetha never sends it as an order (ADR-0003): the user executes it at the broker
or applies it to a paper portfolio. A proposal can be outside the band and still have no trades
(sale proceeds a lot rule keeps from reinvesting, an unaffordable lot); that is nothing to act on.
The nightly run stores at most one per portfolio per due session, only when it has trades, and
surfaces it in /sinais; it is open until the user applies it (paper, "Aplicar"), records what was
executed (real, "Executei") or ignores it ("Ignorar"), or a newer proposal supersedes it
(ADR-0093).
_Avoid_: order, rebalance order, trade list, recommendation

**Settlement proposal**:
The engine's proposed outcome for each leg of an operation at its expiry: exercised or assigned
when in the money at the expiry close by any amount, expired worthless otherwise, kept for stock
legs; with the fills that outcome implies. The user confirms or corrects; nothing settles on its
own.
_Avoid_: auto-exercise, expiry processing, liquidação (in code)

**Fills import**:
Loading a user's executed trades from the "Negociação" spreadsheet exported by B3's investor
area, which produces fills for any broker. Re-importing the same rows adds nothing, nor does a row
whose fill the user deleted, unless asked back; a row that looks like a fill recorded by hand is
asked about before anything is written, and so is a fill recorded by hand that looks like an
imported one. Exercise rows are skipped, since confirmed settlements are
the one source of exercise fills (ADR-0021).
Brokerage notes are a later import source.
_Avoid_: sync, broker integration (there is none)

### Backtesting

**Backtest run**:
One deterministic execution of a strategy version over a universe of instruments, a period, an
initial capital, a cost model and a sizing rule. It stores its frozen configuration, the
simulated operations and fills, the daily equity curve and the metrics. Runs are immutable;
running again creates a new run.
_Avoid_: simulation, test, replay

**Checkpoint**:
The paused state of a backtest run that has not yet reached `period.to`: a `configDigest` tying
it to the exact config that produced it, a cursor session and everything the run needs to resume
from there. Depends only on rows visible by the cursor session's close (ADR-0013's I7), so a
chunked run and one uninterrupted call over the same period agree (I2). Valid only for the
`configDigest`, `engineVersion` and checkpoint schema that produced it; any of those mismatching
is `checkpoint_mismatch`. Calendar identity across chunks is a separate concern the engine does
not check: the caller (`run-chunk.ts`) reloads the calendar on every chunk and compares its own
`calendarVersion` stamp, failing with `data_version_changed`, not `checkpoint_mismatch`, on a
revision (ADR-0013's #90 addendum).
_Avoid_: snapshot, save state, resume token

**Universe**:
The set of instruments a backtest run evaluates the strategy over. The radar's universe (ADR-0066)
is a different, global set: the liquid optionable underlyings it reads nightly.
The sentiment universe (ADR-0065) is a third set: the watched tickers plus up to 40 underlyings the
radar found in its last five read sessions.
Relative strength compares a fourth set: the 100 most traded companies, one share or unit each
(ADR-0103).
_Avoid_: watchlist (that is the live list), basket

**Cost model**:
The fees and taxes a backtest run charges on simulated fills: B3 fees, brokerage, income tax on
monthly net gains, plus slippage on option fills.
_Avoid_: fee schedule, commissions

**Equity curve**:
The daily series of the simulated portfolio value during a backtest run. A paper portfolio has
one too: each session from its first fill marked from the ledger and the data as they stood at
that session's close, with CDI and IBOV over the same sessions (ADR-0092).
_Avoid_: PnL curve, balance history

**Warm-up**:
The leading run of period sessions before the strategy's own indicators have enough history to
evaluate a single instrument in the universe (`insufficient_data` on every instrument). It is
structurally dead: the strategy could not have traded it no matter what the data said, so it is
excluded from every backtest metric — from `cagr`'s elapsed clock as well as from the observed
count, since capital sitting in cash during it is not elapsed track record (ADR-0041).
_Avoid_: lookback period, burn-in

**Observed session**:
A period session that carries at least one universe candle and falls on or after the strategy's
first tradable session (the session warm-up ends). `metrics.sessions`, `sharpe`, `exposure` and
the annualization threshold are computed over this subsequence only; a session with no candle for
any universe ticker (an interior gap: a halted ticker, a staggered listing in a multi-ticker
universe) is excluded the same way warm-up is, since the strategy never saw it either. `cagr`'s
exponent, `maxDrawdown` and `totalReturn` instead read every post-warm-up session, gaps included,
since calendar time and cash movement are real even where no candle was observed (ADR-0041).
_Avoid_: tradable session, active session

**Walk-forward**:
The per-window view of a backtest run: the period cut into consecutive windows of a fixed number
of sessions, with the run's metrics reported per window next to the whole-run metrics, so that
instability over time is visible. No optimization and no out-of-sample test in v1 (ADR-0014);
an operation belongs to the window where it opened. The window length is chosen when the run is
created (ADR-0023).
_Avoid_: out-of-sample test, optimization window, anchored walk-forward

**Comparison**:
Two or three completed backtest runs side by side: their setup, whole-run metrics, cumulative
return curves and per-window returns, read from the persisted runs (ADR-0023). The runs may be
versions of one strategy or different strategies.
_Avoid_: benchmark, tournament, optimization

### Risk

**Risk profile**:
A user's declared capital for operations and their limits: max loss per operation, max
exposure per operation, max open operations, max option premium bought, all as fractions of
that capital. Max option premium bought is the net debit of the option legs, stock excluded.
The suggestion research (ADR-0075) uses a default one (R$ 50.000,00 and the form's
proposed limits) when the user has declared none: only for that computation, never saved, said on
screen. Its history is append-only: each declaration that changes the capital or a limit is a new
record and the latest one is current; saving values equal to the current ones records nothing.
_Avoid_: risk settings, limits (alone), appetite

**Declared capital**:
The amount of money a user states they dedicate to the operations modeled in Fetha. It is
entered and edited by the user; Fetha never reads it from a bank or broker. The suggestion
research falls back to R$ 50.000,00 when none is declared, for that computation only (ADR-0075).
_Avoid_: balance, net worth, account value, allocated capital

**Sizing rule**:
How a strategy or a user turns a structure into a quantity: fixed fractional (a fraction of
declared capital) or fixed risk (a max-loss budget divided by the structure's max loss).
_Avoid_: position sizing (as a noun for the rule), lot size, money management

**Limit breach**:
An operation whose size exceeds a risk-profile limit. A backtest run refuses it unless the run is
configured to only warn; on screen the user is warned and may record the decision anyway, with
the breach noted.
_Avoid_: violation, error

### Pricing and risk

**Fair value**:
The engine's theoretical price of an option series under the pricing model (Black-Scholes-Merton
with continuous dividend yield), given spot, strike, time to expiry, risk-free rate, dividend
yield and volatility.
_Avoid_: theoretical price, model price, fair price

**Implied volatility**:
The volatility that makes the pricing model's fair value equal to the market price of an option
series.
_Avoid_: IV (fine as an abbreviation in UI), vol

**Implied volatility index**:
One number per underlying per trading session summarizing its implied volatility: the
at-the-money implied volatility for thirty calendar days, interpolated between the nearest
expiry on each side whose at-the-money volatility can be solved from the session's prices, over the
series listed on that session; a
call or put counts only with its strike within 20% of that expiry's forward.
Computed by the engine from the chain, persisted with reference data and the input of
`iv_rank`.
_Avoid_: VIX (a specific index), IV surface, vol level

**Asset reading** (pt-BR: _Leitura do ativo_):
A deterministic engine snapshot of one ticker at an instant: trend (up/down/sideways from SMA
50/200), momentum (oversold/neutral/overbought from RSI 14), range (calm/normal/wide from ATR 14
as a share of close), implied volatility (low/normal/high from its IV rank) and option liquidity
(liquid/thin/none from traded series), each labeled from this project's own default thresholds
(ADR-0059). No AI involved; "not enough data" is a null label, never an error.
_Avoid_: snapshot, overview, summary

**Chart reading** (pt-BR: _Leitura gráfica_):
What a written rule sees on one ticker's daily candles at a close: a support or resistance test, a
breakout, a retracement of the last swing, or a confirmed chart figure (ADR-0094). It _holds_ while
its rule is true and _starts_ at the first session it is. Computed by the engine, never by the AI,
and shown with its outcome.
_Avoid_: signal (a strategy's output), pattern recognition, setup, asset reading (indicator labels)

**Exchange-rate reading** (pt-BR: _Médias e suportes_):
What written rules see on one pair's PTAX series: simple moving averages over 20, 50 and 200
published rates, the trend they show, and the supports and resistances the rate turned at in the
last 120 (ADR-0101). Every length counts rates, not sessions. Computed by the engine, never by the
AI, and shown with what was found to follow it; it places the rate and is not a forecast.
_Avoid_: chart reading (that one is over candles), asset reading, forecast, signal

**Real exchange rate** (pt-BR: _Câmbio real_):
A currency's price with the inflation of both countries taken out, so that months can be compared.
Fetha reads Bacen's monthly index for the dollar, in reais of the index's newest month (ADR-0104).
The dollar is _expensive_, _cheap_ or in the middle against its own past by thirds of the months
since January 1999; never a fair price or a target.
_Avoid_: fair value, "preço justo", "valor justo", nominal comparison

**Interest differential** (pt-BR: _Diferença de juros_):
What the CDI pays over what the US overnight rate pays. It sets how far the dollar must move for
dollars to pay what reais do.
_Avoid_: carry trade (a strategy), spread

**Break-even against the CDI** (pt-BR: _Empate com o CDI_):
How much the dollar must rise or may fall in 12 months for holding it, invested at the US rate or
idle, to pay what the CDI pays (ADR-0104). Arithmetic on today's rates, not a forecast. Not an
operation's _break-even_, which is an underlying price on a payoff.
_Avoid_: "break-even" alone, forecast, target

**Swing** (pt-BR: _Topo_, _Fundo_):
A high or a low with five sessions clear of it on each side, known only once the five after it have
closed. Levels, retracements and chart figures are all built from swings.
_Avoid_: pivot, extremum, fractal

**Price level** (pt-BR: _Suporte_, _Resistência_; `ChartLevel` in code):
A price the market turned at on two or more sessions of the lookback: support when the close is at
or above it, resistance when below.
_Avoid_: zone (its own low-to-high range), line, and "level" alone outside a chart, which is a
lesson's

**Breakout** (pt-BR: _Rompimento_):
A close beyond the Donchian channel of the 20 sessions before it.
_Avoid_: new high (a session that only traded past the channel is not one)

**Retracement** (pt-BR: _Retração de Fibonacci_):
How much of the move between the lookback's highest and lowest swings the close has given back;
the reading holds from 38.2% to 61.8%.
_Avoid_: correction, pullback

**Chart figure** (pt-BR: _Figura gráfica_):
A head and shoulders (_ombro-cabeça-ombro_), a double top (_topo duplo_) or their mirrors
(_ombro-cabeça-ombro invertido_, _fundo duplo_), once a close beyond the neckline (_linha de
pescoço_) confirms it. There is no unconfirmed figure.
_Avoid_: pattern, formation

**Chart reading outcome** (pt-BR: _Histórico da leitura_):
How often the price went the way a chart reading is conventionally read over the next 5, 10 or 20
sessions, against an _ordinary session_ (_pregão comum_) of the same tickers. The difference is the
_edge_ (_vantagem_), always with its interval, and with no figure at all when the sample is
insufficient. A measurement from close to close, not a backtest.
_Avoid_: win rate, accuracy, score (a decision's), performance

**Price jump** (pt-BR: _Salto de preço_):
A session that opens at 70% or less of the previous close, or the inverse. Read as a missing
corporate-action factor, which no chart reading, outcome or ranking spans, unless the session also
ranged wider than the 20 before it: then it is a move of the market. A price jump to 5 times the
previous close or more, or to 1/5 of it or less, is always read as a missing factor, whatever the
range (ADR-0094): B3's files from 1998 to 2026 never put the range rule to a real one.
_Avoid_: gap (any distance between a close and the next open)

**Expected range** (pt-BR: _Faixa esperada_):
How far a daily price usually goes over the next 5, 10 or 20 sessions, at 1 and 2 deviations of its
recent volatility, around the last price (ADR-0102). Never which way. Computed by the engine and
shown with its _record_: how often the later price ended inside, on the same series.
_Avoid_: forecast, target, "previsão", "alvo"

**Relative strength** (pt-BR: _Força relativa_):
How one stock's twelve-month momentum, the latest month left out, compares with that of the other
stocks ranked with it: its rank, the third it falls in (strongest, middle, weakest) and the group's
median (ADR-0103). Its twelve-month momentum is the return from 252 to 21 sessions ago, and is not the
asset reading's _momentum_ label (RSI 14). A comparison among stocks, not with an index, and not a
forecast. Computed by the engine.
_Avoid_: RSI/IFR (another thing: an indicator of one price alone), "aposta", "recomendação"

**Greeks**:
The sensitivities of an option's fair value: delta, gamma, theta, vega, rho. Computed per leg and
aggregated per operation and per portfolio.
_Avoid_: sensitivities, risk parameters

**Payoff**:
The profit or loss of a structure or operation at expiry as a function of the underlying price,
including the net premium paid or received.
_Avoid_: P&L diagram, profit curve

**T+0 payoff** (pt-BR: _Resultado hoje_):
The profit or loss of an operation at the pricing instant as a function of the underlying price:
each option leg at its model fair value with the underlying moved, a stock leg at the price
itself, each against its premium in that pricing: the given price (the user's entry in the
builder), else the market price, else the fair value (ADR-0077). Absent for an operation with no
option leg, when a leg has no volatility to value it with, and on a mark-to-market valuation.
_Avoid_: today curve, theoretical P&L

**Max loss / max gain**:
The worst and best payoff of an operation at expiry over all underlying prices; unbounded when
the structure has naked exposure.
_Avoid_: risk, reward, downside, upside

**Break-even**:
An underlying price at which the payoff of an operation is zero.
_Avoid_: zero point, ponto de equilíbrio (in code)

**Probability of profit** (pt-BR: _Chance de lucro_):
The model-implied probability that an operation's expiry payoff is strictly positive: a lognormal
terminal price for the underlying under the risk-neutral drift, with one volatility taken from the
option leg(s) nearest spot (ADR-0082). A property of the pricing model, not a forecast; null with
no option leg, no leg volatility, legs on different expiries, `T = 0` or a leg with no premium.
_Avoid_: win rate, chance of winning, probabilidade de acerto (in code)

### Forex

**Currency pair**:
Two currencies quoted against each other in the spot foreign-exchange market, followed in the
forex study module. Written as six letters, the base currency then the quote currency
(`EURUSD`); its price is units of the quote currency per one unit of the base. It travels
through the engine in the place of a ticker but is not an instrument: nothing in the B3
universe, the catalog, the radar or the portfolio names one (ADR-0088).
_Avoid_: symbol, cross (for any pair), FX instrument, par (in code)

**Account currency**:
The currency a forex study account is kept in: USD, EUR, GBP, CHF, CAD, AUD, NZD, JPY or BRL.
Every forex money figure is an integer count of that currency's minor unit (cents; whole yen),
tagged with the currency, never BRL centavos (ADR-0088).
_Avoid_: home currency, deposit currency, base currency (that is the first currency of a
pair)

**Forex session**:
The forex trading day, generated by rule and never ingested: it opens at 17:00 New York on the
eve and closes at 17:00 New York on its own date, Monday to Friday, except 25 December and 1
January. A forex daily candle is one forex session; a candle slot is the interval one forex
candle covers, the session itself or one of its six 4-hour or twenty-four 1-hour slices
(ADR-0088).
_Avoid_: trading day, forex day, bar

**Forex operation**:
One side (buy or sell) of one currency pair at one entry price and one size, contemplated or
held in a forex study account. Simulated only: Fetha places no order (ADR-0003).
_Avoid_: trade, position, deal, order

**Pip**:
The standard unit of a currency pair's price move: 0.0001, or 0.01 when the quote currency is
the yen, unless the pair's own settings say otherwise. A pipette is a tenth of a pip. The pip
value is what one pip is worth for a given size, in the account currency.
_Avoid_: point, tick, pontos

**Lot (forex)**:
100,000 units of a pair's base currency (a standard lot); a mini lot is 10,000 units and a
micro lot 1,000. A forex operation's size is an integer number of units, also shown in lots.
Unrelated to the contract lot of a B3 option.
_Avoid_: contract, volume

**Leverage**:
A forex operation's notional divided by the margin it requires (`30` is 1:30). A study
parameter of the forex module, never a recommendation.
_Avoid_: gearing, alavancagem (in code)

**Margin (forex)**:
The share of a forex operation's notional the account must hold to keep it open: the notional
times the margin rate, the rate being the pair's own rule or, by default, 1:30 leverage for a
pair of two major currencies and 1:20 for any other (the ESMA retail caps). Used margin is the
sum over the open operations, marked at the current price; free margin is equity minus used
margin; the margin level is equity divided by used margin (ADR-0088).
_Avoid_: collateral, garantia (that is B3 margin), buying power

**Sizing by risk (forex)**:
Choosing a forex operation's size from a stop: the largest whole multiple of the pair's minimum
trade size whose loss at the stop, spread included, stays within a stated fraction of a stated
capital, and whose margin that capital covers. It shares the kind name `fixed_risk` with the
sizing rule of a B3 strategy, but its capital is the amount given with the request, in the
account currency, never the user's declared capital (ADR-0088). In a backtest the capital is the
current equity at the close of the signal candle, never a declared amount, and the cost it covers
is the round trip, the spread plus two slippages (ADR-0089).
_Avoid_: lot calculator, position sizing, declared capital (for the forex amount)

**Study account (forex)**:
The user's own settings that every forex figure is computed for: an account currency, a capital
in that currency's minor unit, a risk fraction per operation (0.1% to 5%), a leverage (1 to 50),
a slippage, a spread for every pair and per-pair overrides of the spread and swap, and the
enabled reference strategies. One per user, on `forex_settings`. Fictitious money for a study:
no broker holds it and no order uses it (ADR-0090). Without a capital, or a spread for a pair,
nothing is sized for that pair. UI word "conta de estudo".
_Avoid_: forex account, broker account, wallet, declared capital (that is the B3 amount)

**Backfill (forex)**:
Fetching a pair's older hourly bars, one window of at most 290 days per pair per refresh, until
its cache reaches the 730-day cap or the provider has nothing older. A pair whose page brings no
bar older than the window's end is **exhausted** for that key: not asked again until a key for
that source is saved again (ADR-0090). Its history is **complete** once it reaches the cap or is
exhausted.
_Avoid_: catch-up (that is forward), history sync, preload

**History restart (forex)**:
What a refresh does when a pair's forward catch-up window cannot join the cached hours to the
present (no hour within 96 hours of the newest cached one): the pair's older hours and backfill
state are dropped and its history starts again from what the provider holds, reported as
`history_restarted` (ADR-0090).
_Avoid_: reset, purge (that is removing a key or pair), resync

**Forex strategy**:
A declarative, versioned decision rule for a currency pair, a second document over the same
condition language as a B3 strategy: a timeframe (`60m`, `240m` or `D1`), for each side it
defines (long, short) an entry condition and a list of exits (a stop, an optional target, an
opposite signal, a time limit, a condition), and sizing by risk on the account's equity. It names
no pair: the pair is chosen per run. Backtestable by `runForexBacktest`, never code (ADR-0089).
_Avoid_: system, bot, algorithm, fx strategy (in copy)

**Reference strategy (forex)**:
A forex strategy shipped in the forex module's catalog file, shared and read-only, with the
evidence behind it (`documented` or `weak`) and the sources it comes from. Its definition is an
ordinary forex strategy definition (ADR-0089). Not the B3 recipe, which is chosen by the expected
move and the IV regime it serves.
_Avoid_: template, preset, recipe (that is the B3 book)

**Forex idea**:
The `signalAtEnd` of a signal run for one enabled reference strategy on one currency pair, when
its signal bar is the newest closed candle slot of the strategy's timeframe at the click. Each idea
is priced at the signal bar's close for the user's study account, stored, and scored by the engine
at its own exit (ADR-0090). UI word "recomendação".
_Avoid_: signal, suggestion

**Idea score (forex)**:
The result of running a forex strategy's exits on an idea from its signal bar forward: the entry at
the real open after the signal, its size re-computed with spread and slippage, the exit by the first
of the strategy's own exits or the time limit, and the pnl, realized at that exit (ADR-0090).
_Avoid_: outcome, result (in the scoring sense)

**Time limit (forex idea)**:
The time exit added to a forex idea's scoring when its strategy has none of its own: 20 bars of the
strategy's timeframe (ADR-0090 section 9), so every idea is scored within a bounded horizon.
_Avoid_: bar limit, expiration, time stop

**Stop-out**:
The forced closing of every open forex operation when the account's margin level falls to the
stop-out level (0.5, that is 50%, unless the account sets another). A backtest applies it at
each candle's adverse extreme (ADR-0088).
_Avoid_: margin call (the warning that comes before it), liquidation, close-out

**Spread (forex)**:
The distance between a pair's ask and its bid, in pips: read from the pair's latest two-sided
quote, else from the pair's settings, else left out and said so. A round trip pays it whole
(ADR-0088). In a backtest each fill that pays it pays half: a market fill, and a target's
limit fill; the closing valuation at the end of the period pays none (ADR-0089).
_Avoid_: slippage (a separate cost), commission

**Slippage (forex)**:
The adverse distance, in pips, between a market fill's reference mid and the price it fills at,
beyond the spread. A backtest charges it on every market fill (entries, exits at an open, stop and
stop-out fills) and never on a target's limit fill or the closing valuation. Its default is 0.5
pip, a project default with no published source; each run takes its own value (ADR-0089).
_Avoid_: spread (a separate cost), commission

**Rollover**:
The 17:00 New York instant, Monday to Friday, at which an open forex operation is carried to
the next day and its swap is booked (ADR-0088). Unrelated to a roll of an option operation.
_Avoid_: roll (reserved for options), rolagem (in code), settlement

**Swap**:
The overnight financing charged to or credited on a forex operation at each rollover, with its
own rate for the long and for the short side, given as an annual rate or in pips per night;
Wednesday's rollover books three nights by default. Never invented: without rates the engine
leaves it out and says so (ADR-0088).
_Avoid_: financing fee, carry, overnight interest, rollover fee

### Decisions

**Decision**:
An explicit record by the user about an operation, existing, contemplated or suggested: enter, do
not enter, hold, adjust (including roll) or exit; with date, rationale, a thesis and, optionally,
the analysis that informed it. "Do not enter" is a first-class decision. A decision on an
existing operation of the real portfolio (hold, adjust or exit) is scored on the position held
when it was taken and the fills that followed (ADR-0022). A decision on a suggestion (enter or do
not enter, one per user per suggestion) snapshots the lot as shown and is scored on it
(ADR-0067); the same holds for a decision on a research idea, one per user per idea (ADR-0076).
_Avoid_: action, choice, trade idea, entry, order

**Thesis**:
The falsifiable expectation behind a decision: what the user believes will happen, by when, and
what would invalidate it.
_Avoid_: view, idea, bet, rationale (that is the free-text reasoning)

**Thesis claim**:
The optional machine-checkable part of a thesis, from a closed vocabulary: the instrument closes
above or below a level at the horizon, or the operation's P&L is positive at the horizon. The
engine decides whether it held; a thesis without a claim is scored on P&L only.
_Avoid_: prediction, target, condition (reserved for strategy rules)

**Analysis**:
One AI-produced reasoning artifact over engine output for a signal, a contemplated operation, a
held operation, a backtest run or a suggestion: thesis, counter-thesis, key risks, max loss,
break-evens, invalidation conditions and confidence with justification, always citing the engine
inputs it used (ADR-0057). Requested on demand, never automatically, up to a monthly cap per user
(default 50); every request and its outcome (`accepted`, `rejected` or `failed`) is stored
append-only with the prompt version and the model that answered. From `analysis@2` on, an
analysis may carry an outlook, scored at its horizon (ADR-0058); from `analysis@3` on, an
analysis of a suggestion ends with a verdict (ADR-0067). A research (ADR-0076) is the one
analysis subject of a set rather than an object, with its own contract, `research@1`.
_Avoid_: recommendation, report, insight, opinion

**Conversation** (pt-BR: _Conversa_):
A chat between a user and Fetha about one subject (ADR-0095). Renamed and deleted by its user;
never scored and no analysis.
_Avoid_: thread, session (a trading day), chat log

**Conversation subject**:
What a conversation is about: an asset, an option, an exchange rate (ADR-0099), a held operation, a
contemplated operation (a saved plan is one), a suggestion or a draft operation (ADR-0097). The first
three are named by ticker (an exchange rate's is its pair, `USDBRL`), the next three by the id their
own module gives them, read again at every question; a conversation keeps its subject.
_Avoid_: context (the block a question carries), topic, object

**Draft operation as subject** (pt-BR: _Operação na tela_):
The legs being put together in the builder, or in a plan nobody saved, as a conversation's subject.
The legs on the screen replace the stored ones at each question, while the underlying is the same.
_Avoid_: unsaved operation as a fourth operation kind, contemplated operation (a saved one)

**Typed price** (pt-BR: _Preço digitado_):
A price the investor wrote in a question of a conversation, used by the engine as a quote for that
reading only; never market data, never checked against the market, and good until the next close
(ADR-0097).
_Avoid_: live price, quote (the engine's own input), manual price (a fill entered by hand)

**Estimated price** (pt-BR: _Preço estimado_):
What the engine gives an option at the typed price of its underlying with the implied volatility of
its last close, when the investor typed none for the option (ADR-0097).
_Avoid_: fair value (the model price at the close), current price

**Exchange**:
One question of a conversation and what came of it: the facts the tools read, the web searches made
for it, and the reply or the reason there is none, with the typed and estimated prices behind the
reply. Written once when asked, settled once.
_Avoid_: turn (the model side of one question, in code), message, prompt

**Chat effort** (pt-BR: _Esforço_):
How hard the model works on a question of a conversation: low, medium (the default) or high
(ADR-0095). Chosen per browser, stored with each exchange and named under its reply.
_Avoid_: thinking level, quality, reasoning budget

**Chat tool**:
One of the closed list of reads the model may ask for while answering: it calls the engine or a read
model, returns facts and changes nothing. `search_web`, offered only with web search on, is the one
that sends something outside Fetha: a checked query (ADR-0098).
_Avoid_: action, command, function

**Web source** (pt-BR: _Fonte da web_):
A page a search of a conversation found on a listed domain, with its id (`w1`), title, address and
the passages the provider cites from it (ADR-0098). Third-party text: never Fetha's data, and its
figures are quoted only beside its id.
_Avoid_: citation, reference, link, result

**Search query** (pt-BR: _Consulta_):
The one line the model writes to search the web, checked by the app before it leaves: refused with
an amount, an option series or the account's name or e-mail (ADR-0098 section 2). Shown under the
reply.
_Avoid_: prompt, search term, question (what the user asked)

**Verdict** (pt-BR: _Veredito_):
The closing field of an analysis of a suggestion (`analysis@3`, ADR-0067): `enter`, `wait` or
`do_not_enter`, a word from a closed list with a justification in prose, never a number. Required
on a suggestion's analysis and forbidden on every other subject's; its justification goes through
the same citation check as the rest of the reply. A verdict is read, not executed: the decision
stays the user's. A research gives one per idea sent, as the **research verdict**.
_Avoid_: recommendation, rating, score, signal, call

**Model family**:
Haiku, Sonnet or Opus — the only three choices a user can pick per analysis kind under
Configurações (ADR-0068), each resolved at request time to that family's newest Anthropic release,
never older than a pinned floor (the one retry on a 400 or 404 may answer from a generation below it). A kind with no stored choice uses its own default family
(`@fetha/prompts`' `defaultAnalysisFamilies`, the same Opus/Sonnet split ADR-0009 set). Distinct
from the literal model id that answered a request, which is still what is stored on the analysis.
_Avoid_: model version, model id (the resolved id, not the family, is the id)

**Outlook**:
The verifiable part of an analysis (ADR-0058): a ticker closing above or below a price level at a
horizon (one week, one month or three months of sessions, or the expiry), with a likelihood
(`somewhat_likely`, `likely`, `very_likely`) that a fixed table turns into the claim's confidence.
The model names the ticker and the level by fact path and writes no figure; the app turns the
outlook into a thesis claim, and the engine scores it like a decision's, on the claim alone.
_Avoid_: forecast, target, prediction (in code)

**Journal**:
The chronological record of a user's decisions and accepted AI analyses, each later scored against
realized outcomes. An analysis sits under the decision it informed; the track record keeps
decision scores and analysis scores apart (ADR-0058), and a third panel, "Sugestões do Fetha",
shows how the app's own suggestions aged (hit rate and P&L per lot, per recipe), shared and the
same for every user (ADR-0067).
_Avoid_: history, log, diary

**Horizon**:
The date at which a decision is scored: the date stated in its thesis or, by default, the
expiry of its operation. For an analysis's outlook (ADR-0058), the session resolved at acceptance
from `one_week`, `one_month`, `three_months` (5, 21, 63 sessions) or `expiry` against the trading
calendar. For a suggestion, the options' shared expiry (ADR-0067).
_Avoid_: deadline, due date, target date

**Score**:
The evaluation of a decision, an analysis or a suggestion at its horizon: realized P&L normalized
by max loss, whether the thesis held (crossed with the stated confidence, Brier-style; a
suggestion asserts its claim at confidence `1`, so only its hit rate is shown), and, for "do not
enter", the counterfactual P&L of the operation not taken.
_Avoid_: grade, rating, performance

**Counterfactual P&L**:
The profit or loss an operation would have produced had it been entered, computed with the
backtest fill model.
_Avoid_: missed profit, opportunity cost, what-if

### Accounts and access

**User**:
One registered account and the tenant that scopes every domain table (`user_id`). Fetha has no
households or shared workspaces (ADR-0016).
_Avoid_: account, tenant (in code), member

**Owner**:
An account whose email is listed in `OWNER_EMAILS`, verified. An operator capability over a
system job (the manual re-run of the nightly ingestion, ADR-0042) and over recording
corporate-action factors on `/configuracoes` (#50, ADR-0052), not a tenancy or data-access role —
it grants no read or write on another user's rows, and the app otherwise has no roles (ADR-0016).
Distinct from "user"/"tenant": ordinary multi-user isolation is unaffected.
_Avoid_: admin, superuser, role

**Invite**:
An email address the owner has cleared to register while `REGISTRATION_MODE=invite`; consumed
when someone proves they own that mailbox (verification link, magic link or password reset), not
at sign-up (ADR-0029). Not scoped to a user: it has none until consumed.
_Avoid_: invitation code, whitelist entry

**Terms acceptance**:
The record that a user accepted the terms of use and privacy policy, with the version accepted
and the timestamp. Append-only: a later terms version adds a new row, never overwrites one. The
`user` row's own `terms_version`/`terms_accepted_at` is the current consent of record; it is NULL
on a verified account whose owner has not accepted yet (docs/adr/0036), which the re-acceptance
gate (`/aceitar-termos`) blocks the shell on.
_Avoid_: consent, agreement

**Magic link**:
A one-time, time-limited link that signs an existing, already-registered user in without a
password. Sign-in only: clicking it never creates a new account, so it cannot be used to bypass
terms/privacy acceptance or `REGISTRATION_MODE` (ADR-0018). pt-BR: "link mágico".
_Avoid_: passwordless login, one-time login link

**Access log**:
The per-user record of each read or export of that user's portfolio, decision and forex-idea data,
and of the owner's manual data collections and corporate actions: when, which event, from which IP
address and device. Kept 180 days and shown under Configurações
(ADR-0027). pt-BR: "registro de acesso".
_Avoid_: audit trail (in copy), activity feed, history

**Nightly run report**:
The redacted, per-run record (`nightly_runs`) of the nightly job's own purge → ingest → evaluate →
score sequence: one row per run, cron or manual, with counts and closed-vocabulary statuses only —
never a user id, decision id, email or raw provider/engine error string. Operational, system-written,
not user-facing; kept 90 days (ADR-0045).
_Avoid_: run log, job history (in code; these are not user-visible)

**Account deletion**:
The user's own, immediate and final removal of their account and every row tied to it, confirmed
with their password (ADR-0027). There is no grace period and no recovery. pt-BR: "excluir conta".
_Avoid_: deactivation, closing the account, soft delete

**Unverified account**:
A registered account whose email has not been confirmed yet. It has no password anyone chose (the
sign-up form asks for none), cannot sign in and owns no data; opening its verification link signs
the mailbox owner in to choose the password. Deleted 24 hours after creation if still unverified
(ADR-0028). pt-BR: "conta não confirmada".
_Avoid_: pending user, unconfirmed user

**Password reset**:
The flow that lets a user set a new password after proving control of their email through a
one-time link, revoking every session that predates the reset (ADR-0018). Completing it also marks
the account's email verified, since the link reached the mailbox (ADR-0028).
_Avoid_: forgot password, password recovery

### Learning

**Lesson**:
One unit of the learning catalog: a level, a topic, a few short text blocks, optional payoff
examples and a 3-to-5-question quiz (ADR-0081). Carries a `version`, bumped when its quiz
changes, so a stored score can be told apart from an attempt at an older quiz. A lesson that
teaches one option structure also carries that structure's id (ADR-0081 addendum); every other
lesson carries none. pt-BR: "lição".
_Avoid_: module, course, chapter

**Level**:
A lesson's place on the Jornada axis, from `first-steps` ("Primeiros passos") through `advanced`
("Avançado"), fixed display order. Every lesson has exactly one. pt-BR: "nível".
_Avoid_: tier, stage, track (reserved for "learning track" below)

**Topic**:
A lesson's subject on the Temas axis (`options-basics`, `pricing`, `structures`, `risk`,
`b3-rules`, `using-fetha`, `forex`). Never called "theme" in code: `theme` already names the per-user
visual theme (ADR-0015, ADR-0069). UI copy may still call the Temas view "Temas".
_Avoid_: theme (in code), category, tag

**Learning track ("Trilha")**:
The catalog as a whole: one set of lessons, viewable either by level (Jornada) or by topic
(Temas) without being two different catalogs (ADR-0081). pt-BR: "trilha de aprendizado".
_Avoid_: curriculum, path

**Jornada**:
The learning track's by-level view and its default: lessons grouped by level, in level display
order, each level showing "X de Y" lessons done or "Em breve" with none yet. The source of the
recommended next lesson (the first not-done lesson in this order).
_Avoid_: journey (in code; this is the canonical pt-BR name even in English prose about it)

**Estruturas**:
The learning track's third view (ADR-0081 addendum): one row per option structure the strategy
catalog's recipes use, grouped by the market view its own recipe expects (alta, baixa, lateral,
movimento forte), each row linking to that structure's one lesson. Lessons outside the
structures topic never appear here. Shares Jornada's progress and recommended-next-lesson logic.
_Avoid_: structures view (in code; this is the canonical pt-BR name even in English prose)

**Técnicas**:
The learning track's fourth view (ADR-0081, its addendum on the list of analysis techniques): every
analysis technique in groups, each with how it works, where Fetha computes it and what it has
shown. It lists techniques, not lessons, so it has no progress and no recommended next one.
_Avoid_: techniques view (in code `tecnicas`; this is the canonical pt-BR name)

**Technique**:
One way of analysing a price, an option or a company that the investor may hear of, whether or not
Fetha computes it. Its state is derived: computed (for some markets), planned or not computed.
pt-BR: "técnica".
_Avoid_: indicator (for the wider thing), strategy, lesson
