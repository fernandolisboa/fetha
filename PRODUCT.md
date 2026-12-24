# Fetha — Product

A personal trading and investment lab for the Brazilian market (B3), delivered as an installable
PWA. Multi-user by design: each user analyzes their own capital with their own inputs. Single
user in practice today; family or friends may get access later.

## Who it is for

An individual investor who wants to study, price and backtest options structures and directional
strategies before putting money at risk, and who wants an honest record of how well their own
decisions age. Fetha suggests operations from its own rules, models and past data, and keeps the
same honest record of how its suggestions age. No fees, no plans, no order execution. Every
decision, and every order at the broker, is the user's own.

## The six jobs

### 1. Market data

Daily candles, option series and prices, macro series (CDI/Selic/IPCA), USD/BRL and EUR/BRL PTAX,
Bacen's real dollar index, the US overnight rate and the trading calendar from public B3, Bacen and
New York Fed sources, ingested nightly as shared reference data. An optional intraday tier per user (live quotes, chain, 15/30/60-minute candles) fetched with
the user's own provider token, refreshed only while the app is in use. Each exchange-rate page
shows the PTAX's moving averages, trend, supports and resistances, with what was found to have
followed them since 1999. The dollar's page also says whether it is expensive against its own past
with both countries' inflation taken out, and what it must do in 12 months to tie with the CDI, with
what followed each verdict. Each asset and exchange-rate page also shows the expected range: how far
the price usually goes in the next 5, 10 and 20 sessions or rates, never which way, with what that
range has shown in the past, on the screen and on the chart. Each night the most traded stocks are
ranked by twelve-month momentum (relative strength), shown on the start page and on each asset page
with what the technique has shown.

### 2. Engine

Indicators, options pricing and greeks, payoff of multi-leg structures (travas, collars, covered
calls, butterflies, condors...), an event-driven backtester with no look-ahead by construction,
and portfolio and risk metrics. Deterministic and exact: decimal prices, integer centavos.

### 3. Strategy catalog, watchlist and signals

Declarative strategy definitions (data, not code) that can be backtested, versioned, diffed and
compared. Definitions come from standard references (Hull, B3 materials). Active strategies run
over the user's watchlist: daily ones at the close, intraday ones while the app is open; signals
land in an inbox and wait for the user's decision, including "do not enter". A user may share a
strategy read-only with every registered user, who copies it to use it.

A shared book of recipes (complete strategy definitions chosen by the move the user expects) can
be started on any asset in one click. Every night the radar reads every liquid optionable
underlying against those recipes, and each match the engine can price for one standard lot
becomes a suggestion, titled "Trava de alta com calls em PETR4" with Fetha's own voice right
under it: "Você paga R$ 1,98 e ganha até R$ 5,00 se VALE3 fechar entre R$ 14,25 e R$ 16,80 em
16/01/2027. Fora dessa faixa, perde até R$ 26,98." Suggestions are the same for every user,
ordered by a market fact (traded series), never by a
score; each can be answered with a decision, analysed, tested or opened in the builder, and is
scored at expiry so the user sees how Fetha's own suggestions age. A suggestion can be wrong.

### 4. Charts

Candles with overlays, payoff diagrams, equity curves, drawdown, distribution of returns. Charts
are the primary reading surface; numbers and charts share one visual language.

### 5. AI decision layer

On demand, one object at a time (a signal, an operation, a strategy with its backtest, a
suggestion), reasoning over engine outputs only: thesis, counter-thesis, key risks, max loss,
break-evens, invalidation conditions, confidence with justification and, for a suggestion, a
verdict in words (enter, wait, do not enter). The AI never ranks or orders suggestions. The
exception to "one object at a time" is a research, the one call behind "Obter sugestões": it reads
the set of ideas the engine re-checked and gives each a closed verdict, nothing else. Every
analysis and every recorded decision goes to a journal that is scored at its horizon (outcome,
thesis accuracy, counterfactual for "do not enter"), so the user sees their own track record, the
AI's calibration and how Fetha's suggestions aged.

### 6. Real portfolio

Fills entered by hand or imported from the spreadsheet B3's investor area exports, grouped into
operations, marked to market, with exercise and expiry outcomes proposed on expiry dates. No
broker connection, no order execution.

