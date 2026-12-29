---
status: accepted
date: 2026-12-03
---

# The forex screen: recommendations on demand, each idea stored and scored by the engine at its own exit (#415, amends 0084, 0088, 0089)

**Status note (2026-12-09).** Accepted; all three parts are delivered — part 1 (the forex desk) on
`claude/project-thread-9t6blp-415`, part 2 (recommendations) across two PRs, part 3 (the AI
verdict) on `claude/project-thread-kbv3q9` (Delivery). Where a part's code settled a detail
differently from the first draft, the sections below say what shipped; where the code and this
text differ, the code is the fact.

## Context

#412 (ADR-0084) fetches each user's forex bars on demand with their own key, #413 (ADR-0088)
fixed the forex rules and `priceForexOperation`, and #414 (ADR-0089) added forex strategies as
data, `runForexBacktest` with its `signalAtEnd`, and a catalog of three reference strategies. No
screen shows any of it: today the module is a settings tab (`/configuracoes/forex`: keys, pairs,
"Atualizar agora"). #415 asks for the module screen, an on-demand "Buscar recomendações" that
lists sized ideas in Fetha's own voice, an honest record that scores every idea at its own exit,
an optional AI verdict and a place in the navigation. The owner settled: no nightly job and no
daily recommendation; Twelve Data bars feed computations only and are never charted; keys are per
user and encrypted; forex is a study module with no order and no broker connection; Fetha speaks
in its own voice; no paid resource.

What the code holds on `main` (`9e4a228`), and constrains this design:

- `refreshForexData` (`forex/refresh.ts`) plans with `planRefresh` (`refresh-plan.ts`): one
  request per stale pair, the stalest first, never more than the Twelve Data credits left this
  minute (8) and today (800), booked in `forex_provider_calls` under a per-user advisory lock
  before any request goes out (`ForexRepository.reserveCredits`). The lock covers the
  reservation, not the fetch. A pair never fetched asks for one 5,000-bar page; the adapters only
  ask for the newest `count` bars, so the cache never grows past one page (about 208 sessions)
  except by refreshing over time.
- `setForexPairsAction` refuses an empty list and a `null` list reads as the default eight pairs
  (`DEFAULT_FOREX_PAIRS`, `USDBRL` included), so a user can never have zero pairs.
- `assetReading` (ADR-0059) is B3-shaped: it reads `view.calendar`, rounds to `PRICE_SCALE`
  (two decimals) and labels `atrShare` with stock-calibrated bands (1.5% and 3.5%). `indicators`
  takes `instrument?` and answers at the pipette scale (ADR-0089 section 2).
- PTAX for `USDBRL` and `EURBRL` is shared reference data in `exchange_rates` (ADR-0061),
  ingested nightly from Bacen for every user.
- The shell has seven destinations (`shell/destinations.ts`), the phone tab bar is a hard
  `grid-cols-7`, `shell.spec.ts` counts seven on desktop and on a 390px phone and asserts each
  phone cell is at least 44px wide, and `guideSections` maps the seven. The command search has
  no page group: it searches instruments, option series and strategies on the server, plus a
  local, pure match for the two exchange rates (#305).
- E2E replays B3 instrument registries from `E2E_B3_INSTRUMENTS_DIR`, a variable ignored on a
  production deployment or database (`readE2EInstrumentsRecordingsDirectory`). Nothing replays a
  forex provider; `forex.spec.ts` stops at a key that fails the shape check.

The cost that shapes everything (ADR-0089 section 5, measured on one core of the development
machine): the reference strategies over 20,000 walked bars take 8.8 s (trend, 29.6M work units),
7.9 s (Donchian, 10.9M) and 66.1 s (mean reversion, 108.16M); the slowest admitted run,
`rsi(1..21)` over 20,000 walked `60m` bars, 85 s. Per walked bar that is about 0.44 ms, 0.40 ms
and 3.3 ms. A full cache (730 days) holds about 518 sessions: 520 `D1` bars, 3,110 `240m` bars,
12,430 hourly bars per pair.

## Decision

### 1. Placement (decided by the owner on 2026-12-03): `/forex`, a conditional entry on desktop, search and Aprender

The module is a vertical slice at **`/forex`** (ADR-0019), with strategy pages at
`/forex/estrategias/[id]`. It is reachable three ways:

- **Command search.** A local, pure match like the exchange rates' (#305), `matchForexModule` in
  `shell/search.ts`: a query of two or more characters, accents folded, that starts one of
  `forex`, `fx`, `cambio` or `moedas`, or that names a pair in the user's list (`EURUSD` or
  `EUR/USD`), offers "Forex" in a "Módulos" group, linking to `/forex`. Shown with or without a key
  (the page explains the setup).
- **Aprender.** The forex topic's section and the lessons `what-is-forex` and
  `forex-strategy-evidence` link "Abrir o módulo Forex".
- **A navigation entry only for a user with a saved key** (`configured`, not `readable`: an
  unreadable key still needs the page that explains it). `destinations()` keeps exactly seven
  (the tab bar, `guideSections` and their tests read it unchanged). A new
  `navigationDestinations({ forex })` returns the seven, plus `{ href: "/forex", label: "Forex" }`
  after "Estratégias" when `forex` is true; the rail, the Studio header tabs (`top-nav.tsx`) and
  the Dock's floating menu (`dock.tsx`) render it. `app/(shell)/layout.tsx` reads
  `getMyForexPlacement()` from the forex entry point: one indexed read of the user's
  `forex_settings` row, memoized per request with React `cache`, selecting no ciphertext, that
  answers `{ keySaved, pairs }` (the search needs the pair list with or without a key, so a
  boolean `hasForexKeySaved()` would have meant a second read). The layout passes
  `forex={{ entry: keySaved, pairs }}` into `AppShell`, as it already injects the search sources
  (`ARCHITECTURE.md`; since 2026-12-29 the search is fetched instead, ADR-0095 amendment): `shell` never imports `forex`. The read is fail-soft like the market bar's:
  a failure hides the entry and leaves the search on the module's names, never the shell.
  `isActiveDestination` lights the entry on `/forex` and below.
