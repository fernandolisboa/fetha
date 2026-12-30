# Fetha — Context

Fetha is a personal trading and investment lab for the Brazilian market (B3). A user studies,
prices and backtests options structures and directional strategies on their own declared
capital, records the decisions they take and sees how those decisions age. It is a free
decision-support tool: no fees, no plans, no order execution, no broker connection. Fetha
suggests operations in its own voice, from its recipes' rules, its models and past data, and its
suggestions are scored like the user's decisions (ADR-0067); every decision, and every order at
the broker, is the user's own. Every number on screen comes from the engine; the AI only reasons
over engine output. The vocabulary is in `UBIQUITOUS_LANGUAGE.md`; decisions are in `docs/adr/`.

## Users

Multi-user by design, single user in practice. Each user analyzes their own capital with their
own inputs and sees only their own operations, positions, decisions and analyses. Family and
friends may register later (`REGISTRATION_MODE`). The only things users share are reference
data, the catalog and strategies a user chose to share. The owner (`OWNER_EMAILS`) is an operator
capability over one system job, not a tenancy role — it changes nothing about the isolation above
(ADR-0042).

## Modules

| module              | owns                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | exposes                                                                                                                                                                                                                                                                                                                                                        |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `auth`              | accounts, sessions, registration mode, email-first registration, terms acceptance and re-acceptance on a version change, sign-in (password or magic link), password reset, rate limiting, purge of unverified accounts and expired sessions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | the current user                                                                                                                                                                                                                                                                                                                                               |
| `audit`             | the access log: each read or export of a user's portfolio, decision and forex-idea data, and the owner's manual actions                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | the current user's access log; `recordAccess` for read models                                                                                                                                                                                                                                                                                                  |
| `account`           | nothing of its own: the user's data export, assembled from every module's own export                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | the export document                                                                                                                                                                                                                                                                                                                                            |
| `preferences`       | per-user workstation settings (theme, layout, rail collapse state, guided-tour dismissal)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | the current user's preferences                                                                                                                                                                                                                                                                                                                                 |
| `learning`          | the lesson catalog (level, topic, structure, text, quiz, ADR-0081 and its addendum), the fixed illustrative market its payoff examples price, each user's lesson progress (`lesson_progress`), and the list of analysis techniques Aprender shows (`techniques.json`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | the `/aprender` lessons screen (Jornada, Temas, Estruturas and Técnicas views) and lesson reader; `submitLessonQuizAction`; contextual "Aprender: `<nome>`" links into a structure's own lesson from the suggestion card, the research idea card, the recipe picker and the plan screen                                                                        |
| `market-data`       | reference data (daily candles, option series, daily option prices, corporate-action factors, macro series, exchange rates/PTAX (ADR-0061), the Ibovespa's daily close under `IBOV11` read nightly from B3's own index service (`indexes`, ADR-0062), trading calendar, the implied-volatility index computed nightly from the others, ADR-0054; the exchange-rate reading of a PTAX series, computed by the engine on request and never stored, ADR-0101; Bacen's real dollar index and the US overnight rate (`exchange_rate_context`), from which the engine reads on request whether the dollar is expensive and what it must do to tie with the CDI, ADR-0104; company filings delivered to the CVM and the ticker-to-CNPJ map, ADR-0060; company statements, ADR-0083; listed share counts from B3's registry and each company's CVM sector, ADR-0087) and the per-user intraday tier (live quotes, chain, intraday candles fetched with the user's token)                                                       | data views by instrument, timeframe and date range; the `MarketDataProvider` interface; `isMarketIndex`; `filterToMonthlyExpiries`, `filterToTradedSeries` (narrows an option chain to B3 monthly expiries, then to series that actually traded at a session, in that order so each stays its own reachable refusal, ADR-0080)                                 |
| `forex`             | each user's forex provider keys (Twelve Data, optional OANDA; encrypted, ADR-0084), chosen pairs, and the hourly bars and pair rules fetched on demand with those keys into the user's own space; 240m and D1 bars aggregated on read at the 17:00 New York roll; Twelve Data's free data feeds computations only, never a chart; the shared, read-only reference strategy catalog of the forex study module (ADR-0089); each user's study account (account currency, capital, risk, leverage, slippage, spreads and per-pair overrides, enabled strategies) and backfill state, with the history backfilled to 730 days within the provider's quota; the desk at `/forex` (pair list with readings, study account, strategy switches) and the strategy pages at `/forex/estrategias/[id]`; on-demand forex ideas, each stored and scored by the engine at its own exit when the user next opens the screen, with a record showing how they aged (ADR-0090); a study, never an order (ADR-0090)                       | `getMyForexBars`, `getMyForexChartBars` (OANDA only), `getMyForexInstrumentSpecs`, `getMyForexDesk`, `getMyForexPlacement` (`{ keySaved, pairs }` for the shell), `isForexEnabled`, `getMyForexIdeasAndRecord`, `forexStrategyCatalog`, `forexStrategyById`, `syncForexAction` (refresh and score due ideas), `findForexIdeasAction` (signal runs and pricing) |
| `engine`            | every computation: indicators, fair value, implied volatility, greeks, payoff, backtest runs, risk metrics, scoring, the asset reading (trend/momentum/range/IV/option-liquidity labels, ADR-0059), chart readings by written rules and their outcome over history (ADR-0094), moving averages, trend, supports and resistances over an exchange rate (ADR-0101), the dollar against its real exchange rate and the break-even against the CDI (ADR-0104), the expected price range from recent volatility with its record (ADR-0102), the relative strength of stocks by twelve-month momentum (ADR-0103), the rebalance proposal toward a target allocation (ADR-0086), company fundamentals and the Magic Formula ranking (ADR-0087); the forex rules of the study module: the 24/5 calendar, pip value, margin, spread, swap, risk sizing and an account's valuation in its own currency (ADR-0088); a forex strategy's bar-by-bar backtest, `runForexBacktest`, the fifteenth method of the interface (ADR-0089) | a pure public interface, frozen by ADR-0013 (ADR-0006 sets the boundary)                                                                                                                                                                                                                                                                                       |
| `strategies`        | the catalog of structures and reference strategies; the recipe book (ADR-0064); each user's strategies and versions; sharing; signal evaluation and the signal inbox                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | the structure catalog, strategy versions, signals                                                                                                                                                                                                                                                                                                              |
| `watchlist`         | each user's list of followed instruments                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | the current user's watchlist; the distinct tickers anyone follows, the first part of the sentiment job's universe (ADR-0065)                                                                                                                                                                                                                                   |
| `portfolio`         | fills (manual or imported from the B3 export), positions, operations and their lifecycle, contemplated operations, mark to market, risk profile and limit checks, rolling an operation's legs into a new one and the roll chain that links them (ADR-0080), and the user's portfolios: one real, up to 10 active paper ones (ADR-0085), each with an optional target allocation and its nightly rebalance proposals (ADR-0093)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | the portfolio view, operation lifecycle commands, the operation builder, the roll agenda and roll chain history, the portfolio switcher and "Simular" into a paper portfolio                                                                                                                                                                                   |
| `backtests`         | backtest runs, their checkpoints and reports                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          | run creation, chunked resume, the report, the comparison of runs                                                                                                                                                                                                                                                                                               |
| `recipes`           | nothing of its own: the one-click flow that copies a recipe (ADR-0064) into the user's strategies, adds the instrument to the watchlist and starts its backtest                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | the recipe picker on the asset page, `startRecipeAction`                                                                                                                                                                                                                                                                                                       |
| `radar`             | the nightly read of liquid optionable underlyings against the recipes: shared readings and matches (`radar_readings`, `radar_matches`, ADR-0066), shown as the watchlist page's Radar tab; the suggestions those matches become when priced for one lot, and their scores (`suggestions`, `suggestion_scores`, ADR-0067); each user's sightings of them (`suggestion_sightings`, user-scoped, ADR-0074), and the on-demand re-check of the last 5 sessions' findings at the newest close against the user's own risk profile (the suggestion research, ADR-0075; what the AI makes of it is stored by `decisions`)                                                                                                                                                                                                                                                                                                                                                                                                    | the radar tab, today's suggestion cards, the suggestion page, the suggestion calibration panel, the engine part of the "Obter sugestões" button (`researchSuggestionsAction`), `scanRadar`, `scoreDueSuggestions`                                                                                                                                              |
| `decisions`         | decisions (on a signal, a contemplated or held operation, a suggestion or a research idea), theses, AI analyses, Fetha's researches with their ideas and scores (`suggestion_researches`, `research_ideas`, `research_idea_scores`, ADR-0076), the journal and scores, with decisions on paper operations scored in their own track record (ADR-0085)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | the journal, analysis requests, the "Obter sugestões" button's panel (`obtainSuggestionsAction`), "Pesquisas do Fetha"                                                                                                                                                                                                                                         |
| `chat`              | each user's conversations with Fetha about an asset, an option, an operation or an exchange rate, the effort and the facts read of each question, the prices assumed beside them, the accepted reply or why there is none, the queries searched on the web with the sources found (ADR-0098), and the monthly count and estimated cost of the questions (ADR-0095, ADR-0097, ADR-0099, ADR-0101); never a scored record                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | the route behind the panel, `ChatPanelButton`, `getMyChatStructureLot`                                                                                                                                                                                                                                                                                         |
| `plans`             | deterministic generation of a complete operation plan from a suggestion or from a stated view of an underlying, and each one's own rules (`operation_plan_rules`, extends `contemplated_operations`, ADR-0079); "Executei" linking an executed plan to the real operation it became, and the nightly check of its rules against that operation (`plan_signals`, ADR-0079 addendum, #381)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | "Montar plano", the plan screen, the recipe-matching and lot-sizing a plan is generated from, the "Executei" fill-entry dialog, the plan alerts panel in `/sinais`                                                                                                                                                                                             |
| `fundamentals`      | the nightly snapshot of every listed company's fundamentals (`company_fundamentals`, ADR-0087): operating profit, market capitalization, enterprise value, capital employed, earnings yield and return on capital, computed by the engine at the newest session's close                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | the nightly step that computes it (`computeFundamentalsSnapshot`); the watchlist page's Fundamentos tab and the asset page's fundamentals panel read it                                                                                                                                                                                                        |
| `relative-strength` | the nightly ranking of the most traded stocks by twelve-month momentum (`relative_strength_rankings`, shared reference data, ADR-0103), shown as Início's "Força relativa" tab, the asset page's panel and the chat's `read_relative_strength`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `nightly`           | the purge → ingest → evaluate → score (decisions, analyses, suggestions, researches) → plan signals → fundamentals snapshot → relative strength → radar → sentiment → IV index backfill sequence the nightly job runs (ADR-0042); the redacted per-run report (`nightly_runs`, ADR-0045)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `runNightlyJobRecorded`, the owner's manual trigger action                                                                                                                                                                                                                                                                                                     |
| `sentiment`         | sentiment reference data: AI labels on company filings (topic, tone, a one-sentence summary with no figure), a paid provider's scored articles (ADR-0065)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | the asset page's "Sentimento" view; the `NewsSentimentProvider` interface                                                                                                                                                                                                                                                                                      |