## Forex study module

An optional module for studying currency pairs (EUR/USD, USD/JPY...) with the same honesty as the
B3 side. The user brings their own data key (Twelve Data's free plan, or an OANDA demo or live
token for two-sided prices and each pair's rules); without one the module only explains itself.
Hourly bars are fetched on demand, never by a nightly job, within the provider's quota, and the
history grows to 24 months per pair over a few refreshes. Twelve Data's free data feeds
computations only and is never charted.

The desk at `/forex` shows, per pair, the latest close, the day's change and a reading (trend, RSI,
ATR in pips); a study account the user sets (account currency, capital, risk per operation,
leverage, slippage, spreads); the reference strategies (trend following, Donchian breakout, mean
reversion), each with its rules, its sources, its evidence ("evidência fraca" said in words) and
where it departs from the source; and a risk notice that is always on screen: leveraged forex
loses money for most retail traders (ESMA, 2018), and no forex or CFD offer is registered with
the CVM. "Buscar recomendações" runs signal checks for each enabled strategy × pair and shows the
sized ideas; each idea is stored and scored by the engine at its own exit, and a record shows how
they aged, with a count per reason and an average pnl per idea (ADR-0090). An optional AI verdict
on the ideas is a next step.

What it is not: no order, no broker connection, no real money. The study account is fictitious
and every figure is the engine's. On desktop a "Forex" entry joins the navigation once the user
has saved a key; the command search and the forex lessons in Aprender link to it for everyone.

## Core screens

1. Onboarding: registration, verification, login, terms and privacy acceptance.
2. Workstation shell: dense, data-first, dark; navigation across watchlist, signals, strategies,
   portfolio, journal and settings.
3. Structure and payoff screen: build a structure leg by leg on a live or closing chain, see
   payoff, fair value, greeks, break-evens and max loss against the risk profile, request an
   analysis, record a decision.
4. Candle chart with indicator overlays, daily and intraday timeframes, adjusted or nominal
   series.
5. Signal inbox: today's and late signals, each answered by a decision.
   Today's suggestions on the home, each with its recipe page (`/sugestoes/[id]`): decide, analyse,
   test the recipe, open the builder.
6. Strategy editor and backtest report: equity curve, drawdown, distribution, walk-forward view,
   declared limits of intraday runs.
7. Portfolio and risk dashboard: positions, operations, mark to market, limits.
8. Decision journal with scores and calibration.
9. Settings: declared capital and risk profile, provider token, layout (Workspace or
   Studio) and theme (Instrumento, Terminal, Amplo, Grafite, Ouro Negro, Fósforo, Papel), sharing, data export, account deletion.
10. Forex desk (`/forex`): pairs with their readings, the study account, the reference strategies
    and their pages, the risk notice.
11. Chat panel ("Perguntar ao Fetha") on assets, options, exchange rates (PTAX) and operations
    (held, saved or planned, suggested, or still in the builder): a conversation about what is on
    screen, answered with the engine's figures at the latest close or at the prices of now the user
    types, billed to the user's own AI key. On an exchange rate it also reads those averages and
    levels and says what their record shows. On an asset or an exchange rate it can read the expected
    range. With "Buscar na web" turned on, it may also read a list
    of trusted sites and links what it used. It can end at the simulator or at the decision form,
    both pressed by the user.

Later: strategy comparison, fills import from brokerage notes, audit log view.

## Principles that shape the product

- AI never produces numbers. Every number on screen comes from the engine.
- Strategies are data. Backtest hygiene is enforced by the engine, not by discipline.
- Tenant isolation is absolute. Reference data, the catalog and strategies a user chose to share
  are the only shared data, read-only to users.
- Privacy by design (LGPD): terms at registration, minimal storage, export and deletion, audit
  log.
- Exact numbers: decimal prices, integer centavos, Brazilian formatting.
- Dense and honest. No gamification, no upsell, no fintech-landing-page energy.

## Platform reality

Desktop-first; nearly all access from a Windows PC (Edge/Chrome) as an installed PWA. Offline:
cached shell only.

## Out of scope for v1

Fees, plans, billing, order execution, broker connections and Open Finance sync, shared
workspaces, 1- and 5-minute timeframes, native builds.