- **Phones keep seven.** The phone tab bar (Workspace and Studio under 768px, Dock's floating tab
  bar) does not grow: eight cells at a 320px viewport are 40px, under the 44px the shell asserts.
  On a phone the module is reached from the search and Aprender. The owner works from a desktop
  PWA (CLAUDE.md), so the asymmetry costs little.
  Amended 2026-12-29 (#511): seven labelled cells do not fit at 320px, so the phone bar is four
  cells plus a "Mais" menu with Estratégias, Aprender and Configurações. `destinations()` still
  returns seven and Forex stays out of the bar and of "Mais", as placed here.

The owner chose this placement on 2026-12-03 from three written out; it shipped as part 1, slice 6. The two not taken stay as considered options:

- **A fixed eighth destination**: `destinations()` gains `/forex` for every user, `guideSections`
  gains a forex entry, the rail and header show it without a key (the page then shows only the
  setup), and the phone tab bar needs its own answer at 320px (an icon row that scrolls, or a
  "Mais" cell), with `shell.spec.ts` counting eight.
- **A tab under Estratégias**: the routes move to `/estrategias/forex` and
  `/estrategias/forex/[id]`, the strategies page gains shadcn `Tabs` ("Opções e ações" | "Forex"),
  no shell file changes, "Estratégias" stays lit, and the search and Aprender links point there.

### 2. The screen

Structure only, within `DESIGN.md` (page = overline + headline + chips + actions; content grid
`minmax(0, 1fr) 320px`; hairline panels; one primary action). English source strings with
pt-BR shipped, through `/better-portuguese`.

**Header.** Overline "Estudo", headline "Forex", chips for the source ("Twelve Data · só
cálculos" or "OANDA · practice|live") and the account ("Conta em USD · US$ 10.000,00"), actions
"Buscar recomendações" (the primary action) and "Chaves e pares" (link to `/configuracoes/forex`).
Part 1 ships no "Buscar recomendações": its primary action is "Atualizar dados", the existing
refresh (`refreshForexDataAction`), which the desk also runs once when it opens with a usable
key; part 2 replaces that button with "Buscar recomendações" (section 5).

**Risk notice**, always visible under the header, compact, with a link to the lesson
`forex-regulation-in-brazil`:

- en: "Leveraged forex loses money for most retail traders: ESMA found 74% to 89% of retail CFD
  accounts lose money (2018). No forex or CFD offer is registered with the CVM, so no broker may
  offer it to retail investors in Brazil. Fetha sends no order: this is a study."
- pt-BR, as shipped after the `/better-portuguese` pass: "O forex alavancado faz a maioria dos
  investidores de varejo perder dinheiro: segundo a ESMA (2018), de 74% a 89% das contas de varejo
  em CFDs têm prejuízo. Nenhuma oferta de forex ou CFD está registrada na CVM, então nenhuma
  corretora pode oferecê-lo ao varejo no Brasil. O Fetha não envia ordens: isto é estudo."

Sources: ESMA press release of 27 March 2018 ("74-89% of retail accounts typically lose money
on their investments"); the CVM alert "CFD e Forex" (2024) the lesson already cites.

**States**, decided by one pure function `forexScreenState` (tested alongside):

| state            | when                                            | shows                                                                                                                                  |
| ---------------- | ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| no key           | `activeSource` is `null`                        | what the module does, the two providers, a link to save a key, the lessons; no button, no outbound call                                |
| key unreadable   | the active key no longer opens                  | the notice and the link to save it again                                                                                               |
| setup incomplete | capital or a spread for some pair is missing    | the study-account panel open, "Buscar recomendações" disabled with the missing item named                                              |
| first fetch      | no cached bar for any pair                      | the pair list empty, "Buscar recomendações" fetches the first page                                                                     |
| first backfill   | a pair's cache is short of its 730-day cap      | per pair "Histórico: 10 de 24 meses"; ideas work, backtest summaries wait for the full history                                         |
| running          | a click is in flight                            | the step and its progress: "Atualizando dados (3 de 8 pares)", "Lendo sinais", "Backtests (2 de 5)"; a "Parar" button                  |
| stopped early    | the quota, a rate limit or "Parar" ended a step | what stopped and what is left: "Parei no limite da Twelve Data (8 por minuto): GBP/USD e AUD/USD ficam para a próxima busca, em 1 min" |
| error            | a provider failure or an engine refusal         | per pair, fixed copy (section 11); the rest of the screen keeps working                                                                |
| ideas            | at least one idea is open or new                | the idea cards (section 6), open ideas first                                                                                           |
| record           | at least one idea was scored                    | "Como as ideias envelheceram" (section 9)                                                                                              |

"No pairs" is not a state: the code cannot reach it (Context). Several states hold at once (an
error on one pair beside ideas on others); the function returns the set, except "no key" and "key
unreadable", which leave nothing else to show and are returned alone.

**Part 1 as shipped** (`screen-state.ts`, `strings.ts`). The states are no key, key unreadable,
setup incomplete, first fetch, first backfill, running, stopped early and error; ideas and record
arrive with part 2. Setup incomplete is a notice naming the missing items, nothing disabled (there
is no run to disable yet): "Falta na conta de estudo: o capital e o spread de GBP/USD. O tamanho e
o risco das operações dependem disso." Running reads "Atualizando dados…". Stopped early names the
pairs per reason: `quota_minute` "Parei no limite da Twelve Data (8 por minuto): GBP/USD e AUD/USD
ficam para a próxima atualização, daqui a 1 min."; `quota_day` "O limite diário da Twelve Data
(800) acabou: … ficam para amanhã."; `provider_rate_limited` "O provedor pediu para ir mais
devagar: … ficam para a próxima atualização."; `history_restarted` (section 4) "O provedor não tem
mais as horas entre o histórico guardado e hoje: o histórico de … recomeça a partir do que o
provedor tem." First fetch: "Nada buscado ainda: a primeira atualização traz uns dez meses de
candles de uma hora por par."; first backfill: "Montando o histórico: cada atualização também traz
candles mais antigos, até 24 meses por par." The desk does not repeat the refresh by itself when
`retryAfterSeconds` elapses; that loop belongs to part 2's click orchestrator.

**Main column.** The pair list, one hairline row per pair: pair, latest close (the newest cached
hourly close, at the pipette scale), daily change against the previous `D1` close, the reading
(below), the data's age ("dados de 02/12 14:00"), per enabled strategy its state at the last
closed bar ("Tendência: compra · Donchian: sem sinal"), and the backfill progress while short.
Then the ideas, then the record. Part 1's pair list has the columns Par, Fechamento, Dia,
Tendência, RSI, ATR (14) and Dados, plus "Histórico: 10 de 24 meses" while short; the
per-strategy signal state needs signal runs and arrives with part 2. The daily change
(`forexPairQuote`) compares the newest cached hourly close with the close of the last whole `D1`
bar that closed before it. **Known limit**: a `D1` bar is built only when its opening and closing
hours are both cached (ADR-0084 item 4), so if the provider never served the opening or closing
hour of the previous session that session has no bar and the change silently spans two
sessions. Same root as the provider's own missing hour (section 4); revisited in part 2.

**The reading** of a pair is `indicators` on its `D1` bars with `instrument` (pipette scale):
`sma(50)`, `sma(200)`, `rsi(14)`, `atr(14)`, the lengths read from the engine's exported
`assetReadingThresholds`. The labels follow ADR-0059's rules with those thresholds (trend `up`
when `close > SMA50 > SMA200`, `down` in the opposite order, `sideways` otherwise; RSI at or below
30 oversold, at or above 70 overbought), in a pure helper `forexPairReading` beside its test. ATR
is shown in pips (the engine's ATR shifted by the pip's power of ten, an exact decimal shift), with
no calm/wide label: ADR-0059's bands are calibrated on stocks and would call every major pair
calm. `assetReading` is not used (Context).

**Side column (320px).** The study account (section 3) in a panel with an "Editar" dialog
(shadcn `Dialog` and form controls), the key status from #412, the enabled strategies with
on/off switches and links to their pages.

**Strategy pages** (`/forex/estrategias/[id]`): the name, the timeframe, the evidence chip
(`documented` | `weak`, the weak one said in words: "evidência fraca"), the rules rendered from
the definition (each side's entry, the exits in their order, the stop and target levels, the
sizing), the sources from the catalog (`references`: title, `https:` link, section or rule, date
read), the departures from the source (ADR-0089 section 11), the `D1` roll warning for `D1`
strategies ("as entradas diárias acontecem às 17:00 de Nova York, quando o spread do varejo
abre: use o spread que sua corretora mostra nessa hora"), and the user's backtest summary for
each pair (section 10) with the walk-forward windows and "Testar em <par>" for a pair without
one. The prose (summary, departures, roll warning) lives in the module's `strings.ts`, keyed by
catalog id with an exhaustive record, so pt-BR ships; the catalog keeps the English data
`ForexStrategyCatalogEntry` already has. Part 1's strategy pages carry everything above except the
backtest summaries and "Testar em <par>", which arrive with part 2 (section 10).

**Formats.** Account money in its own currency by `Intl.NumberFormat("pt-BR", { currency })`
with `−` (U+2212) for negatives: `US$ 1.234,56`, `−US$ 50,00`, `€ 1.234,56`, `JP¥ 1.235`; BRL
`R$ 271,50`. Prices at the engine's scale with a decimal comma (`1,08512`, `150,123`); pips at
one decimal (`14,2 pips`); lots at two (`0,35 lote`); units with a thousands dot
(`35.000 unidades`); instants in `America/Sao_Paulo` (`02/12/2026 19:00`); ratios as `2,08%` and
`1,85` for reward-to-risk; every number in `--font-mono`, tabular.

### 3. The study account (settings this ticket adds)

Columns on the existing, user-scoped `forex_settings` row (one row per user), validated by a
module-local Zod schema at write and on read:

| column               | type      | rule                                                           | null means                                 |
| -------------------- | --------- | -------------------------------------------------------------- | ------------------------------------------ |
| `account_currency`   | `text`    | one of `ForexAccountCurrency`; default `USD`                   | (not null)                                 |
| `capital_minor`      | `bigint`  | `> 0`, a safe integer of the currency's minor unit             | not set: no run                            |
| `risk_fraction`      | `numeric` | `0.001 ≤ f ≤ 0.05`                                             | the strategy's own fraction (0.02)         |
| `leverage`           | `numeric` | `1 ≤ x ≤ 50`                                                   | OANDA's margin rate, else the ESMA default |
| `slippage_pips`      | `numeric` | `0 ≤ g ≤ 10`                                                   | `forexDefaults.slippagePips` (0.5)         |
| `spread_pips`        | `numeric` | `0 < s ≤ 100`, for every pair without its own                  | not set: no run for such a pair            |
| `pair_overrides`     | `jsonb`   | per pair `{ spreadPips?, swapPipsPerNight?: { long, short } }` | (`not null default {}`; empty means none)  |
| `enabled_strategies` | `jsonb`   | catalog ids, no duplicates                                     | all three                                  |

**As shipped** (`study-settings.ts`, `forex-repository.ts`, migration
`0058_forex_study_account_and_backfill_state.sql`). `setForexStudySettingsAction` (rate limit
`forex/study-settings`, 20 per 60 s) takes a **patch**: a field left out keeps its value. Writes
run under the advisory lock `forex-settings` of the user. `pairOverrides` in a patch is merged per
pair: an entry replaces that pair's override, an explicit `null` clears it, a pair not named keeps
its own, so two writers on different pairs both land. An override naming a pair outside the
user's list is refused with `unknown_pair` (clearing one is always allowed). A new
`account_currency` clears `capital_minor` in the same write unless that write states a capital
(minor units of another currency mean nothing). `capital_minor` reuses the contracts'
`minorUnitsSchema` (positive), and the database check bounds it to `0 < c ≤ 9007199254740991` so
the column never holds a value the read path cannot represent; the `account_currency` check is
built from `forexAccountCurrencies` with `sql.raw`. The schema's range checks run only on a string
that already passed the decimal schema, so no input makes the parse throw. On read, a stored field
that no longer parses (a retired catalog id, a narrowed bound) reads as its default rather than
reaching a run. `setPairs` drops the overrides of a pair that leaves the list, as it already drops
its bars.

The instrument handed to the engine for a pair is built in one place, `forexInstrumentFor`: the
user's setting first, then OANDA's spec, else left out for the engine's default. `pipSize` from
OANDA's spec when present; `minimumTradeSize` from OANDA's spec **rounded up to a whole unit, with
a minimum of 1** (the engine sizes in whole units); `margin` from the user's `leverage`
(`{ kind: "leverage" }`), else OANDA's `marginRate` (`{ kind: "rate" }`), else omitted (ESMA
default); `spreadPips` from the pair's override, else `spread_pips`; `swap` from the pair's
override (`pips_per_night`), else OANDA's financing (`annual_rate`), else omitted
(`swap_not_modeled`); `rolloverNights` from OANDA's days charged, else the default. Each figure is
checked against the engine's own bound (`forexInstrumentSchema`'s field) on its own: **a provider
figure outside it (a `marginRate` above 1, an oversized minimum trade size) is dropped and the
engine default applies**, so nothing there throws on provider data.

**A spread before any run** (ADR-0089, "Left to #415"). No signal or summary run starts for a
pair without a spread (a score runs on the spread stored with its idea); the run route refuses
with `spread_missing` before loading anything, and the screen names the pairs. For an OANDA user the input shows "Spread na
OANDA agora: 1,4 pip (02/12 14:00)" from `priceForexOperation`'s `spread` on a view holding the
newest bar's bid/ask close as a `Quote` (source `quote`: the engine computes it), offered as the
value to save. For a Twelve Data user there is no pre-filled number: no source this ticket opened
justifies one, and the field says where to read it ("o spread que sua corretora mostra para o
par"). The labelled default ADR-0089 hoped for is not given (the owner may revisit it, below).

### 4. Data: refresh, backfill and the quota (question b)

`planRefresh` is reused and extended; nothing else talks to a provider.

- **What it lacks, and gains.** (1) Backward paging: `ForexDataProvider.hourlyBars` takes a
  request `{ kind: "newest"; count } | { kind: "range"; from; to }`. Twelve Data sends
  `start_date` and `end_date` (UTC), the pair its docs describe ("Returns all records starting
  from ... up to ..."); it does not document which bars `end_date` with `outputsize` alone
  returns, so that form is not used. OANDA sends `from` and `to`. (2) More than one request per
  pair: the plan lists requests, not pairs. (3) Completeness state: a backfill page that brings
  back **no bar strictly older than its window's `to`** (an empty answer, or one holding only the
  cached hour at `to`) marks the pair exhausted in `forex_backfill_state`, with
  `exhausted_before` set to the window's `from` (the oldest instant probed); the rule holds
  whether the provider's end bound is inclusive or exclusive. An exhausted pair is not asked again
  while that key is saved: **any save of a key for a source, even the same value, clears that
  source's backfill state** (another key may reach further back), as do the removal of the key or
  of the pair and a history restart (below). `checked_at` records when; nothing re-probes on a
  timer. (4) Catching up: today a pair whose newest bar is more than one page
  behind asks for the newest 5,000 hours (`barsToAsk` caps at `MAX_BARS_PER_REQUEST`) and leaves
  a hole between its old and new bars that nothing ever fills. Instead, such a pair is caught up
  **forward** in range windows starting at its newest cached hour, oldest window first, so the
  cache never holds a hole and no cached bar is dropped to avoid one. Until it reaches the newest
  closed slot the pair gives no idea (section 6's freshness rule) and its open ideas wait (section
  9). A pair whose newest cached hour is older than the 730-day cap is treated as never fetched:
  the prune would remove all of it anyway. **A forward window must join the cache**: when its
  answer holds no hour opening within 96 hours after the window's `from` (a weekend plus a
  holiday; an empty answer included), this key cannot bridge the cached hours to the present, so
  the refresh restarts the pair's history (`restartHistory`, one transaction, after every request
  of the sync has landed): it deletes the pair's cached hours older than the answer's first hour
  (all of them for an empty answer) and its backfill state, stores the answer, and reports the
  pair `deferred` with reason `history_restarted`, never as a plain `updated`. The next sync
  continues from what is stored, or fetches the pair as new. This closes both a window asked
  forever (an empty answer, one credit per sync) and a silent hole of months (a provider whose
  history starts mid-window). A `newest` request, and a range window whose answer joins, delete
  nothing. So **no bar leaves the cache except by the 730-day prune, the removal of the key or of
  the pair, or a history restart** (`prune`, `purgeSource`, `setPairs` and `restartHistory` in
  `forex-repository.ts`).