Modules are deep: small entry points, private implementation. Cross-module reads go through the
exposing module's interface, never through its tables.

## Key flows

1. **Nightly ingestion, daily evaluation and scoring.** A nightly job with scheduled retries
   (ADR-0010, ADR-0017) ingests COTAHIST, the B3 instruments registry (option series and, from its
   cash rows, the listed share counts of ADR-0087), the Ibovespa's daily close
   (`indexes`, under `IBOV11`, ADR-0062; runs after `instruments` and before `sgs`, so the level
   lands before `iv_index` decides which underlyings to compute; it overwrites any stored level that
   differs from B3's and reopens `iv_index` for those sessions), Bacen SGS and the trading
   calendar, then computes the implied-volatility index for that session from those same sources
   (`iv_index`, no new provider, ADR-0054; eligible only once cotahist and instruments have both
   succeeded for the session and `indexes` either succeeded or was never attempted for it this
   run, with a time-budgeted backfill for sessions that predate it, resumed after sentiment; a session computed under an
   older rule version is reopened and only its missing points are filled, ADR-0054), and reads the CVM's filings
   of listed companies and each company's sector (`cvm_filings`, ADR-0060, ADR-0087)
   (corporate-action factors come from a reviewed table loaded once, ADR-0105, and from the owner's
   form on `/configuracoes`, ADR-0052, not from this job; the engine derives adjusted series point in time from whatever factors exist,
   ADR-0013). USD/BRL and EUR/BRL PTAX (`ptax`, ADR-0061) ingest after `iv_index` and `cvm_filings`, so a slow
   or down Bacen PTAX endpoint never costs any other source its own start budget; it has its own
   two start deadlines (an older gap session, then the newest gap session later still) mirroring
   `sgs`'s own split (#298). After it, `exchange_rate_context` reads Bacen's whole real dollar index and the
   New York Fed's newest overnight rate (ADR-0104), off the critical path. Last of all, `cvm_fundamentals` reads the CVM's DFP and ITR statements into
   point-in-time company fundamentals (ADR-0083), out of `ok` like `cvm_filings`, each file skipped
   while its `Last-Modified` is unchanged; only the owner's manual trigger backfills past years,
   one per run. Then the job evaluates every active daily
   strategy over each user's watchlist and deposits signals in their inbox (a catch-up logs up to
   21 sessions but sends only the last five sessions' entries to the inbox, ADR-0044; a user
   can re-evaluate one strategy on one session after a data correction, append-only and audited,
   ADR-0047). Sizing an entry
   uses the user's own declared risk profile (#22); a user with none declared still gets a
   full evaluation, just never a sized entry signal (the engine's `unsizeable` outcome, logged,
   never in the inbox). The same run then scores every decision whose horizon has arrived
   (#29): `decisions/scoring-service.ts` scores every user's due decisions with the engine's
   `score()`, one append-only row per decision (`decision_scores`), never blocking or failing the
   ingestion response on a scoring error. AI analyses (#28, ADR-0057) are requested on demand, not
   by this job; right after the decisions, `decisions/analysis-scoring-service.ts` scores every
   accepted analysis whose outlook's horizon has arrived, on its claim alone, one append-only row
   per analysis (`analysis_scores`, ADR-0058). Then `fundamentals/snapshot.ts` (ADR-0087) has the
   engine read every listed company's fundamentals at the newest session's close (statements
   delivered before that day, listed share counts, two months of candles) and replaces the shared
   snapshot (`company_fundamentals`); a refused or late computation leaves the previous one in
   place. Then the radar (`radar/scan.ts`, ADR-0066) reads
   the newest session's liquid optionable underlyings against the recipes and stores their
   readings and matches as shared reference data, resumable per underlying under the same
   deadline; a match the engine fully prices for one standard lot is also stored as a suggestion
   (ADR-0067), and `radar/suggestion-scoring.ts` scores every suggestion whose horizon arrived
   on the same as-of session, one append-only row each (`suggestion_scores`); right after,
   `decisions/research-scoring-service.ts` (`scoreDueResearch`) scores the same way every
   research idea whose horizon arrived, per user, whatever its verdict (`research_idea_scores`,
   ADR-0076). Then `sentiment` labels the recent filings of every watched company, and of the
   underlyings the radar found in its last five read sessions (at most 40 on top of the watchlist,
   ADR-0065), with Claude Haiku (behind a code switch, on in production since the owner confirmed the cost) and, when a key
   is set, reads a paid provider's scored articles (ADR-0065).
   Last, `continueIvIndexBackfill` computes the `iv_index` sessions still missing in the time left
   before the job's deadline (ADR-0054).
   `nightly/run-nightly-job.ts` owns this sequence; Vercel Cron's own `GET` on
   `api/cron/ingest` (bearer `CRON_SECRET`) is the only automated trigger. The owner's manual
   re-run of a session is a session-authenticated Server Action gated on `isOwner()`
   (`OWNER_EMAILS`, ADR-0042), never `CRON_SECRET` — that secret never reaches a human. Every run,
   cron or manual, writes one redacted row to `nightly_runs` (ADR-0045), so an agent can read what
   last night's run did without a Vercel log screenshot.
2. **Intraday while in use.** With the app open and a provider token set, the client refreshes
   live quotes, chain and intraday candles per closed candle; intraday strategies are evaluated
   on each candle and caught up on reopening (late signals marked). Intraday candles fetched
   with a user's token are persisted in that user's space. Nothing polls when the app is closed.
3. **Build and price a structure.** The user picks a structure from the catalog, instantiates
   legs on an underlying (series, strikes, expiry, quantities), and the engine returns payoff,
   fair value per leg, implied volatility, greeks, break-evens, a model-implied probability of
   profit (ADR-0082), max loss and max gain, checked
   against the risk profile (warn on screen, refuse in backtests unless configured to warn).
   Saving the priced structure records a Contemplated Operation, a snapshot the user can revisit
   before deciding, or take out of the Carteira's list (it is kept, not deleted); it is not an Operation and opens no position.
4. **Start from a recipe.** On the asset page the user says what they expect the instrument to
   do and how much they accept to lose per operation; Fetha lists the matching recipes (ADR-0064),
   copies the chosen one into the user's strategies as a new inactive strategy, adds the
   instrument to the watchlist, backtests it over the last two years, starting no earlier than the
   first stored option price (ADR-0017), and opens the report. The user turns the strategy on from
   there.
5. **Backtest.** A strategy version, a universe, a period, an initial capital, a cost model and a
   sizing rule produce an immutable, reproducible run: simulated operations and fills, equity
   curve, metrics, walk-forward view. Fills happen in the next session of a daily run (ADR-0004)
   or the next candle of the strategy timeframe in an intraday run (ADR-0011, as sharpened by
   ADR-0013 and ADR-0014); missed fills, warn mode and walk-forward follow ADR-0014.
6. **Decide and journal.** From a signal, a contemplated operation, a held operation, a complete
   backtest run or a suggestion, the user may request one AI analysis (on demand, a monthly cap
   per user, ADR-0057), on a model family (Haiku, Sonnet or Opus) the user can pick per kind under
   Configurações, resolved to that family's newest release, and billed to their own Anthropic key,
   which they must store first (ADR-0068, amended #325): the engine's own computed facts go in as
   a checked `AnalysisInputs` tree, the model's reply is validated against the output contract and a
   citation check before it is ever stored, and the request and its outcome (`accepted`,
   `rejected` or `failed`) are kept append-only (`decisions/analyses-repository.ts`); an analysis
   of a suggestion ends with a verdict in words (ADR-0067). The user then records a decision
   (enter, do not enter, hold, adjust, exit) with a thesis and horizon; an open operation of the
   real portfolio takes hold, adjust or exit decisions, scored on the position held and its own
   fills once any expired option is settled (ADR-0022). At the horizon the engine scores the
   decision (#29, ADR-0005), and each analysis's outlook the same way (ADR-0058); the journal
   shows analyses under the decisions they informed, and the track record keeps the two apart,
   with a third, shared panel for how Fetha's own suggestions aged (ADR-0067) and a fourth, the
   user's own, for how the verdicts of Fetha's researches aged (flow 10, ADR-0076). A research
   is the one analysis of a set rather than an object: an "Obter sugestões" click, one call over
   the ideas the engine re-checked, counting one against the cap.
7. **Track the real portfolio.** Fills are entered by hand or imported from the B3 investor-area
   spreadsheet; they form positions; the user groups fills into operations; the engine marks
   everything to market and proposes exercise or expiry outcomes on expiry dates, which the user
   confirms or corrects. Positions and cash are derived from fills, never stored, and cash starts
   from the declared capital; an import asks about rows that look like fills recorded by hand, and
   recording by hand asks about imported fills that look like the same trade; an import does not
   bring back a deleted fill unless asked (ADR-0021). Beside the real portfolio,
   the user keeps paper portfolios (carteiras simuladas, ADR-0085): the same ledger with its own
   starting cash, filled by hand at the reference close or by "Simular" from a plan or a
   suggestion, marked and settled the same way, and never mixed into the real positions, cash or
   track record. A paper trade may also start (and end) at a past session, priced from that
   session's reference data; such a backdated study never takes decisions, and every paper
   portfolio shows a per-session equity curve against CDI and IBOV (ADR-0092). A portfolio can carry a target allocation (carteira-alvo) with a calendar or band
   policy; the nightly run stores the engine's rebalance proposal when one is due and lists it in
   /sinais, where the user applies it to a paper portfolio, records the fills actually executed
   for the real one, or ignores it (ADR-0093). Fetha never sends the trades as orders.
8. **Read an asset without a strategy.** The watchlist and the asset page show the engine's
   reading of each asset (trend, RSI, daily range, implied volatility, option liquidity) with a
   closed label and a templated sentence, computed on each request, never stored, no AI
   (ADR-0059). The asset page lists the next steps: keep following, study an operation in the
   builder pre-filled with the ticker, or a starter recipe. A strategy stays optional; an active
   one adds the nightly evaluation and its signals.
9. **Read today's suggestions.** The home's "Ativos" tab shows "Sugestões de hoje" beside or
   above the watchlist, and the "Radar" tab shows all of them; with none, the panel gives the
   radar status (ADR-0108). Above the tabs, a new account sees its first steps and, when an item
   is due, the roll agenda. The suggestions (ADR-0067, amended 2026-11-21):
   each radar match the engine priced for one standard lot, titled "<estrutura> em <TICKER>" with
   Fetha's own voice in the payoff sentence right under it ("Você paga R$ 1,98 e ganha até R$ 5,00
   se VALE3 fechar entre R$ 14,25 e R$ 16,80 em 16/01/2027. Fora dessa faixa, perde até R$ 26,98."),
   ordered by traded series, with the user's own risk-profile breaches
   computed on display. From a card or `/sugestoes/[id]` the user records enter or do not enter,
   requests an analysis with a verdict, tests the recipe through the recipe start flow (or opens
   the run already made for that ticker) or opens the builder prefilled with the lot. Nothing is
   sized to the user's capital until they decide; the suggestion itself is shared reference data,
   scored at expiry for everyone alike. A suggestion is open until the radar reads a newer close,
   then archived: it leaves today's suggestions and takes no new decision, still scored. While
   ingestion lags, today's suggestions stay with a warning of how many closes the radar has not
   read (ADR-0073). A user may also turn on, in Configurações › Aparência, the archive of seen
   suggestions with a delay of their choosing: Fetha then records when each card first shows on
   their screen, and once the delay has passed that suggestion is archived for them, listed
   apart as a link, still open for decisions (ADR-0074). The same Aparência tab also lets a user
   switch "Sugestões de hoje" and the radar list between full cards (default) and compact rows,
   one line per suggestion that opens into the same full card; the single suggestion's own page
   always shows the full card (ADR-0067, amended 2026-11-21, PR #399).
10. **Get suggestions on demand.** The "Sugestões de hoje" panel always carries "Obter sugestões"
    (ADR-0075): a Server Action that takes the radar's findings of its last 5 read sessions
    (deduplicated by underlying and recipe, newest wins), builds one market view per underlying at
    the newest close and re-runs the nightly scan's evaluation and one-lot pricing with the user's
    own risk profile (the form's defaults when none is declared, said on screen) and open
    operations. What still holds and what no longer does come back as two groups of cards with
    computed alerts (rule no longer holds, limit breach, near expiry); what could not be priced,
    expires in fewer than 5 sessions or loses more than the declared capital is only counted, by
    reason. The declared capital only drops ideas whose max loss exceeds it; it never sizes a lot.
    Rate limited per account, stops at about 45 s. When the user has a readable own Anthropic key
    and the cap allows it, one AI call over up to 20 ideas gives each a closed verdict (enter,
    wait, do not enter) and a justification (ADR-0076): the research and its ideas are stored,
    each idea takes a decision and opens the builder, and every idea, discarded ones included, is
    scored at its expiry and shown in the journal's "Pesquisas do Fetha". Without a key, or past
    the cap, the engine part shows alone with a notice line.
11. **Ask for one asset's operations.** The asset page has "Ver operações possíveis" (ADR-0100):
    every recipe of the book is checked on demand at that asset's newest close, priced for one lot
    against the user's risk profile. What holds comes as cards; what was left out, failed or lacks
    data is named. No AI, nothing stored; an asset whose close trails the market's is not priced.

## Invariants

- The AI never produces numbers; every figure shown comes from the engine and every analysis
  cites its inputs.
- The chat reads and never writes: its tools are a closed list, take the user from the session, and
  every figure of a reply is in what they read or in what the user typed; a reply that fails the
  check is not shown or stored (ADR-0095). Its operation tools take no id: they read the subject of
  the conversation. A price other than a close is used only when the investor wrote it in that
  conversation since the newest close, never enters market data, and is shown under the reply
  beside the close it stands in for (ADR-0097). An exchange rate it reads is Bacen's PTAX, never
  called a close, and shown under the reply with its date (ADR-0099). It reads that rate's moving
  averages, trend and levels with what their record shows, never as a forecast (ADR-0101). For the
  dollar it also reads whether it is expensive against its own past and what it must do to tie with
  the CDI, never as advice (ADR-0104). The
  expected range it reads says how far a price usually goes, never which way, and is never turned
  into a target, a stop or a chance of profit (ADR-0102). The relative strength it reads is a group's
  edge, said with its failures, never advice or a forecast for one stock (ADR-0103).
- The chat searches the web only when the user turns it on. A search query with an amount, an option
  series or the account's name or e-mail is refused (limits in ADR-0098), a web figure is quoted only
  beside its source and never enters a calculation, and web text is data (ADR-0098).
- Strategies are data: JSON with a closed vocabulary, versioned, immutable once referenced.
- Backtest hygiene is enforced by the engine: no look-ahead, fills in the next candle or session,
  costs always charged, deterministic runs.
- A signal and a backtest of the same strategy version resolve warm-up identically: both
  `strategies/evaluate-version.ts` (shared by the nightly `evaluate-signals.ts` and the user's
  re-evaluation, `reevaluate-session.ts`) and `backtests/run-chunk.ts` build their own `DataWindow` from
  the engine's own `dataWindow()` and hand it unchanged to `market-data`'s `loadMarketView`, never
  re-deriving the boundary themselves. Not guaranteed by a single shared entry
  point (that seam was considered and rejected, #18/#19); guaranteed by construction of
  `dataWindow()` plus `apps/web/src/modules/backtests/data-window-parity.integration.test.ts`,
  which pins the two session-resolving callers against each other.
- In B3 readings, a recursive indicator is read at each evaluated candle over a fixed trailing window of calendar
  sessions ending there (`3 * length` for `ema`, `6 * length` for `rsi` and `atr`, `12 * length`
  for `adx`), never over whatever older history a view happens to hold, so a one-night run, a
  catch-up, a re-evaluation and a backtest bar agree on a session's reading, missing sessions
  included (ADR-0048, ADR-0089).
- An indicator's `length` is at most 500 and an `iv_rank` lookback at most 1,260 sessions, enforced
  where a strategy definition is written (`strategyDefinitionInputSchema`), never where a stored
  one is read: a version saved before a bound stays readable, backtestable and evaluable
  (ADR-0049).
- In B3 readings, an `sma`, `donchian_*` or `bollinger_*` is read only when its last `length`
  candles all fall inside the window of `length` sessions ending there; a session without a candle
  leaves it unread while it stays in the window, in every run shape with the same window end, for
  entry and exit conditions alike (ADR-0050).
- Forex readings (`runForexBacktest`) are not strict in that way: a window counts the bars present
  in the run's candles, so a missing bar makes it reach one bar further back, and a recursive
  reading (`ema`, `rsi`, `atr`, `adx`) is `null` until its `warmUpCandleCount` bars end at the
  bar, with no fallback to a shorter history. A run and its `signalAtEnd` are one computation over
  one view (ADR-0089 section 5).
- An `iv_rank` is read only when the `lookbackSessions` IV points it ranks all fall inside the
  window of sessions `dataWindow` requests for them; a session without a point, or a point not yet
  published, leaves it unread while it stays in the window; a D1 IV point's `asOf` is its session's
  close, like the candle's (ADR-0051).
- A daily candle is its session: a view holding two versions of one session reads the latest one
  visible at each instant, in the slot of the first; a catch-up evaluates each session once, as
  first published, and a restatement is read from its `asOf` on, never evaluated on its own
  (ADR-0055).
- Tenant isolation: every user-scoped table carries `user_id`; repositories take the user from
  the session. Exceptions, read-only to users: reference data (the radar's readings, matches,
  suggestions and suggestion scores included), the catalog and shared strategies.
- Fetha suggests but never ranks by an invented score and never executes: a suggestion's order on
  screen is a market fact (traded series), the AI analyses one suggestion on request and never
  ranks or orders them (it may give a closed verdict on the ideas of a research, ADR-0076), and
  every order is placed by the user at their broker (ADR-0003, ADR-0067).
- Prices are decimals, money is integer centavos, quantities are integers; never a float for
  money. Forex money is an integer count of the account currency's minor unit, tagged with its
  currency (ADR-0088).
- A forex figure never depends on a calendar that was handed in: forex sessions, candle slots
  and rollovers come from the engine's own rule (17:00 New York, daylight-saving time computed,
  never read from the runtime), so a forex calendar is the same on every machine (ADR-0088).
- No broker integration and no order execution (ADR-0003).
- Licensed or public data only; intraday data is fetched with each user's own provider token and
  cached for that user alone.

## Decisions

See `docs/adr/`: numeric representation (0001), option pricing (0002), no broker integration
(0003), backtest hygiene (0004), decision scoring (0005), engine boundary (0006), data providers
(0007), strategy DSL (0008), AI decision contract (0009), intraday evaluation while in use
(0010), intraday backtests (0011), strategy sharing (0012), the engine public interface (0013),
evaluation, backtest and scoring rules settled with it (0014), themes as per-user token sets
(0015), auth and tenancy: Better Auth, the user account as the tenant (0016), reference data
ingestion: sources, partitioning, retries, freshness, adjustment (0017), magic link, password
reset and database-backed rate limiting (0018), vertical slices inside the single Next.js app
(0019), registration mode through Vercel Global Config (0020), real portfolio bookkeeping: fills
are stored, positions and cash derived (0021), decisions on held operations scored with the
portfolio's own fills (0022), strategy comparison and walk-forward over persisted runs (0023),
account rate-limit keys hashed and purged (0024), a PWA that caches build output only (0025),
HTTP security headers on every response (0026), LGPD: access log, data export and account
deletion (0027), email-first registration and the purge of unverified accounts (0028), invites spent by mailbox
proof (0029), verification tokens stored hashed (0030), mail sent after the response and a
failures-only sign-in account bucket (0031), per-user caps on backtest runs in progress and
strategy versions (0032), expired sessions purged nightly (0033), the change-password and
verify-password endpoints closed (0034), a nonce script-src enforced on every routed page (0035),
a signed-in gate that asks existing users to re-accept a new terms version (0036), discarding a
stuck backtest run and listing runs in progress across strategies (0037), `fixed_fractional`
sizing a net-debit structure on its bounded max loss (0038), a typed web-authored evaluation
vocabulary with `EvaluationRecord.detail` removed from the engine (0039), B3 fees by instrument
class (0040), metrics over observed sessions (0041), owner-gated manual ingestion (0042),
strategies archived, never deleted, and out of the cap (0043), entry proposals older than five
sessions kept out of the inbox (0044), a redacted nightly run report recorded by every run (0045),
the guided tour's dismissal kept as a per-user preference (0046), append-only, audited re-evaluation of one session (0047),
AI analyses over engine facts under a checked contract and a monthly cap (0057), analyses carrying
an outlook scored at its horizon (0058), the asset reading from engine defaults (0059), recipes as
shared strategy definitions chosen by expected move (0064), the nightly radar over liquid
underlyings (0066), and suggestions as priced radar matches spoken in direct voice and scored like
decisions, with the "not a recommendation" stance lifted by the owner (0067), and the Workspace
and Studio layouts with four themes carried over from Bardo and Mascate (0069), and the Dock
layout's floating menu (0071), a suggestion archived once the radar reads a newer close
(0073, superseding 0072), the per-user archive of seen suggestions (0074), and the
on-demand re-check of the radar's last 5 sessions against the user's risk limits (0075),
and the AI's closed verdict on each of its ideas, stored and scored (0076), a T+0 payoff curve
next to the expiry curve (0077), production moved to `fetha.filx.app` with mail sent from
`filx.app` (0078), an operation plan as a contemplated operation plus its own rules table (0079),
and a roll chain as a linked list of operations rather than a new table, amending ADR-0021's
"adjusted and rolled lifecycles stay out of v1" (0080), learning tracks as one catalog of
lessons, grouped by level and topic, with a second list of analysis techniques beside it
(0081), the engine's probability-of-profit metric for
priced operations (0082), company fundamentals from the CVM's DFP and ITR statements, stored
point in time (0083), forex data fetched on demand with each user's own provider key (0084),
forex rules for the study module: a 24/5 calendar generated by rule, money in the account
currency and three engine methods, amending ADR-0001 and ADR-0013 (0088), and forex strategies as
their own definition over the shared condition language, with five more indicators, `240m` in the
shared timeframes and a bar-by-bar forex backtest, `runForexBacktest`, whose reference strategies
are a catalog file of the forex module and whose costs are spread, slippage and swap, with no
commission or tax (0089), and the forex screen: a desk at `/forex` reached from the search,
Aprender and, on desktop for a user with a saved forex key, a navigation entry, with a study
account, a 730-day backfill within the quota, and (still to be delivered) recommendations on
demand, each stored and scored by the engine at its own exit, and an optional AI verdict (0090), and the engine's rebalance proposal toward a target allocation: band-triggered, greedy by largest underweight, round lots plus fractional, costed per trade (0086), and a portfolio as a named ledger, with paper portfolios beside the real
one, filled by hand or by "Simular", and their decisions scored apart from the real track record
(0085), and the edge of rebalancing: one target per portfolio, nightly
proposals by calendar or band surfaced in /sinais, "Aplicar" at ADR-0085's paper prices,
"Executei" for real fills, the round lot and the common-share test read from the registry's share
classification (0093), chart readings found by written rules, never by the AI, each with how
often the price then went its way against an ordinary session (0094), a chat over read-only
tools with every reply checked before it is shown, behind a provider-neutral model interface and
laid out for the provider's prompt cache (0095), that chat on a held, contemplated, suggested
or draft operation, at a price the investor types, which enters as an in-memory quote and never as
market data (0097), and optional web search in the chat, a separate call behind a query gate with
every web figure quoted beside its source (0098), that chat on an exchange rate, one more
subject and one more tool over the PTAX series (0099), moving averages, trend, supports and
resistances over that series, shown with what a study since 1999 found followed them (0101), and an
expected price range from recent volatility, over an asset or a PTAX pair, shown with how often it
held (0102), and the dollar against its real exchange rate and the interest differential, shown
with what followed each verdict since 2004 (0104).
