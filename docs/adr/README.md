# Architecture Decision Records

One file per decision: `NNNN-title.md` with a short statement of context, decision and why, plus
optional considered options and consequences. Accepted ADRs are never edited; a later ADR
supersedes or amends them and says so.

| ADR  | decision                                                                                                                                                                    |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0001 | Numeric representation: decimal prices, integer centavos                                                                                                                    |
| 0002 | Option pricing: Black-Scholes-Merton, European for all series                                                                                                               |
| 0003 | No broker integration, no order execution                                                                                                                                   |
| 0004 | Backtest hygiene enforced by the engine                                                                                                                                     |
| 0005 | Decision and analysis scoring                                                                                                                                               |
| 0006 | Engine as a pure package with a frozen public interface                                                                                                                     |
| 0007 | Data providers: public B3 and Bacen backbone, per-user intraday tier                                                                                                        |
| 0008 | Strategy DSL: declarative JSON with a closed vocabulary                                                                                                                     |
| 0009 | AI decision contract: on demand, per object, engine artifacts only                                                                                                          |
| 0010 | Intraday data and strategies refresh only while the app is in use                                                                                                           |
| 0011 | Intraday backtests: persisted candles, option fills at model fair value (amends 0004)                                                                                       |
| 0012 | Strategy sharing by visibility                                                                                                                                              |
| 0013 | Engine public interface: ten methods over one market view, frozen                                                                                                           |
| 0014 | Evaluation, backtest and scoring rules (amends 0004, 0005, 0008)                                                                                                            |
| 0015 | Themes are per-user token sets; component anatomy is never themed                                                                                                           |
| 0016 | Better Auth for identity; the user account is the tenant                                                                                                                    |
| 0017 | Reference data ingestion: sources, partitioning, retries, freshness, adjustment (amends 0004, 0007)                                                                         |
| 0018 | Magic link, password reset and database-backed rate limiting (amends 0016)                                                                                                  |
| 0019 | Vertical slices inside the single Next.js app: a module owns its tables                                                                                                     |
| 0020 | Registration mode changes without a redeploy: Vercel Global Config, as in Feudo (amends 0016)                                                                               |
| 0021 | Real portfolio: fills are the only stored fact; positions, cash and operation legs are derived (qualifies 0006)                                                             |
| 0022 | Decisions on held operations are scored on the position held and the portfolio's own fills (amends 0014)                                                                    |
| 0023 | Strategy comparison and walk-forward read persisted runs; windows chosen at creation (sharpens 0013)                                                                        |
| 0024 | Account rate-limit buckets are keyed by an email hash and purged after 60 seconds (amends 0018)                                                                             |
| 0025 | The PWA caches build output only; pages and API responses never reach Cache Storage                                                                                         |
| 0026 | HTTP security headers on every response; a script-src CSP waits for nonces                                                                                                  |
| 0027 | LGPD: an access log written by read models, a per-module data export, deletion through Better Auth                                                                          |
| 0028 | Email-first registration: the password is chosen after the verification link; unverified accounts purged at 24 h                                                            |
| 0029 | Invites are spent by mailbox proof (verification link, magic link or reset), not by sign-up                                                                                 |
| 0030 | Magic-link and password-reset tokens stored hashed in `verification` (amends 0018)                                                                                          |
| 0031 | Mail sent after the response; the sign-in account bucket counts failures only (amends 0016, 0018)                                                                           |
| 0032 | Per-user caps on backtest runs in progress and on strategy versions (builds on 0018, 0020)                                                                                  |
| 0033 | Expired sessions purged nightly; session lifetime pinned at 7 days (amends 0027)                                                                                            |
| 0034 | The change-password and verify-password endpoints answer 404; password reset sets a new password (amends 0027)                                                              |
| 0035 | Documents enforce a nonce script-src from the proxy; the report-only step is skipped (amends 0026)                                                                          |
| 0036 | A signed-in gate asks existing users to re-accept a new terms version (amends 0016, 0028)                                                                                   |
| 0037 | Discarding a stuck backtest run, and listing runs in progress across strategies (amends 0032)                                                                               |
| 0038 | `fixed_fractional` sizes a net-debit structure on max(premium, bounded max loss) (amends 0013)                                                                              |
| 0039 | A typed web-authored evaluation vocabulary; `EvaluationRecord.detail` removed (amends 0013)                                                                                 |
| 0040 | B3 fees charged by instrument class: an option-premium rate beside the cash-equity rate (amends 0004, 0013)                                                                 |
| 0041 | Backtest metrics are computed over observed sessions only; the warm-up prefix is excluded (amends 0013)                                                                     |
| 0042 | The manual ingestion trigger is gated by the owner's session, not `CRON_SECRET` (#51)                                                                                       |
| 0043 | Strategies are archived, never deleted; archived ones leave the cap and sharing (amends 0012, 0032)                                                                         |
| 0044 | Entry proposals older than five sessions stay out of the inbox; the catch-up still logs them (amends 0039)                                                                  |
| 0045 | `nightly_runs`: a redacted run report recorded by every nightly run, read by a Postgres role (#220)                                                                         |
| 0046 | The guided tour is hand-built on the Popover; its dismissal is a per-user preference (#231)                                                                                 |
| 0047 | Re-evaluating a session is append-only, per user and strategy, and audited (#84, amends 0027)                                                                               |
| 0048 | Recursive indicators are read over a fixed trailing window at each evaluated candle (#239, amends 0013)                                                                     |
| 0049 | Indicator parameters are bounded where a definition is written, not where one is read (#249)                                                                                |
| 0050 | An SMA is read only when its whole window of sessions holds a candle (#250, amends 0048)                                                                                    |
| 0051 | An IV rank is read only when its whole window of sessions holds an IV point (#254, amends 0050)                                                                             |
| 0052 | Corporate-action factors are owner-entered on /configuracoes, no automatic source yet (#50, amends 0013)                                                                    |
| 0053 | The structure catalog is one file, each entry with its source and default selection (#20)                                                                                   |
| 0054 | The IV index is computed nightly from already-ingested option prices, no new source (#81, amends 0017, 0051)                                                                |
| 0055 | A daily candle is its session, read at its latest visible version (#38, amends 0013)                                                                                        |
| 0056 | Option series keep their ticker across a corporate action; strikes are point-in-time (#69, amends 0014, 0017)                                                               |
| 0057 | AI analyses: engine facts in, a checked contract out, a reserved monthly cap (#28, sharpens 0009, amends 0005 and 0006)                                                     |
| 0058 | AI analyses carry an outlook, scored by the engine at its horizon (#292, amends 0057, restores 0005)                                                                        |
| 0059 | The asset reading: engine labels from project-default thresholds (#304, amends 0013)                                                                                        |
| 0060 | Company filings come from CVM open data, mapped to tickers by CNPJ (#309, amends 0007, 0017, 0045, 0054)                                                                    |
| 0061 | Exchange rates are read-only PTAX reference series (#305, amends 0007, 0017)                                                                                                |
| 0062 | The Ibovespa level is a close-only candle under IBOV11, read nightly from B3's index service, with cash settlement wired into the portfolio (#307, amends 0007, 0017, 0054) |
| 0063 | Index options carry a price factor; premiums are reais per contract, strikes and spot stay in points (#307, amends 0013; notes 0040)                                        |
| 0064 | Recipes are shared, read-only strategy definitions chosen by expected move (#306, amends 0053)                                                                              |
| 0065 | Sentiment: filing labels, GDELT tone, a news-provider seam (#310, sharpens 0009, amends 0007, 0016, 0017, 0045, 0060)                                                       |
| 0066 | The radar reads every liquid optionable underlying against the recipes, nightly (#308, amends 0042, 0045)                                                                   |
| 0067 | Suggestions are priced radar matches, spoken in direct voice and scored like decisions (#311, amends 0014, 0057, 0058, 0066)                                                |
| 0069 | Two layouts, Workspace and Studio, and four themes carried over from Bardo and Mascate (amends 0015)                                                                        |
| 0070 | B3 options are dividend-protected, so the engine prices them with `q = 0`; no dividend source (#81, amends 0013, 0054)                                                      |
| 0071 | A third layout, Dock, floats the navigation over the page (amends 0069)                                                                                                     |
| 0072 | A suggestion is open through the next trading day, then archived (amends 0067; superseded by 0073)                                                                          |
| 0073 | A suggestion is archived when the radar reads a newer close (supersedes 0072)                                                                                               |
| 0074 | A suggestion the user has seen leaves their panel after a delay they choose (amends 0066, 0067)                                                                             |
| 0075 | "Obter sugestões" re-validates the radar's recent findings on demand (#356, amends 0066, 0067)                                                                              |
| 0076 | Fetha gives a closed verdict on each researched idea; the research is stored and each idea scored (#358, amends 0009, 0057, 0058, 0065, 0067, 0075)                         |
| 0077 | The engine computes a "today" (T+0) payoff curve next to the expiry curve (amends 0013)                                                                                     |
| 0078 | Production runs at `fetha.filx.app` and sends mail from `filx.app`                                                                                                          |
| 0079 | An operation plan is a contemplated operation plus its own rules table (#379)                                                                                               |
| 0080 | A roll chain is a linked list of operations, not a new table (#382, amends 0021)                                                                                            |
| 0081 | Learning tracks are one catalog of lessons, grouped by level and topic (amends 0059)                                                                                        |
| 0082 | The engine computes a probability of profit at expiry for a priced operation (amends 0013, 0067)                                                                            |
| 0083 | Company fundamentals come from the CVM's DFP and ITR statements, stored point in time (#408, amends 0017, 0060)                                                             |
| 0084 | Forex data is fetched on demand with each user's own provider key (amends 0007, 0068)                                                                                       |
| 0085 | A portfolio is a named ledger; paper portfolios sit beside the real one (amends 0013, 0021, 0022, 0027)                                                                     |
| 0086 | The engine proposes a rebalance toward a target allocation (#407, amends 0013)                                                                                              |
| 0087 | The Magic Formula ranks companies on engine-computed earnings yield and return on capital (#409, amends 0013, 0017, 0060, 0083)                                             |
| 0088 | Forex rules: a rule-generated 24/5 calendar behind `TradingSession`, account-currency money and three engine methods (#413, amends 0001, 0013)                              |
| 0089 | Forex strategies as data: a forex definition over the shared condition language, five indicators and `runForexBacktest` (#414, amends 0004, 0008, 0013, 0050, 0088)         |
| 0090 | The forex screen: recommendations on demand, each idea stored and scored by the engine at its own exit (#415, amends 0084, 0088, 0089)                                      |
| 0091 | Cash distributions (proventos) come from B3's listed-company service and credit portfolio cash (#410, amends 0007, 0021)                                                    |
| 0092 | Backdated paper fills and a per-session equity curve (#406, amends 0013, 0021, 0022, 0085)                                                                                  |
| 0093 | Rebalance targets, nightly proposals and applying them (#407, amends 0027, 0079, 0085)                                                                                      |
| 0094 | Chart readings by written rules, with their outcome over history against ordinary sessions (#452, amends 0013)                                                              |
| 0095 | A chat over read-only tools, with every reply checked before it is shown (#451, amends 0009, 0057, 0068)                                                                    |
| 0096 | Chart readings: read nightly over the 100 most traded tickers, drawn live, always shown with their record (#454, amends 0045, 0095)                                         |
| 0097 | The chat on an operation, at a price the investor types (#455, amends 0057, 0095)                                                                                           |
| 0098 | Optional web search in the chat: a separate call behind a query gate, quoted by source (#456, amends 0009, 0095)                                                            |
| 0099 | The chat on an exchange rate, over the PTAX series (#463, amends 0095, 0097)                                                                                                |
| 0100 | Operations for one asset, on demand: every recipe checked at its newest close (#469, extends 0075)                                                                          |
| 0101 | Moving averages, supports and resistances over an exchange rate (#472, amends 0013, 0061, 0094, 0099)                                                                       |
| 0102 | An expected price range from recent volatility, with its record (#481, amends 0013)                                                                                         |
| 0103 | Relative strength ranks stocks by twelve-month momentum, with its record (#491, amends 0013, 0045)                                                                          |
| 0104 | The dollar against its real exchange rate and the interest differential, with its record (#498, amends 0007, 0013, 0017, 0061, 0099)                                        |
| 0105 | Past splits, groupings and bonuses come from a reviewed table loaded once; the nightly run will read new ones from B3 (#496, amends 0052, 0054, 0091)                       |
| 0106 | Page reads never renew a session; the browser renews row and cookie together (#510, amends 0033)                                                                            |
| 0107 | A backtest run drives itself from the browser (#516, extends 0037 and 0064)                                                                                                 |
| 0108 | The radar says what actually happened when it has no suggestion (#514, amends 0066, 0067, 0073)                                                                             |