- **Order.** Forward requests first (each stale pair's missing hours, stalest first, exactly as
  today; a catching-up pair's next window counts as its forward request), then **at most one
  backfill page per pair per sync**, with the credits left, the pair with the least history first.
  The one-page rule holds for a provider with no planned quota too (OANDA). A pair never fetched
  gets only its first page in that sync; its backfill starts at the next one. A
  backfill page is a window of at most 290 calendar days ending at the pair's oldest cached hour,
  clamped to the 730-day cap: 290 days hold at most 290 ÷ 7 × 120 = 4,971 forex hours, under the
  5,000-bar cap of both providers. A first page covers about 292 calendar days, so **a pair is
  complete after 3 requests** (1 forward, 2 backfill), as ADR-0089 counted, over 3 syncs on
  either provider.
- **A cached hour can be rewritten, and that is kept.** What the code does today: an hour still
  forming is never stored (Twelve Data keeps a bar only when `time + 1h <= now`,
  `adapters/twelve-data/provider.ts:72`; OANDA also requires `complete`,
  `adapters/oanda/provider.ts:82-83`), but a closed hour already cached is overwritten by the next
  fetch that returns it: `upsertHourlyBars` is `INSERT ... ON CONFLICT DO UPDATE` of every price
  column (`forex-repository.ts:302-352`, the update at line 333), and every refresh re-asks the
  newest cached hour (`barsToAsk`, `refresh-plan.ts:27`, "plus the stored bar itself"). Twelve
  Data has no `complete` flag, so an hour taken just after it closed is the one most likely to
  come back with other prices. The design does not depend on cached prices being immutable:
  scoring pins the signal bar's prices as the cache holds them at scoring time (section 9), so a
  provider revision changes the data a score reads, as it changes a summary, and never makes an
  idea unscorable. No change to the upsert.
- **Booking.** Unchanged: every planned request is booked under the per-user lock before it goes
  out, one credit per request on Twelve Data; OANDA has no planned quota (`limits: null`). A 429
  reads as deferred.
- **Twelve Data's empty window.** Twelve Data answers a range with no bar with an error body,
  code 400, "No data is available on the specified dates", rather than an empty list; the adapter
  reads that one message as no bar and every other 400 as `not_found`. Read from the provider's
  behaviour as documented and reported, **not verified live** (no key was available to agents).
- **The report** (`RefreshResult`, as shipped in `refresh.ts`). Per pair: `outcome` (`updated`
  with `newBars`, `fresh`, `deferred`, or `failed` with its `ProviderFailure`), `deferred` (`null`
  or the reason some request of the pair was left for a later sync: `quota_minute`, `quota_day`,
  `provider_rate_limited`, `history_restarted`), and `history: { months, complete }`. `months` is
  `floor((now − oldest cached hour) × 24 ÷ 730 days)`, at most 24, and 0 for a pair with no bar
  or whose newest hour is past the cap; `complete` is true when the oldest cached hour reaches the
  first forex hour at or after the cap's start (then `months` is 24) or when the pair is exhausted.
  The result's `retryAfterSeconds` is 60 when anything was deferred by the minute quota **or by a
  provider 429** (the minute quota counts the last 60 s of bookings; a provider's own 429 is read
  as the same minute), else `null`. This is the acceptance criterion's "reports when it had to stop
  early". **Freshness is read from the cache, never from the report**: `updated` does not say
  whether a catching-up pair reached the newest closed slot, and section 6's freshness rule reads
  the pair's newest cached hour.
- **Known limits.** (1) A provider's own missing hour is invisible downstream: the plan keeps the
  cache free of holes it would create, but nothing compares the cached hours with the calendar's
  slots, and a `240m` or `D1` bar whose opening or closing hour the provider never served is
  dropped silently (ADR-0084 item 4); revisited in part 2, where ideas are computed. (2) The
  history restart trusts an empty answer: since Twelve Data's "no data" 400 is read as no bar, a
  provider hiccup on a valid forward window would wipe that pair's cache. Recoverable in 3
  requests, and possible only for a pair already more than a page (about 208 days) stale.
- **Backfill before a first backtest** (ADR-0089). A summary (section 10) runs only for a pair
  whose history is complete (cap reached or exhausted). Signals do not wait: a forex reading does
  not depend on view depth past its window (ADR-0089 section 5), and the first page already
  holds the longest warm-up of the catalog (`sma(200)`, 200 `D1` bars; about 207 on a first
  page).

**Worst case, default eight pairs on Twelve Data Basic.** A click spends at most 8 credits (the
minute's quota). A first fill of all eight caches is 24 requests over 3 minutes (3% of the day's
800); after that a click asks one request per stale pair (8 at most, about 192 credits a day if
the user clicked every hour around the clock). At `MAX_FOREX_PAIRS` (20) a first fill is 60
requests over 8 minutes. OANDA: 24 candle requests plus 2 spec calls (account lookup and
instruments) for eight pairs, no planned quota, also over 3 syncs (one backfill page per pair per
sync). While the screen is open after a click, the client calls the sync again when
`retryAfterSeconds` elapses, until nothing is deferred, the history is complete, 10 minutes have
passed or the user presses "Parar"; nothing runs while the screen is closed. That loop is part 2's;
part 1's desk refreshes once on open and on each "Atualizar dados", and shows the wait.

### 5. What one click runs (question a)

"Buscar recomendações" is three steps, each its own request, driven by the client:

1. **Sync** (`syncForexAction`, Server Action on `/forex`): the refresh of section 4, then the
   scoring of due ideas (section 9). Also runs when the screen opens. Part 1 has no ideas to
   score, so its desk calls the existing `refreshForexDataAction` instead, on open and on
   "Atualizar dados"; part 2 introduces `syncForexAction` in its place.
2. **Ideas** (`findForexIdeasAction`): for every enabled strategy × pair with a spread and with
   data through the newest closed slot of the strategy's timeframe (by `forexCalendar`), one
   **signal run**: `runForexBacktest` with the whole cached series as the view and a period of the
   last bar's session only. Its `signalAtEnd` is the one `signalAtEnd` a full-period run would
   report, since readings depend only on the bars inside their windows and the warm-up is in the
   view. The run's metrics are discarded. Ideas are priced and stored (sections 6 to 8).
3. **Summaries** (`POST /api/forex/summaries`, one strategy × pair per request): for each idea
   whose strategy × pair has no current summary and whose history is complete, in card order.
   Each summary appears on its card when it lands.

**What is cached and keyed by what.** Signals are not cached: they cost almost nothing and must
be fresh. An idea's card is stored with the idea (section 8). A summary is stored per user,
strategy and pair with the digests of everything that changes its result (section 10).

**Cost** (development machine, scaled linearly by walked bars from ADR-0089's measurements; the
benchmark below replaces these by Vercel figures):

| work                                       | per unit                                  | default list (8 pairs × 3 strategies) |
| ------------------------------------------ | ----------------------------------------- | ------------------------------------- |
| signal run                                 | 1 walked `D1` bar, 6 walked `240m` bars   | 24 runs, under 0.5 s; I/O dominates   |
| card pricing (account currency, then BRL)  | two `priceForexOperation` calls           | at most 48 calls, milliseconds        |
| summary, trend `D1`, full cache            | 520 walked bars × 0.44 ms                 | 0.23 s per pair                       |
| summary, Donchian `D1`, full cache         | 520 × 0.40 ms                             | 0.21 s per pair                       |
| summary, mean reversion `240m`, full cache | 3,110 × 3.3 ms                            | 10.2 s per pair                       |
| score of one open idea                     | at most time limit + 2 bars + one session | mean reversion 28 bars, about 0.1 s   |

The worst click on the default list, every strategy × pair holding an idea and no summary
cached, is about **85 s of engine CPU, split into 24 summary requests of at most 10.2 s each**;
at 20 pairs about 213 s in 60 requests. The ideas step reads every cached hourly row of the user's
pairs once (about 100,000 rows for eight full caches) and aggregates them.

**Rate limits and durations.**

- `forex/refresh` (existing, 6 per 60 s) covers the sync; `forex/ideas` 6 per 60 s.
- `forex/summary` **24 per 10 minutes**, enough for the default list's worst click. In v1 the
  route runs catalog definitions only (worst about 10.2 s on the development machine), so the
  limit alone bounds a user at about 24 × 10.2 ≈ 245 s of engine CPU per 10 minutes, whether the
  requests come one after another (the client sends them that way) or at once. **No per-user
  lock**: the data layer offers only `lockUserScope`, a blocking
  `pg_advisory_xact_lock` taken inside a transaction (`lib/user-scoped-repository.ts:29-33`), and
  a lock held for a run would keep a Neon transaction open (`drizzle-orm/neon-serverless`,
  `db/client.ts:1`) across seconds of synchronous engine work that blocks the event loop. ADR-0089's
  sizing to a run of about 100 s of CPU applies when user-written definitions are admitted; the
  copies ticket owns it (section 12).
- `/forex` keeps the refresh page's existing `maxDuration = 300` for its actions (the sync is the
  same work as today's "Atualizar agora"); part 1's page sets it.
- `/api/forex/summaries` starts at `maxDuration = 300` and is fixed by the benchmark.

**The benchmark** (ADR-0089: "benchmarked on a real Vercel function before the route's
`maxDuration` is fixed"). An E2E-only Route Handler, `/api/e2e/forex-benchmark?case=<id>`, guarded
like `/api/e2e/seed-radar` (404 on a production deployment, without `E2E_SECRET`, or on a wrong
`x-e2e-secret`), `maxDuration = 300`, builds a deterministic synthetic series in process and times
one `runForexBacktest` with `performance.now()`. Cases: `worst-admitted` (`rsi(1..21)`, `60m`,
20,000 walked bars), `trend-full`, `donchian-full` (520 `D1` bars) and `revert-full` (3,110
`240m` bars), each in its own request.

**Who can run it.** Not an agent alone. The route answers only when the deployment has
`E2E_SECRET` and the request carries it (`app/api/e2e/seed-radar/route.ts:18` and `:23`, the
guard this route copies), and every preview sits behind Vercel Deployment Protection, passed with
`x-vercel-protection-bypass`. `e2e/README.md` (lines 66-72 and 81-96) gives both values as "from
Vercel": the project's `E2E_SECRET` and a bypass token generated in the dashboard. CI's fixed
`E2E_SECRET` (`.github/workflows/ci.yml:199`) is the local `next start` of the e2e job, not a
preview, and no Vercel CLI or token is available to agents; CLAUDE.md keeps secrets with the
owner. So:

- the part-2 PR ships the route and the summary route at `maxDuration = 300`, the most a
  function may run on the team's plan (ADR-0076), about 29 times the slowest catalog case on the
  development machine;
- the orchestrator gives the owner the four `curl` commands (one per case, each three times,
  against the PR's preview URL, with the two headers), the owner runs them and pastes the
  output back;
- the orchestrator records the medians, the date, the region and the function memory in this ADR
  as a dated addendum, "Measured on Vercel", and a follow-up commit sets the route's
  `maxDuration` to `min(300, max(60, ceil(1.5 × slowest catalog case)))`, the constant kept once
  beside the route. Until the measurement exists the route stays at 300.

If `worst-admitted` exceeds 200 s there, the ticket that admits user-written definitions (section
12, copies) memoises readings per bar before it ships (ADR-0089, Consequences).

**When it stops early.** The sync stops at the quota (reported per pair, section 4). The ideas
step stops for nothing but an error; a pair without fresh data shows "aguardando dados" and no
idea. The summaries loop stops at "Parar", at the rate limit (the rest shown as "ficam para daqui
a N min"), or on leaving the screen; a failed summary is
shown on its card and the loop moves on.

### 6. An idea and its card (questions c, f, i)

An **idea** is the `signalAtEnd` of a signal run for one enabled strategy on one pair, when its
signal bar is the newest closed slot of the strategy's timeframe at the click. A stale signal bar
(the pair's refresh was deferred) gives no idea: its entry would be a past open.

**Priced at the signal bar, never at the click.** By the time the user reads a card the entry has
already happened for both catalog timeframes: a `D1` or `240m` slot opens the instant the previous
one closes (ADR-0088 section 1: forex sessions are contiguous). So the card is priced as of the signal: `at` is the
signal bar's close `c_t`, the view is cut at `c_t`, and the entry is that bar's close, "estimated
next open". The pricing is then reproducible: two clicks on the same bar price the same card.

- The stop and target come from the signal's levels. A `level` is its price. A `distance` is
  applied to the estimated entry by the run's own fill rule (ADR-0089 section 5, step 6, which
  leaves exactly this to #415): `entry − d` for a long's stop, `entry + d` for a short's, in a
  pure helper `applySignalLevel` with a conformance test against the engine (the scoring run of
  section 9 reports `stop = entryReference ∓ d` for the same distance).
- `priceForexOperation` with `size: { kind: "fixed_risk", fraction, capital }`, the account, the
  instrument of section 3, `side`, `entry`, `stop` and `target` gives every figure on the card:
  entry, stop and target at the pipette scale, `stopPips`, `targetPips`, units, lots, `risk`,
  `reward`, `rewardToRisk`, `margin` (required, leverage and its source), `spread` (pips, source
  and cost), `swapPerNight`, and its notes. The card reads it field by field; the web formats,
  it does not compute (the one exception is `applySignalLevel`, above).
- An idea whose levels the engine refuses (an indicator target on the losing side of the
  estimated entry) is shown as "sem espaço: o alvo já está atrás da entrada" and not stored.
- `insufficient_data` (no route to the account currency) shows "Para converter JPY em USD,
  adicione USD/JPY à lista", built from `needed.instruments` (data, never the engine message).
  The engine's `needed.instruments` lists the conversion route only: it omits the priced pair
  itself unless that pair is also one of its conversion candidates, so the copy names the
  candidates, never the idea's own pair as missing.

**The card**, in this order:

1. Title "Compra EUR/USD" or "Venda USD/JPY", the strategy's name and its evidence chip.
2. The sentence in Fetha's voice, from the figures above:
   - en: "Buy EUR/USD: risk US$ 50.00 (R$ 271.50) to make up to US$ 100.00 if the price reaches
     1.09120 before 1.07850."
   - pt-BR: "Compra EUR/USD: arrisca US$ 50,00 (R$ 271,50) para ganhar até US$ 100,00 se o preço
     chegar a 1,09120 antes de 1,07850."
   - without a target: "Compra EUR/USD: arrisca US$ 50,00 (R$ 271,50) se o preço cair a 1,07850;
     sem alvo, sai pela regra da estratégia ou em até 20 barras diárias."
   - without a BRL figure the parenthesis is left out; a sell says "subir a".
3. Figures (shared `PayoffFigures`-style row): "Arrisca", "Ganha até" (or "sem alvo"),
   "Ganho ÷ risco".
4. Levels: entry (estimated, "fechamento de 02/12/2026 19:00; a estratégia entra na abertura
   seguinte"), stop (price and pips), target (price and pips, or the exits that replace it).
5. Size: units and lots; margin at the leverage and its source ("alavancagem 30, padrão ESMA").
6. Costs: spread (pips and cost, "da sua configuração" or "da OANDA"), slippage setting, swap per
   night (or "swap não incluído: a Twelve Data não informa as taxas"), and the time limit with its
   date from `forexCalendar` ("encerra até 30/12/2026").
7. The backtest summary of the strategy on that pair (section 10), or its pending state.
8. "Detalhes" (`Collapsible`): the indicator readings at the signal bar
   (`ForexEntrySignal.indicators`), the conversion steps with their prices and staleness, the
   engine notes in forex wording, and the OANDA chart (section 13).

**Notes on screen, forex wording**: `stale_price` "O preço de USD/JPY é da sessão de 28/11 (não
há leitura mais nova)"; `no_market_price` "Sem preço de USD/JPY para converter"; the four notes
of ADR-0089 section 10 and `swap_not_modeled` with forex copy in the module's strings, not
`backtests/strings.ts`'s B3 wording.

### 7. The BRL equivalent (question f): PTAX, through a second pricing in a BRL account

ADR-0088 section 2 placed the BRL equivalent here, "as rows the view carries with an `asOf`
(PTAX as a price for `USDBRL`/`EURBRL`)", and expected a nullable field on `AccountMoney`. No
field is needed: the BRL figure is **the same operation priced by `priceForexOperation` in a
`BRL` account**, `size: { kind: "units", units }` with the card's units, the same entry, stop,
target and `at`. The engine's conversion rule of ADR-0088 section 5 then reaches BRL through its
fixed route (`QUOTE+BRL`, `BRL+QUOTE`, then through the dollar), with the own-pair step at the
scenario price, so the BRL risk is the account-currency risk converted once and rounded once.

- **The rows.** The BRL view is the card's view with every `USDBRL` and `EURBRL` candle removed
  (unless that pair is the idea's own) and the latest PTAX point of each at or before `c_t`
  added as a `Quote { ticker, asOf: as_of, last: rate, bid: null, ask: null }`, read through a
  new `market-data` entry-point query. PTAX is used rather than the user's own `USDBRL` bars
  because it is always there (shared reference data ingested for every user), it is the rate
  the market bar already shows, and it does not depend on the user's pair list or on whether
  their provider quotes `USDBRL` at all.
- **The card shows** "R$ 271,50 · PTAX 5,4300 de 02/12/2026", the rate from the engine's
  conversion step and the date from the PTAX row placed in the view. A stale step (the engine's
  `stale` names the session) adds "desatualizada". No PTAX visible at `c_t` (a fresh database,
  Bacen down for days) shows "R$ —, sem PTAX". Whether `USDBRL` is in the user's list does not
  matter. In a BRL account there is no second call.
- Only the risk is shown in BRL, as the ticket's sentence has it. A backtest summary stays in the
  account currency and in ratios: ADR-0089 section 14's conversion of a run's totals is not built
  (the ticket asks for BRL on the risk only).

### 8. Repeated ideas (question d)

A state-based entry (`sma(50) > sma(200)`) reports the same side on every bar while it holds.
The rule mirrors the engine's own "one operation at a time":

- **At most one open idea per user, strategy, pair and side.** An idea is open until it has a
  score row (section 9). When the signal run reports a side that already has an open idea, no
  row is written and the open idea is shown with "o sinal continua (02/12 19:00)". Once that idea
  is scored, the next click on a bar where the side still holds stores a new idea, as the trend
  reference re-enters after a stop "if the averages still agree".
- An opposite-side signal while an idea is open is a new idea of its own side.
- **Two clicks on the same bar** store nothing new: the unique key
  `(user_id, strategy_id, pair, side, signal_at)` and the open-idea rule both answer with the
  existing idea, and the card is identical because it is priced at the signal bar (section 6).
  The check and the insert run in one transaction under the advisory lock `forex-ideas:<user>`.
- Shown: open ideas first (with how many bars they have been open), new ideas next. Scored: each
  stored idea once, at its own exit.

### 9. Scoring on open (open decisions 2 and 3, question c)

**When.** On opening `/forex` (the client calls `syncForexAction` on mount: refresh within the
quota, then score) and at every click's sync, over the candles fetched then. No job; an idea
waits for the next visit. Opening the screen therefore spends up to one credit per stale pair,
which the ticket asks for ("on the candles fetched then").

**How: the engine's own loop, over a scoring definition.** An idea is scored by one
`runForexBacktest` whose definition is derived from the idea's stored definition by a pure,
tested function `scoringDefinition`:

1. Keep only the idea's side.
2. Replace its entry by a pin to the signal bar: an `and` of `open == o_t`, `high == h_t`,
   `low == l_t` and `close == c_t`, the prices of the bar closing at `signal_at` **as the view
   being scored holds them** (section 4: a cached hour can be rewritten). `==` and price operands
   are in the shared condition language (`condition.ts`), and the evaluator reads a price operand
   as the candle's raw value with no rounding (`condition-evaluator.ts`). The pin is true at the
   signal bar and, short of an earlier bar of the same session with the same four prices,
   nowhere else, so the run opens no earlier operation in the signal's session and enters nothing
   after the idea. The strategy's own entry condition is **not** kept: the idea is a stored fact,
   and the run only needs "enter at this bar". Nothing else reads it (stop and target levels read
   their own specs, `ForexEntrySignal.indicators` aside; coherence asks for an entry condition,
   not that one), and dropping it removes its readings from the run and one way for a scorable
   idea to fail (a re-fetched earlier hour flipping the condition at the signal bar).
3. Replace `opposite_signal` by `{ kind: "condition", condition: <the other side's entry> }` at
   the same position in `exit`: the same trigger in the same order, without the reversal (which
   step 1 removed the other side for).
4. **The time limit (open decision 3):** keep the side's own `time` exit; if it has none, append
   `{ kind: "time", bars: 20 }`, 20 bars of the strategy's timeframe (four weeks of `D1`, about
   three and a third sessions of `240m`).
5. `sizing.fraction` is the idea's stored risk fraction.

The run's config is the idea's stored snapshot: the same account, instrument, capital and
slippage. The period runs from the signal bar's session to the session of the bar that would fill
the time exit (signal bar + time limit + 1), or to the newest cached session when that bar is not
cached yet, so a score never walks more than the time limit plus a session and costs about 0.1 s.
The view is built as for any run (section 11).

**Before the run**, the idea's data is checked, in this order:

- The idea's pair has left the list: **unscorable, `pair_removed`**, terminal.
- The active source is not the idea's (an OANDA token was saved over a Twelve Data idea, or
  removed): **unscorable, `source_changed`**, terminal; an idea is scored only on bars of the
  feed that issued it.
- `signal_at` is older than the 730-day cap: **unscorable, `expired`**, terminal (the prune has
  removed its bar; only an idea left open by a user absent for two years gets here).
- The signal bar is not in the cache and the pair's history does not yet reach it (its oldest
  cached hour is later than the bar's open, or its newest is earlier than the bar's close: a pair
  catching up after a long absence, or a re-saved key whose backfill is under way, section 4):
  **wait**, nothing written, retried at the next sync.
- The signal bar is not in the cache although the history reaches it (complete, or older bars
  cached): **unscorable, `signal_bar_missing`**, terminal: the provider no longer has the hours
  that made it.

Bars of the scoring period after the signal bar that are not cached yet are not a failure: the
run's operation ends `period_end` and the idea waits (below). Since no bar leaves the cache
except by the prune or a removal (section 4), nothing the design does drops a bar an open idea
still needs.

**Reading the result.** `walkForward` is `null`.

- `operations[0]` with `signalAt = c_t` and a `closeReason` other than `period_end`: **closed**.
  Stored: the whole `ForexSimulatedOperation` (entry, stop, target, exit, reason, `pricePnl`,
  `swap`, `spread`, `slippage`, `pnl`, `risk`), as the engine wrote it.
- The same operation closed by `period_end`: **still open**; nothing is written.
- `missedEntries` holding `c_t` (`levels_crossed`, `unsizeable`): **not filled**, terminal.
- An operation or missed entry signalled before `c_t`: **unscorable, `pin_collision`**,
  terminal (an earlier bar of the session had the same four prices).
- Neither an operation nor a missed entry at `c_t`: a stop or target level read `null` at the
  signal bar, because the bars its window needs are not cached. While the pair's backfill is not
  complete, **wait**; once it is, those bars have left by the prune (the idea is within a window's
  length of the cap): **unscorable, `expired`**, terminal.
- `invalid_input` (a stored definition or instrument that no longer passes): **unscorable,
  `invalid_stored_idea`**, terminal; the definition is re-parsed with
  `forexStrategyDefinitionInputSchema` first, inside a `try` (a parse that throws is the same
  outcome).
- `insufficient_data` (a conversion pair left the list): retried at each sync until five
  sessions after the time limit's last bar, then **unscorable, `insufficient_data`**.

A provider revision of the signal bar or of a later bar is not a failure: the run reads the
cache as it stands, as a summary does, and the score row stores the operation the engine
executed on it.

So stop, target, stop-first when both fit in one bar, a bar that opens through the stop, the
stop-out rule, spread, slippage, conversion and swap for every night held all come from the
engine's loop (ADR-0089 sections 5 to 8), and so does the score. Nothing is computed in web
code.

**What the score measures.** The idea executed as its strategy prescribes: entered at the real
open after the signal bar, its distance levels re-anchored at that open, its size re-computed
there with the round-trip cost `s + 2g` (ADR-0089 section 6), and closed by the first of its
strategy's exits or the time limit. This is the strategy's own trade, the same management the
backtest summary on the card measures. Consequently the executed units, stop and risk can differ
from the card's: by the gap between the signal close and the real open, and by the slippage term
in the sizing. When the next open equals the signal close and the slippage is zero, a stop on a
non-gap bar realizes exactly `−risk` of the card plus the swap booked, which is the acceptance
criterion's fixture. The record shows the executed figures beside the card's.

**The record ("Como as ideias envelheceram")**, per strategy and per account currency, from the
user's score rows by SQL aggregates of engine integers: ideas scored, how many by reason (alvo,
stop, regra de saída, tempo, stop-out), not filled, unscorable ("N sem dados", kept out of every
figure), the summed `pnl` and the average per idea (`round(avg(pnl_minor))`, half away from zero
as Postgres rounds `numeric`). Counts, not rates. Strategy pages show the same row for their
strategy.

### 10. Backtest summaries (question a, cache)

A summary is a full-cache `runForexBacktest` of the strategy as defined (with the user's risk
fraction) on one pair, `walkForward: { windowSessions: 130 }` (half the 260-session year, about
four windows on a full cache), the period clamped to the cached data (first cached session to the
newest closed one; ADR-0089 "Clamp before calling"), the bar query capped at
`MAX_FOREX_BACKTEST_BARS` with warm-up included before fetching.

Stored in `forex_backtest_summaries`, one row per user, strategy and pair, replaced when
recomputed. A stored summary is **current** when its `definition_digest` and `settings_digest`
(SHA-256 over canonical JSON of the definition with the user's fraction, and of the source,
account, capital, slippage and instrument) equal today's, and both ends of its period are within
5 forex sessions of the period a new run would use. Otherwise the card shows the stored one
labelled with its period and "recalculando" while the loop recomputes it.

What is stored (`forexBacktestSummarySchema` in `packages/contracts`, the persisted envelope
ADR-0089 asked for, validated on write and on read; a row that no longer parses is dropped and
recomputed): the period, `dataThrough`, the config subset that labels it (capital, fraction,
spread, slippage, whether swap rates were given), `ForexBacktestMetrics` whole, the walk-forward
windows' metrics, operation and missed-entry counts, and note **codes** (never messages). Not the
operations or the equity curve.

**The report states its basis** (ADR-0089): beside the annualized return and the Sharpe, "base
de 260 sessões por ano"; under the figures, "marcas no preço médio (mid) · sem comissão nem
imposto · taxa livre de risco zero"; the costs it paid (spread, slippage, swap) as totals. Under
the card's summary: "As ideias deste histórico saem em até 20 barras; o backtest segue as saídas
da estratégia." when the strategy has no time exit of its own.

### 11. The routes and their edges (question g)

Every request is authenticated, scoped to the session's user, rate-limited (section 5) and parsed
with a strict Zod schema. `/api/forex/summaries` reads the body with a 1 KB cap (413 above),
`JSON.parse` inside `try` (400), and `{ pair, strategyId }` with `strategyId` a `z.enum` of the
catalog ids and `pair` checked against the user's own list. The Server Actions take no free-form
structure: ideas and sync take no input; the settings action takes the section 3 schema.

- **No strategy from the request.** v1 runs only catalog strategies, resolved by id from the
  frozen catalog. No definition travels in any request, so a `not` chain thousands deep can
  only arrive from storage: a stored definition (an idea's snapshot) is re-validated with the
  input schema inside `try` before a scoring run (section 9).
- **No engine message to the client.** An engine `Result` error is logged server-side and mapped
  by `kind` and by the first segments of `path` to fixed pt-BR copy in `engine-error-copy.ts`:
  `config.strategy.definition` (the work budget and coherence) "Esta estratégia passa do limite de
  cálculo de um teste"; `config.period` "Período longo demais para um teste"; `config.instrument`
  "Configuração do par incompleta (spread, swap ou margem)"; `config.initialCapital` "O capital
  não comporta esta operação"; `view` "Os dados deste par estão inconsistentes; busque de novo";
  anything else "Não foi possível calcular". `insufficient_data` names the pairs in `needed`;
  `unsizeable` says "O capital e o risco não compram o lote mínimo". A test feeds every mapped
  path and an unknown one and asserts no engine `message` reaches the response.
- **A spread before any run**: `spread_missing` before any read (section 3).
- **Views** are built in one place, the pure `buildForexView` (`forex-view.ts`, part 1): the
  pair's candles at the strategy timeframe and its conversion candidates' hourly candles (ADR-0088
  section 5's referenced instruments, in the engine's order, `conversionCandidates`), all cut at
  `until` with no half-built bucket, no quotes (the spread is the setting, ADR-0089 section 6);
  `calendar` empty (no forex method reads it). `datasetNotes` carries the provider's own
  description of its candles (ADR-0089 section 10). Part 1's desk calls it over the user's own
  cache for the pair readings. The loader the runs need, reading the account currency from the
  study settings and loading only the candidates in the user's list from the user's own cache,
  arrives with part 2, its first caller, with its integration test; a candidate outside the list
  surfaces as the engine's `insufficient_data` (section 6). `conversionCandidates` and
  `defaultPipSize` copy engine rules by value, so `forex-engine-conformance.test.ts` pins them
  against the engine: for six pairs and account currencies, a view without conversion candles
  makes `priceForexOperation` answer `insufficient_data` whose instruments, the pair aside, equal
  `conversionCandidates` in order; and the default pip of a five-decimal and a yen pair matches.

### 12. Storage and tenancy (question e)

All in the `forex` module (ADR-0019), every table with `user_id` referencing `user` with
`on delete cascade`, read and written only through `UserScopedRepository` subclasses that take the
user from the session, each with an isolation test (user A cannot read, write, score or purge
user B's rows), in `ForexDataExport` and gone with the account. Part 1's migration is
`0058_forex_study_account_and_backfill_state.sql` (the `forex_settings` columns and
`forex_backfill_state`). Migrations take the next
consecutive numbers when the branch pulls `main` before merging.

| table                      | key                                                                                                                           | holds                                                                                                                                                                                                                                                                                                                                                                                                                               | written                                                                                               |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `forex_settings` (columns) | `user_id` unique (exists)                                                                                                     | section 3                                                                                                                                                                                                                                                                                                                                                                                                                           | settings action                                                                                       |
| `forex_backfill_state`     | `(user_id, source, pair)`                                                                                                     | `exhausted_before timestamptz`, `checked_at`                                                                                                                                                                                                                                                                                                                                                                                        | sync; purged with the key, the pair, any save of that source's key, and a history restart (section 4) |
| `forex_ideas`              | `id` uuid; unique `(id, user_id)`; unique `(user_id, strategy_id, pair, side, signal_at)`; index `(user_id, created_at desc)` | strategy id, definition snapshot and digest, pair, timeframe, side, `signal_at`, `signal_session`, the signal bar's OHLC as issued (a record: scoring reads the cache, section 9), source, settings snapshot (account, capital, fraction, slippage, instrument), `signal` (`ForexEntrySignal`), `pricing` and `pricing_brl` (the card's `ForexOperationPricing` subsets), PTAX row used, time limit, `engine_version`, `created_at` | ideas action; append-only                                                                             |
| `forex_idea_scores`        | `idea_id` primary; foreign key `(idea_id, user_id)` → `forex_ideas (id, user_id)` cascade                                     | `outcome` (`closed` \| `not_filled` \| `unscorable`), `close_reason`, `missed_reason`, `unscorable_reason` (`pair_removed` \| `source_changed` \| `expired` \| `signal_bar_missing` \| `pin_collision` \| `invalid_stored_idea` \| `insufficient_data`), `operation` (`ForexSimulatedOperation`), `pnl_minor`, `risk_minor`, `currency`, `engine_version`, `scored_at`; checks keep the outcome's fields exclusive                  | scoring; append-only                                                                                  |
| `forex_backtest_summaries` | `(user_id, strategy_id, pair)`                                                                                                | section 10's digests, period, `data_through`, source, `summary` jsonb, `engine_version`, `computed_at`                                                                                                                                                                                                                                                                                                                              | summary route; purged with the key or the pair                                                        |

- **Append-only** like ADR-0076's tables: a trigger raises on `UPDATE` of `forex_ideas` and
  `forex_idea_scores`; `DELETE` stays allowed for the cascade.
- **Validated twice**: the jsonb columns parse with contracts schemas on write and on read
  (`forexEntrySignalSchema`, `forexOperationPricingSchema`, `forexSimulatedOperationSchema`,
  `forexBacktestSummarySchema`, added to `packages/contracts` as persisted envelopes, ADR-0013's
  addendum pattern); a row that no longer parses is dropped from the screen rather than drawn
  wrong, and an idea whose snapshot no longer parses is scored `invalid_stored_idea`.
- **Kept when a key or pair goes.** Ideas and scores are the user's record and stay; the cached
  bars, the backfill state and the summaries derived from them go with the key or the pair, as
  ADR-0084 does for everything fetched.
- **Access log.** Reading ideas and the record writes `forex_read` once per request (ADR-0027's
  read-model pattern; the event joins `accessEventSchema`, the `access_log` check constraint and
  the audit strings): Fetha's recommendations sized to the user's capital, and their outcomes,
  are decision data in ADR-0027's sense.
- **Export.** `ForexDataExport` adds the study-account settings (values, never a key), the
  backfill state, every idea with its snapshots, every score, and every summary.
  Part 1 ships the first two: the study-account columns on the export's `forex_settings` row and
  a `forex_backfill_state` list; the rest arrive with their tables.
- **The user's strategy selection** is `enabled_strategies` (section 3). **Copies** of catalog
  strategies are not built here (a follow-up ticket, Consequences): the ticket asks for no
  editor, a copy that cannot be edited is the catalog entry again, and the risk setting already
  replaces the fraction. The ticket that adds them inherits ADR-0089's list: a clone of the frozen
  entry in a user-scoped `forex_strategy_copies` table with an isolation test, export and
  deletion, `forexStrategyDefinitionInputSchema` with a parse that cannot throw at the edge, runs
  resolving ids only through the user's own repository, the summary route's cost bound for a run
  of about 100 s of CPU (a per-user concurrency bound the data layer can give, section 5) and its
  `maxDuration` re-checked against the benchmark's `worst-admitted` case, and the scoring
  definition's room: the pin replaces the side's entry (5 nodes, depth 2) and a `time` exit may be
  appended, so a side keeps at most 9 exits without a `time` exit and a definition at most 196
  condition nodes, and section 9's steps 2 and 4 stay within ADR-0089's bounds.

### 13. Charts (open decision 4)

Candle charts draw only OANDA bars, read through `getMyForexChartBars` (ADR-0084 item 3). With an
OANDA token the idea's "Detalhes" shows a `lightweight-charts` candle chart of the pair at the
strategy timeframe around the signal bar, with the entry, stop and target as price lines; with
Twelve Data the place says "Gráfico de velas só com a chave da OANDA (a licença gratuita da
Twelve Data não permite exibir os preços)". No equity curve, drawdown chart or return
distribution in this ticket: the summary's figures carry the result (YAGNI), and whether a chart
derived from Twelve Data computations is "display" is the owner's reading to give (the licence
note under Consequences).

### 14. The AI verdict (question h): a separate PR, same pattern as ADR-0076

A seventh analysis subject, `forex_research`, through ADR-0057's pipeline and ADR-0076's shape:

- **On demand**, one call over the ideas of the latest click ("Pedir a opinião do Fetha"), never
  automatic; the user's own Anthropic key and model family (ADR-0068; default Opus); counted
  against `MONTHLY_ANALYSIS_CAP` (50) through `askUnderCap`; `analyses/request` 3 per 60 s; the
  key checked before the per-minute token; zero ideas or no readable key reserve nothing.
- **Facts**, display strings only and every one cut at the idea's signal bar: per idea
  (`ideas.<n>`, at most 20, open ideas excluded), the pair, side, timeframe, strategy id and
  evidence level, the rules as rendered on the strategy page, the signal bar's session, the
  indicator readings of `signalAtEnd`, the card's pricing (entry, stop, target, pips, units, lots,
  risk, reward, reward-to-risk, margin and leverage, spread, swap per night, the time limit), the
  pair's reading labels, the backtest summary (metrics, walk-forward windows, counts, note codes)
  or `null`, and the strategy's record so far (section 9). Never sent: the capital, the risk
  fraction or any other setting value, the BRL figures, any id, any text the user wrote. A test
  asserts the absence.
- **Output `forex-research@1`** (`forexResearchOutputSchema` in `packages/contracts`, the prompt
  in `prompts/src/forex-research` frozen by digest, fixture tests in `prompts/fixtures/forex-research`):
  `overview` (800 characters at most), and per sent idea its path, `verdict`
  (`enter` | `wait` | `do_not_enter`), `justification` (600), `alerts` from a closed list
  (`against_reading_trend`, `weak_evidence`, `few_backtest_operations`, `high_leverage`,
  `swap_cost`, `correlated_ideas`, `wide_stop`, `stale_conversion`; 0 to 5, no duplicates) and
  `inputsCited` (at least one existing path). Rejected and counted, never shown: a schema
  failure, ideas not covered exactly once, any citation failure (`checkProseCitations`), a
  storage failure. No number the facts do not hold.
- **Storage**: `forex_idea_verdicts` (`idea_id` + `user_id` composite foreign key, the request,
  verdict, justification, alerts, cited paths; append-only, isolation test, export, deletion),
  written with the analysis result in one transaction, as ADR-0076 item 5 does.
- **Scored for free**: each verdict sits on an idea the engine scores anyway; the record gains a
  per-verdict row (how many scored, counts by reason, average result), separate from the
  strategies' rows.
- **Terms**: the privacy text names the forex facts sent to Anthropic; the terms version moves
  and the re-acceptance gate shows the change.

It is **not in the same PR** as the screen: it touches the `decisions` pipeline, `@fetha/prompts`
and the terms (every user re-accepts), it is optional in the ticket, and the screen is complete
without it.

### 15. E2E on replayed provider data (question j)

- **Replay switch.** `E2E_FOREX_REPLAY=1`, read by `readE2EForexReplay()` (`auth/env.ts`)
  beside `readE2EInstrumentsRecordingsDirectory` and with the same guards; it returns a boolean,
  `false` on a production deployment or against the production database. CI's e2e job sets it.
- **Replay provider.** With the switch on, the forex module builds `createReplayForexProvider`
  for either source: `checkKey` accepts any key that passes the shape schema and spends its usual
  credit, `hourlyBars` serves a deterministic synthetic series from `e2e-forex-replay.ts`
  (generated in code: no provider data is committed, ADR-0089's fixture rule) holding only closed
  hours at or before the replay clock, Twelve Data's real limits apply (so the quota path runs),
  and the OANDA side serves one synthetic spec per pair (minimum trade size 1, margin rate
  0.0333, no financing) and bid and ask 5 pipettes either side of the mid.
- **The series, as shipped.** From 2020-01-01, each hour opening at the previous close: a rise of
  one pipette an hour plus a triangle wave of ten days (five up at three pipettes an hour, five
  down), so daily closes both rise and fall, RSI(14) on `D1` stays strictly between 0 and 100 and
  `sma(50) > sma(200)` holds on `D1` through the instants the tests use; and **one documented fall**, exported as constants
  (`REPLAY_FALL_START` = 2027-01-19T10:00Z, `REPLAY_FALL_HOURS` = 8): eight consecutive hours
  inside the `D1` session of Tuesday 2027-01-19, each opening at the previous close, 800 pipettes
  in all (at least 3 × ATR(20) on `D1`), after which the rise resumes from the lower level.
  `e2e-forex-replay.test.ts` pins these properties. Specs that read a label set the clock cookie
  to a fixed instant.
- **Replay clock.** `forexNow()` is `new Date()`, except with the switch on, where a
  `fetha-e2e-forex-now` cookie (an ISO instant) overrides it. Every forex action and the refresh
  take `now` from it.
- **The spec** (`forex-recommendations.spec.ts`): register, save a fake 32-character Twelve Data
  key, set the pairs to `EURUSD`, the account to USD with capital, spread 1 pip and slippage 0,
  enable only the trend reference; set the clock to `T1` (two hours after the signal bar's close
  in the synthetic series, before `REPLAY_FALL_START`, so `sma(50) > sma(200)`); click "Buscar
  recomendações"; see the "Compra EUR/USD" card and read its "Arrisca" amount. Set the clock to
  `T2` (after the documented fall, which crosses the stop without a gap, and the next hour);
  reopen `/forex`; the mount sync fetches the new hours and scores; the record shows one
  idea closed by the stop with a loss equal to the card's "Arrisca" (Twelve Data has no swap
  rates, so no swap; slippage 0).

### 16. Why the engine does not change (question c)

| number                                                                                                          | method                                                            |
| --------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| the idea (side, levels, readings at the signal bar)                                                             | `runForexBacktest` → `signalAtEnd`                                |
| every card figure (entry, stop, target, pips, units, lots, risk, reward, ratio, margin, spread, swap per night) | `priceForexOperation` in the account currency                     |
| the BRL risk                                                                                                    | `priceForexOperation` in a BRL account over PTAX rows             |
| the time limit's date; the newest closed slot                                                                   | `forexCalendar`                                                   |
| the score (fill, exit, reason, every cost, swap per night held, pnl)                                            | `runForexBacktest` over the scoring definition                    |
| the backtest summary and its walk-forward windows                                                               | `runForexBacktest`                                                |
| the pair's reading                                                                                              | `indicators` with `instrument`                                    |
| the OANDA spread offered as a setting                                                                           | `priceForexOperation`'s `spread` on a view with a bid/ask `Quote` |
| the per-strategy record                                                                                         | SQL sums and counts of stored engine integers                     |

The web does two arithmetic steps, both sanctioned: a distance applied to the estimated entry
(ADR-0089 section 5, step 6 assigns it to #415; conformance-tested against the engine) and the
ATR's pip shift. The daily change in the pair list is a display percentage, as the watchlist's
sparkline already prints one (`watchlist/sparkline.ts`).

## Consequences

- The engine's frozen interface does not change, and `ENGINE_VERSION` stays `0.21.0`: section 16
  shows each number comes from an existing method. Every stored artifact carries the engine
  version, so a later change to the loop is judged against them (ADR-0089 section 13).
- A score measures the strategy's trade from the real next open, not the card's estimate; the
  card and the record say so, and the acceptance criterion holds exactly in its own fixture
  (section 9).
- Scores arrive only when the user returns. An idea of a user who never comes back stays open;
  its outcome is recorded at the next visit within the 730-day cache, after which it is
  `expired`. Saving a token of the other provider ends every open idea as `source_changed`.
- A provider revision of a cached hour changes what a score reads, never whether it can be read
  (section 4, section 9).
- Opening `/forex` spends quota (up to one Twelve Data credit per stale pair), within the planner.
- The first full experience on the default list takes about three minutes of quota (the
  backfill) and about 85 s of summaries on the development machine; later clicks cost a few
  seconds.
- ADR-0084 gains backward paging, forward catch-up in windows (no more hole after a long
  absence), the history restart, a backfill state table and the deferred reasons; its consequence
  "a backfill for long backtests (#414) is a later decision" is closed here. ADR-0084 carries a
  dated note.
- **Follow-up tickets**, not built here: user copies of the reference strategies with an editor
  (ADR-0089's "55/20 is the user's copy to make"), inheriting section 12's list (#435); and
  decisions on forex ideas ("Entrar" / "Não entrar" into the journal, as suggestions and research
  ideas take), which the ticket does not ask for (#436).
- **Twelve Data's licence, a note.** The screen shows the latest close, the daily change and the
  idea's levels as numbers read from Twelve Data data, and draws no Twelve Data chart. The ticket,
  written from the owner's 2026-11-27 reading (ADR-0084 item 3), lists the latest close and the
  levels among the screen's numbers and excludes only charts; the licence's "internal
  non-display usage" wording is stricter on its face, which is the owner's to weigh if it matters.
- ADR-0088 section 2's nullable BRL field on `AccountMoney` and its Consequences' "the reading's
  `asOf` beside `stale`" are not built: the BRL figure is a second pricing over PTAX rows
  (section 7), the card prices everything at the signal bar's close (which it states), and a stale
  step names its session. ADR-0088 gets a dated note.
- ADR-0089's "Left to #415" list is answered item by item in sections 3 to 12, except user copies
  (section 12) and the summary's BRL conversion (section 7). ADR-0089 gets a dated note.
- `UBIQUITOUS_LANGUAGE.md` gains **Forex idea** (an entry `signalAtEnd` reports at the newest closed
  bar for an enabled strategy, priced at that bar's close for the user's study account, stored
  and scored; UI word "recomendação"; _avoid_ signal, suggestion), **Idea score (forex)**,
  **Study account (forex)** and **Time limit (forex idea)**. `CONTEXT.md`'s `forex` row gains the
  screen, the ideas and their scoring, the summaries and the backfill; its entry points gain
  `getMyForexPlacement` (part 1) and `getMyForexDesk`.

## Considered options

- **A new engine method that scores a stated operation** (`settleForexOperation`: units, absolute
  levels, a time limit, walked against later bars). Rejected: `runForexBacktest` already produces
  the number over a derived definition, and a second exit-walking path is what ADR-0089 rejected
  for `evaluateForexStrategy` (a live reading and a backtest bar disagreeing).
- **`ForexBacktestConfig.entriesFrom?: Instant`**, an optional field making the loop queue no entry
  before an instant. Simpler to read than the pinned entry, and it keeps `opposite_signal` as is.
  Rejected under the frozen-interface bar: the existing method produces the same operation, with a
  detectable failure (`pin_collision`) in place of a silent one. Revisit if that outcome appears
  in practice, or when user copies make the scoring definition's reserved room a burden.
- **Keep the strategy's entry inside the pin.** Rejected (section 9, step 2): more readings, more
  nodes, and a re-fetched earlier hour could make a scorable idea fail.
- **Make cached hours immutable** (`ON CONFLICT DO NOTHING`) so a pin of the issued prices always
  matches. Rejected: a provider's correction of a closed hour would never be taken in, for every
  computation, to protect one; pinning the cached prices at scoring time needs no invariant.
- **Reset a pair that is more than a page behind** (drop its bars, fetch a fresh first page).
  Rejected: it drops bars an open idea may need; a forward catch-up in windows costs the same
  requests.
- **A per-user lock around a summary run.** Rejected for v1 (section 5): the rate limit bounds a
  catalog-only route, and the data layer's only lock would hold a transaction across the run.
- **Score only stop, target and time** (the ticket's literal list). Rejected: the card's backtest
  summary measures the strategy with its own exits, and an idea scored with different exits
  would answer a different question. The owner may revisit it (below).
- **Score the card as printed** (its units and absolute levels from the estimated entry).
  Rejected: it needs the new method above, and anchoring a distance stop at an estimate the market
  never traded is not the strategy.
- **Price the card at the click, at the latest hourly price.** Rejected: the strategy's fill is
  the open after the signal bar, already past; a click-time price would score a trade the strategy
  never takes, and two clicks would price two cards.
- **Store every bar's idea while a state-based entry holds.** Rejected: dozens of overlapping
  copies of one position, the pseudo-replication ADR-0076 item 10 avoided.
- **Onset-only ideas** (only the first bar of a run of the same side). Rejected: a user who
  arrives mid-trend would see no idea, and after a stop the strategy itself re-enters.
- **A full backtest per click for every strategy × pair.** Rejected: about 85 s on the
  development machine for the default list in one request, more on a function.
- **A checkpointed or background run.** Rejected: one request per strategy × pair fits the
  budget (ADR-0089: chunk before any other infrastructure).
- **`assetReading` with an `instrument`.** Rejected: an engine change for labels, its ATR bands
  are stock-calibrated, and its calendar and option blocks do not apply.
- **The user's own `USDBRL` bars for the BRL figure.** Rejected (section 7).
- **A nullable `brl` field on `AccountMoney`** (ADR-0088's plan). Rejected: an interface change
  the second pricing makes unnecessary.
- **Score on a weekly light job.** Rejected: the owner wants no job; scoring on open is enough
  for a study record.
- **Refresh only on the click, not on open.** Rejected: the ticket scores "on the candles fetched
  when the user next opens the module".
- **Auto-continue the backfill in the background.** Rejected: nothing runs while the screen is
  closed; the open screen continues it.
- **A fixed eighth destination; a tab under Estratégias.** Section 1.
- **Equity curves and distributions.** Section 13.

## Delivery: #415 in three PRs

One PR would put about a dozen new files of storage, a migration of four tables, a client
orchestrator, a Route Handler, a benchmark, the screen, the navigation and an AI subject in one
diff; the review pipeline reads diffs, and the owner relies on it. The cut follows what can ship
alone with no dead screen:

- **Part 1, the forex desk** (`Refs #415`, delivered 2026-12-03): settings, backfill, the replay
  provider, the pair reading, the screen without recommendations, the strategy pages, the
  placement. Shippable: the module has a home with live pairs, readings, settings and sourced
  strategy pages; "Buscar recomendações" is not rendered yet (no disabled button). The cut, as
  decided by the orchestrator: the desk refreshes when it opens and has one action, "Atualizar
  dados" (the existing refresh), which part 2 replaces; no ideas, record, summaries or
  per-strategy signal state; setup incomplete is a notice naming the missing items.
- **Part 2, recommendations** (`Refs #415`, cut from `main` after part 1 merges): ideas, cards,
  storage, scoring, summaries, the benchmark, the record, the e2e. Shippable: the ticket's whole
  scope but the AI verdict. If its diff is still too large, slice 6 (summaries) moves into its own
  PR, the cards showing no summary section until then.
- **Part 3, the AI verdict** (`Closes #415`).

Engine: no change in any part. Every slice that computes is TDD (`/tdd`): each named test fails
before its slice and passes after. UI is tests-alongside, `npx impeccable detect` clean and the
`ui-critic` loop done; every new pt-BR string goes through `/better-portuguese`.

**Part 1**

1. Study account: the `forex_settings` columns and their migration, the module schema, the
   settings action. `study-settings.test.ts` (bounds; changing the currency clears the capital;
   a zero spread refused), `forex.integration.test.ts` ("user A cannot write or read user B's
   study account"), the export test for the new fields.
2. Backfill and quota: provider requests (`newest` | `range`) in both adapters
   (`adapters/twelve-data/provider.test.ts`: `start_date`/`end_date` in UTC;
   `adapters/oanda/provider.test.ts`: `from`/`to`), `planRefresh` with forward then backfill
   (`refresh-plan.test.ts`: never plans more requests than credits left; forward before backfill;
   least history first; a window clamped to 290 days and to the 730-day cap; an exhausted pair
   skipped; a pair more than a page behind caught up forward from its newest hour, oldest window
   first; a pair whose newest hour is past the cap fetched as new), `forex_backfill_state` and its
   migration, the report's reasons and history, `forex.integration.test.ts` ("a sync of 10 stale
   pairs on Twelve Data sends 8 requests and reports 2 deferred by the minute quota", "a backfill
   completes in 3 requests per pair", "a pair 400 days behind is caught up with no hole and no
   cached hour deleted", "an overlapping fetch rewrites the newest cached hour", isolation of the
   backfill state, purge with the key and the pair).
3. Replay and clock: `e2e-forex-replay.ts` (`e2e-forex-replay.test.ts`: deterministic, closed
   hours only, none after the clock), `readE2EForexReplay` (`env.test.ts`: off on a production
   deployment and database), `forexNow`.
4. Views and reading: `buildForexView` (`forex-view.test.ts`: a view `runForexBacktest` and
   `priceForexOperation` accept, cut at `until`, conversion candidates included; the loader comes
   with part 2, section 11), `forex-engine-conformance.test.ts` (section 11),
   `forexInstrumentFor` (`forex-instrument.test.ts`: the precedence of section 3),
   `forexPairReading` (`pair-reading.test.ts`: labels at the thresholds' edges, ATR pips).
5. Screen: `/forex` with the part-1 states and sections, `/forex/estrategias/[id]`, the risk
   notice, `forexScreenState` (`screen-state.test.ts`), strings en and pt-BR.
6. Placement: `navigationDestinations` (`navigation-destinations.test.ts`: seven without a key,
   eight with "Forex" after "Estratégias" with one, `destinations()` still seven), the rail, header
   tabs and Dock, the search's local match (`search.test.ts`), the Aprender links; e2e
   `forex.spec.ts` gains "a fake key shows the pair list with its reading and a Forex entry in the
   rail", and `shell.spec.ts` stays at seven on the phone.
7. Docs (done 2026-12-03): `CONTEXT.md` forex row; glossary **Study account (forex)**, **Backfill
   (forex)** (with exhausted and complete) and **History restart (forex)**; ADR-0084 dated note; `PRODUCT.md` gains
   the forex study module, its scope and what it is not (no order, no broker, a study);
   `ARCHITECTURE.md`'s `forex` row (new table, entry points including `getMyForexPlacement`) and
   the layout's injection of the forex placement into `AppShell` (the dependency on `market-data`
   for PTAX arrives with part 2); `DESIGN.md`'s structure paragraph gains the conditional entry on
   desktop and the seven-cell phone bar, and the owner approved the same change to the
   design-token summary in `CLAUDE.md`.

**Part 2**

Dated 2026-12-03: part 2 ships in two PRs: the first with ideas, cards, storage, scoring on open,
record and e2e (migration 0059), and a second with backtest summaries and the benchmark route
(slice 6), cards showing no summary section until then.

Dated 2026-12-03, the second PR (slice 6 and the summary parts of slice 7) as shipped: migration
0060 adds `forex_backtest_summaries`; the summary route answers 401, 413, 400 (malformed JSON,
body, strategy, a pair outside the list), 409 (`not_ready`, `spread_missing`), 422
(`history_incomplete`, `engine_error` with the fixed copy) and 429. The `forex/summary` limit
(24 per 10 minutes) does not go through `enforceAccountRateLimit`: that helper refuses windows
longer than its 60-second bucket retention, and raising the retention would change every other
bucket and the privacy policy's "erased once a minute has passed". It is a one-row-per-user
counter in `forex_summary_rate_limit` (migration 0061, `user_id` cascading with the account,
holding only the window start and a count). The click's summaries step runs after the ideas step,
one request at a time in card order; a request refused after the queue was built (the history or
spread changed meanwhile) shows as a failed summary, not a separate state. The benchmark route
ships; the measurement on a preview and the `maxDuration` change wait for the owner (section 5).
The benchmark's three catalog cases run with the same `walkForward: { windowSessions: 130 }` as
the route's own call to the engine, on a USD account holding EURUSD (the quote currency), so it
excludes a non-quote account's per-bar conversion cost; the measured time is a lower bound for an
account whose currency differs from the pair it studies.

1. Persisted envelopes in `packages/contracts` (`forex-persisted.test.ts`), and
   `persisted-envelopes.test.ts` in the forex module parsing real engine outputs with them.
2. Scoring definition: `scoring-definition.ts` (`scoring-definition.test.ts`: one side, pinned
   entry, `opposite_signal` to `condition` in place, time limit kept or appended, fraction
   replaced, the result passes `forexStrategyDefinitionInputSchema` for every catalog entry and
   side; the pin holds the four cached prices and nothing of the original entry; a catalog
   definition's scoring definition has no more condition nodes than the original plus 4),
   `score-forex-idea.test.ts` against the real engine on hand-derived synthetic series:
   **"an idea whose stop is crossed later is scored as a loss of the stated risk plus its
   swap"** (next open equal to the signal close, slippage 0, swap rates given, a Wednesday
   rollover held); a default-slippage case whose loss equals the executed operation's own risk;
   a gap through the stop filled at the open; stop and target in one bar scored as the stop; the
   20-bar time exit; the strategy's own exit; a `240m` signal whose strategy entry is also true
   on two earlier bars of its session still scored from its own bar at the initial capital;
   `levels_crossed` as not filled; a signal bar whose hours the provider revised after the idea,
   scored on the revised prices; an earlier bar of the session with the same four prices as
   `pin_collision`.
3. Ideas and cards: `findForexIdeas` (signal runs, freshness, pricing, BRL),
   `apply-signal-level.test.ts` (equal to the engine's fill rule), **`idea-card-model.test.ts`
   ("every number on the card is a field of the engine fixture"**: a stored `priceForexOperation`
   and `signalAtEnd` output, every rendered figure traced to it), `brl-equivalent.test.ts` (PTAX
   fresh, stale, missing; BRL account makes no second call; own `USDBRL` bars excluded).
4. Storage: the migration (ideas, scores, `forex_read`), `ForexIdeasRepository`
   (`forex-ideas.integration.test.ts`: isolation for both tables, one open idea per side, two
   clicks on one bar store one idea, the update trigger, cascade on account deletion, the export).
5. Scoring on open: `scoreDueForexIdeas` inside `syncForexAction`
   (`forex-scoring.integration.test.ts`: new candles score a due idea; a signal bar not yet in the
   cache while the pair catches up or backfills waits, then scores once it arrives; absent with
   the history reaching it is `signal_bar_missing`; older than the cap is `expired`; another
   source is `source_changed`; `insufficient_data` retried then terminal; a removed pair is
   `pair_removed`; another user's ideas untouched).
6. Summaries: `forex_backtest_summaries` and its migration, `/api/forex/summaries`
   (`forex-summaries.integration.test.ts`: unauthenticated 401, body over 1 KB 413, malformed
   JSON 400, unknown strategy 400, a pair outside the list 400, `spread_missing`, history
   incomplete, the rate limit, user A never reads user B's
   summary, reuse within 5 sessions and recompute on a digest change), `engine-error-copy.test.ts`,
   `/api/e2e/forex-benchmark` (404 in production and without the secret), then the measurement on
   the preview by the owner (section 5), recorded here as an addendum, and the route's
   `maxDuration` set from it in a follow-up commit; 300 until then.
7. Screen: the click orchestrator as a pure reducer (`recommendations-flow.test.ts`: stops on the
   quota with the retry, on the rate limit, on "Parar"; continues past a failed
   summary), the cards, open ideas, the record (`idea-record.integration.test.ts`: counts by
   reason, sums and averages per currency, unscorable kept out), the strategy pages' summaries and
   walk-forward windows, the forex note strings, the OANDA chart (the last item, droppable).
8. E2E: `forex-recommendations.spec.ts` (section 15).
9. Docs: glossary **Forex idea**, **Idea score (forex)**, **Time limit (forex idea)**;
   `CONTEXT.md`; `PRODUCT.md`'s forex section gains "Buscar recomendações" and the scored
   record; `ARCHITECTURE.md`'s adapters paragraph gains `forex/summaries` (one summary run per
   request) and the E2E-only `forex-benchmark`, and the `forex` row its new tables; dated notes in
   ADR-0088 and ADR-0089.

**Measured on Vercel** (dated 2026-12-03, addendum to section 5). The owner ran
`/api/e2e/forex-benchmark` three times per case against the preview of the summaries PR (#439),
region `iad1`, engine 0.21.0 (the function's memory size was not exposed; the project default
applies). Medians: `trend-full` 312 ms, `donchian-full` 242 ms, `revert-full` 10.3 s
(10.1–10.6 s), `worst-admitted` 91.5 s (89.7–91.6 s); every run `ok`. So
`min(300, max(60, ceil(1.5 × 10.3)))` = **60**, and `/api/forex/summaries` now declares
`maxDuration = 60`. `worst-admitted` stays under the 200 s line, so the copies ticket (#435) need
not memoise readings per bar before it ships, but it must raise this route's `maxDuration` above
the ~92 s it measured (or keep its own bound) when it admits user-written definitions. The cases
ran in a USD account on EUR/USD: a non-quote account's per-bar conversion is not in these
figures.

**Part 3**

1. `forexResearchOutputSchema` and its tests; the prompt `forex-research@1` with fixtures.
2. The facts builder (`forex-research-facts.test.ts`: cut at each signal bar; no capital, risk
   fraction, BRL figure, id or user text).
3. The subject through `askUnderCap`, `forex_idea_verdicts` (isolation, export, deletion, one
   transaction with the result), the terms version and privacy text, the screen's verdict groups
   and the per-verdict record row.

**Delivered** (2026-12-09): the `/forex` UI for item 3 above — "Pedir a opinião do Fetha" over
the latest click's own new ideas (max 20, screen order), the overview and the three verdict
groups on a successful answer, an open idea's stored verdict shown on reload, the fixed pt-BR
notices (`no_key` links to `/configuracoes/ia`), and `ForexIdeaRecord`'s per-verdict section. All
in `forex` (`forex-opinion.ts`, `forex-record-model.ts`'s `forexOpinionRecordRows`,
`components/forex-opinion.tsx`), wired from `apps/web/src/app/(shell)/forex/page.tsx`, which is
the only place that imports both `forex` and `decisions`; `forex` keeps not importing `decisions`
by mirroring the action's result shape structurally instead. "The latest click" means the latest
user-started "Buscar recomendações" click, not each pass of its own minute-quota retry loop: the
client unions the `isNew` ids across every ideas step of that one run (same `startedAt`) and
starts that set over only once a new user-started click begins, so a quota retry's own ideas step
re-marking the first pass's ideas `isNew: false` never drops them from the fresh set.

`forex_idea_verdicts` carries a `position` column (the idea's own index in the sent list, so a
reply's `"ideas.<n>"` path maps back to the right idea even when some ids were dropped before the
call). The per-verdict record (`ForexResearchRepository.record()`) groups each idea's score row
by that idea's own _latest_ verdict, via `forex`'s own `getForexIdeaRecordByGroup`
(`ForexIdeasRepository.recordByGroup`), never by reaching into `forex`'s schema from `decisions`
directly. Before any facts are built, the service drops an idea id that already carries a verdict
(the request-level check in `requestForexResearch`) and the loader (`ForexIdeasRepository.byIds`)
additionally drops one that already has a score row (`forex_idea_scores`): once the engine has
settled an idea, asking Fetha's opinion on it again would double its weight for nothing. The
client is the one that chooses which ideas are the latest click's own "new" ones
(`forexIdeaSections`'s `freshIds`, kept in client state independent of the fold into `openIdeas`
or the action's own `revalidatePath`, so the panel survives both); the server never trusts that
selection beyond the ids themselves — it re-reads them scoped to the session user and silently
drops any id that is not the caller's own, already answered, or already scored. The record a
verdict's facts cite is cut at `scored_at <= signal_at` (`ForexIdeasRepository.recordAt`): a score
row written after the idea's own signal is excluded from "the strategy's record so far" even when
the operation it scores closed earlier than the signal — the cut is on when the row was written,
not on when the position it describes closed. Two concurrent "Pedir a opinião do Fetha" requests
for the same idea can both pass the service's own "not already verdicted" check before either
write lands, so the idea is charged against the monthly cap twice and ends up with two verdict
rows; `ForexResearchRepository.record()` and the screen's own read of a stored verdict
(`getMyForexVerdicts`) both read each idea's _latest_ verdict, so the screen and the record stay
consistent, they simply reflect the second answer — this race is accepted rather than closed with
a lock.

## Decided here; the owner may revisit

- **Placement** was decided by the owner on 2026-12-03 (section 1): search and Aprender links
  for everyone, a navigation entry on desktop only for a user with a saved forex key, phones keep
  seven cells. The other two choices stay written out there.
- **Exits of a scored idea**: the strategy's own exits plus the time limit. With stop, target and
  time only, the record and the card's backtest summary would measure different trades.
- **Time limit**: 20 bars of the strategy's timeframe when it has no time exit, the ticket's own
  recommendation. Longer keeps trend ideas open for more visits; shorter cuts them before most
  trends develop.
- **What a score measures**: the strategy's trade from the real next open, re-sized there. Scoring
  the card as printed needs a new engine method (Considered options).
- **No spread default for a Twelve Data user**: the user types their broker's spread. A labelled
  Fetha default (say 1 pip for majors, 2 for crosses) would let a run start sooner on a number no
  opened source supports.
- **Bounds**: risk per trade 0.1% to 5%, leverage 1 to 50. Wider bounds change only the inputs'
  validation and the settings migration's checks.
