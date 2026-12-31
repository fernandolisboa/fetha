# Fetha — Design

Canonical design reference. Visual truth for every screen; `CLAUDE.md` mirrors the token summary
so `/design` and `/design-sync` agree with this file. Mockups: the Fetha Workstation design canvas
(three theme artboards of the structure/payoff screen inside the shell, desktop 1440×900).

## Direction

A dense, data-first workstation for one person deciding about their own money. Dark by default,
numbers first: tabular figures everywhere, monospaced numerals, tight vertical rhythm, hairlines
instead of shadows (the Dock layout's floating panels aside, ADR-0071), one accent for actions and a separate, reserved color for risk. Hierarchy
borrowed from good trading and analytics layouts; nothing copied. Not a fintech landing page.

## Structure (one set of components per layout; themes change tokens, never anatomy)

- **App shell**: a CSS grid with named areas (header, nav, content). Header 48px: wordmark,
  command search (`Ctrl K`: instrument, option series or strategy; a series opens its own page,
  `/opcoes/<ticker>`; a "Módulos" group offers Forex by name or by a pair in the user's list), market bar (IBOV, CDI, the focused instrument's last price and change, data
  freshness: "14:32 · cotação com atraso de 5 min" or "fechamento de ontem"), account menu. Nav: a
  left rail, 200px with icons and labels, 56px collapsed with icons only, state remembered per
  user; seven destinations: Watchlist, Sinais (with an unread count), Estratégias, Carteira, Diário,
  Aprender, Configurações, plus Forex after Estratégias on desktop (rail, Studio's header tabs,
  Dock) for a user with a saved forex key (ADR-0090); declared capital at the rail foot. The radar (ADR-0066) is a tab of the
  Watchlist page (`/?aba=radar`), never its own destination. Configurações is split into tabs, each with its own URL
  (`/configuracoes/<aba>`): Aparência, Risco, IA, Conta and, for the owner only, Administração;
  `/configuracoes` opens Aparência and links about a missing risk profile open Risco. Under 1024px the rail collapses; under 768px
  it becomes a 56px bottom tab bar (rare: desktop first): five cells, each an icon over an 11px
  label: Watchlist, Sinais, Carteira, Diário and "Mais", a menu opening upward with Estratégias,
  Aprender and Configurações (items at least 44px tall), since seven labels do not fit at 320px. No
  Forex entry: phones reach it from the search and Aprender. The active cell is in `--accent` with a
  2px top line ("Mais" while one of its destinations is current), Sinais' unread count is a small
  accent pill; the bar is fixed to the viewport bottom and the page keeps a gutter its height. A
  click on a destination marks it current at once and shows the page skeleton until the page
  arrives, in every layout.
  Installed on a notched phone (`viewport-fit=cover`), the page is inset by
  `env(safe-area-inset-*)`: the header's and the tab bar's surfaces extend under the status bar,
  the home indicator and the side insets, while their contents stay inside; the tab bar's cells
  stay 56px tall, and the gutter below the content is the shell's 56px plus the body's bottom inset.
  From 768px up the header is pinned to the top of the viewport and the rail sits right under it at
  the viewport's remaining height, scrolling on its own if it ever overflows, so navigation and the
  rail foot stay on screen; the page keeps the document's scroll. The rail foot shows only when the
  rail has labels: collapsed or under 1024px it is icons only.
  The header never scrolls sideways: under 1024px the account menu shows only its avatar and the
  market bar drops the freshness phrase; under 768px the command search becomes a 44px icon button
  and the account avatar a 44px target.
- **Page**: overline (context · source) + headline naming the object ("Collar em PETR4"), status
  chips (expiry and sessions left, pricing model), primary and secondary actions on the right.
  Content is a two-column grid `minmax(0,1fr) 320px`: work on the left (tables, charts), results
  and risk on the right. Sections are hairline-bordered panels with a 13px title row. The asset
  page has the last close and its change beside the ticker and is laid out in rows: the chart and
  "O que você espera de TICKER?" with "Leitura do ativo" and "Acompanhar" in the side column; then
  explicit column stacks under container queries (three from 64rem, two from 48rem with the third
  spanning both and split in two, one below, never CSS multicolumn); then "Eventos recentes" full
  width, five rows and the rest folded. While the page is one column, a sticky row of section links
  sits under the header. The exchange-rate page follows the same rule: chart with "Médias e
  suportes" beside it, then "O dólar está caro?" and "Faixa esperada" side by side from 64rem.
  Method text is folded by default behind a trigger that says what is inside; a fold holding a
  warning about reliability keeps one sentence of it visible.
  The plan page runs, full width: the newer-close or changed-plan notice (when there is one), risk
  notice, summary, a "Números" panel of five stat blocks in
  one row (two columns under 48rem), then the grid with chart, "Ajustar o plano" (which holds what
  changed), "Ordens" and "Regras" in that order (one column under 60rem), then the save bar.
  The home page (overline "Início", headline "Watchlist") stacks, 14px apart: header, "Primeiros
  passos" (while shown), the roll agenda (only when it has an item for the real portfolio), the tabs ("Ativos", "Radar", "Fundamentos", "Força relativa") and the tab's
  content. "Ativos" holds "Sugestões de hoje" and the assets (table, then the chart notices,
  always below it); from 80rem of content they are two equal columns, below it they stack. The
  block with something to show comes first, in the DOM too: suggestions when there is one,
  otherwise the assets. With an empty watchlist and at least one suggestion they stack at any
  width, suggestions first, and from 80rem of the panel's width the cards take two columns, a
  lone last card spanning both (compact rows and a structure's disclosure stay full width).
  "Radar" lists every suggestion above its own panel, or below it when the panel has rows and
  there is no suggestion; the other two tabs
  show no suggestions.
  The Carteira has one accent action ("Registrar execução") and an outlined "Mais ações" menu, and
  two tabs: "Posições e operações" and "Carteira-alvo" (`?aba=alvo`). The first runs full width,
  one column: summary strip (net worth, cash, unrealized result, delta, theta, vega; two columns on
  a phone) with the risk notice and valuation notes right under it, equity curve (paper), pending
  settlements, roll agenda (only with items), positions, operations (ticker links to the operation),
  payoffs of open operations (one card spans the panel, figures beside the chart), contemplated
  operations, fills, distributions; a panel with nothing to show is left out. An empty portfolio
  shows one empty state with its ways to start, and the header drops its accent button. On the
  target tab the editor's "Salvar" is the accent, so "Registrar execução" is outlined.
  The operation page: a link back to the portfolio as overline, status chips (opened, expiry and
  sessions left, closed), "Análise" as primary action, then legs, payoff, the operation's fills and
  roll history on the left and result, greeks and notes on the right (the legs table carries each
  leg's expiry under its ticker; one column under 72rem). A closed operation shows its
  result, its fills and, when it was rolled, the roll history: no legs, payoff, greeks or actions.
  The journal shows a scoring panel only once it has a score; with none, the timeline takes the
  full width and one muted line says when scores appear.
- **Data**: tables with an 11px uppercase header row, hairline-ruled rows (height set by
  `--density`), numbers right-aligned in
  `--font-mono` with tabular figures, buy/sell side colored by `--up`/`--down`; stat blocks
  (label, 18px value, 12px sub) stacked with hairlines; greek rows as label/value pairs; notices as
  bordered panels with an icon and one action; charts fill their panel.
- **Actions**: one primary button per screen (accent fill), secondary as outlined, tertiary as
  text. Recording a decision is its own bar (Entrar · Não entrar · Manter · Ajustar · Sair) with
  the horizon stated next to it; on a signal's own screen the bar sits inline. On list screens
  (Sinais, Carteira) each unanswered row, and on the operation page its header, opens the same bar
  from a "Registrar decisão" trigger inside a Dialog, the kind buttons and the horizon field
  both inside the form; an answered row shows the recorded kind and date instead of the trigger.
  Requesting an analysis is the header's primary action.
- **Themes** are per-user (`data-theme` on `<html>`, chosen in Configurações › Aparência): three
  at launch, `instrumento` (default), `terminal`, `amplo`, and four carried over from the owner's
  Bardo and Mascate apps (ADR-0069), `grafite`, `ouro-negro`, `fosforo` and `papel`, the one light
  theme. A theme changes color, type, radius, elevation, density and `color-scheme`; every
  component keeps its anatomy (ADR-0015).
- **Layouts** are per-user too (`data-layout` on `<html>`, chosen in Aparência, ADR-0069). The
  shell above is **Workspace** (default). **Studio**, from 768px up, puts the destinations in
  the header as tabs (icon and label from 1280px, icon only below, the active one boxed in
  `--accent` on `--accent-soft`, Sinais' unread count as a pill), renders no rail, moves the market
  bar into a 32px (44px on touch) status bar fixed to the bottom (unread-signal count on the left, market bar on
  the right; the page keeps a gutter its height) and sets the page's overline and headline on one
  line, the headline at 18px. **Dock** (ADR-0071), from 768px up, floats the destinations in
  a panel over the page's left edge instead of a rail column: 12px below the header and from the
  left edge, radius twice `--radius`, hairline border plus `--shell-float-shadow` (the one shadow
  in the shell: a surface over the page must read as above it), 50px wide with icons at rest; it
  widens to 200px over the content, showing labels and the declared capital, while hovered or
  holding a keyboard focus, and never pushes the page, which keeps a left gutter the
  resting dock's width plus its inset. The header and market bar are Workspace's. Under 768px all
  layouts share the phone shell; in Dock the tab bar floats as a rounded panel 12px from the screen
  edges. A layout never changes a page's content or width.

## Tokens

Themes are CSS variable sets. Values are sRGB hex. Text tokens meet 4.5:1 on both `--bg` and
`--surface`; chart and semantic colors meet 3:1 on `--bg`; `--faint` is used only at 11–12px
uppercase or metadata and meets 4.5:1 on `--bg` and `--surface`.

### Instrumento (default)

| token            | value                                                | use                                             |
| ---------------- | ---------------------------------------------------- | ----------------------------------------------- |
| `--bg`           | `#0f1115`                                            | page background                                 |
| `--surface`      | `#151922`                                            | header, rail, panels                            |
| `--surface-2`    | `#1a1f29`                                            | selected nav, chips, skeletons, inputs          |
| `--line`         | `#262c38`                                            | panel borders, section rules                    |
| `--line-soft`    | `#1f2430`                                            | table row rules, chart grid                     |
| `--ink`          | `#e6e8ee`                                            | primary text, primary values                    |
| `--muted`        | `#8d97a8`                                            | secondary text, axis labels                     |
| `--faint`        | `#7a8598`                                            | overlines, metadata                             |
| `--accent`       | `#3fb8c8`                                            | primary action, links, active nav, focus ring   |
| `--accent-hover` | `#62c9d6`                                            |                                                 |
| `--accent-ink`   | `#06181b`                                            | text on accent                                  |
| `--accent-soft`  | `#12303a`                                            | selected rows, accent chip background           |
| `--up`           | `#2fb36a`                                            | buy side, gains, up candles, payoff above zero  |
| `--down`         | `#e0524f`                                            | sell side, losses, down candles, payoff below   |
| `--warning`      | `#e0a83a`                                            | risk-profile warnings, stale data, late signals |
| `--danger`       | `#f0665f`                                            | destructive actions, errors, unlimited loss     |
| `--paper`        | `#c792ea`                                            | paper (simulated) portfolio marker, text/border |
| `--paper-soft`   | `#2a2140`                                            | paper marker background                         |
| `--greek-delta`  | `#3fb8c8`                                            | delta series and labels                         |
| `--greek-gamma`  | `#b688e6`                                            | gamma                                           |
| `--greek-theta`  | `#e0a83a`                                            | theta                                           |
| `--greek-vega`   | `#6f9cf0`                                            | vega                                            |
| `--font-display` | `"IBM Plex Sans", "Segoe UI", system-ui, sans-serif` | headlines, section titles                       |
| `--font-body`    | `"IBM Plex Sans", "Segoe UI", system-ui, sans-serif` | everything else                                 |
| `--font-mono`    | `"IBM Plex Mono", Consolas, monospace`               | every number, ticker, date and time             |
| `--radius`       | `4px`                                                | controls, panels (chips 3px, avatars round)     |
| `--elevation`    | none                                                 | hairlines only                                  |
| `--density`      | body 13px, row 36px, panel padding 10px 12px         |                                                 |
| `--chart-stroke` | `--accent`                                           | payoff and equity lines                         |
| `--series-1`     | `#3987e5`                                            | first run in a comparison                       |
| `--series-2`     | `#d95926`                                            | second run in a comparison                      |
| `--series-3`     | `#199e70`                                            | third run in a comparison                       |

`globals.css` also derives implementation-only aliases of `--density` per theme —
`--text-overline`, `--text-meta`, `--text-body`, `--text-input`, `--text-stat`, `--text-headline`,
`--text-hero` (the type scale below, already scaled by density), `--row-height` and
`--panel-padding` — so components read a concrete size instead of recomputing it from `--density`
at each call site. They are not part of the token contract itself: a fourth theme only has to set
`--density` and these seven text steps plus `--row-height`/`--panel-padding` consistently with it,
the same way Terminal and Amplo do today.

### Terminal

`--bg #0a0b0d` · `--surface #0a0b0d` · `--surface-2 #111317` · `--line #22262c` · `--line-soft
#181b20` · `--ink #d7d9de` · `--muted #8a9099` · `--faint #747b85` · `--accent #e0a83a` ·
`--accent-hover #f0bd5c` · `--accent-ink #15120a` · `--accent-soft #2a2110` · `--up #3ddc84` ·
`--down #ff5c5c` · `--warning #e0a83a` · `--danger #ff5c5c` · greeks delta `#e0a83a`, gamma
`#b0b6c0`, theta `#f0bd5c`, vega `#7d8794` · display, body and mono `"JetBrains Mono"` · radius
0 · elevation none · density: body 12px, row 32px, panel padding 8px 10px · `--chart-stroke
--ink` (the accent is reserved for the primary action and risk) · `--paper #c4a0d8` · `--paper-soft #22182a`.

### Amplo

`--bg #13151b` · `--surface #191c24` · `--surface-2 #1f232d` · `--line #2a2f3b` · `--line-soft
#232833` · `--ink #ebe7dd` · `--muted #a39d90` · `--faint #8c8679` · `--accent #c9a25a` ·
`--accent-hover #dcb66c` · `--accent-ink #1a1509` · `--accent-soft #2f2916` · `--up #6fbf8f` ·
`--down #d9776f` · `--warning #c9a25a` · `--danger #e0736a` · greeks delta `#c9a25a`, gamma
`#b494cf`, theta `#e0b46b`, vega `#7fa3c2` · display `"Source Serif 4", Georgia, serif` · body
`"Source Sans 3", "Segoe UI", system-ui, sans-serif` · mono `"Source Code Pro", Consolas,
monospace` · radius 8px · elevation none · density: body 14px, row 40px, panel padding 12px 14px ·
`--chart-stroke --ink` · `--paper #c3a2e0` · `--paper-soft #2c2438`.

### Grafite

Bardo's Graphite. `--bg #0f1113` · `--surface #16191c` · `--surface-2 #1e2226` · `--line #2a2f35` ·
`--line-soft #202428` · `--ink #e7e9ec` · `--muted #a3aab3` · `--faint #8a929c` · `--accent #f2a33a`
· `--accent-hover #f5b661` · `--accent-ink #1a1206` · `--accent-soft #2c2416` · `--up #4cc38a` ·
`--down #f0716a` · `--warning #e5c454` · `--danger #f0716a` · greeks delta `#f2a33a`, gamma
`#b688e6`, theta `#e5c454`, vega `#6cb2f5` · display and body `"Segoe UI", system-ui, sans-serif` ·
mono `"IBM Plex Mono"` · radius 6px · density as Instrumento · `--chart-stroke --accent` · `--paper #c9a2f2` · `--paper-soft #2a2236`.

### Ouro Negro

Bardo's Black Gold. `--bg #0d0d0d` · `--surface #121212` · `--surface-2 #1d1a12` · `--line #4a3d22`
(gold-tinted hairlines) · `--line-soft #2b2618` · `--ink #e0dfdb` · `--muted #a89c84` · `--faint
#8f846e` · `--accent #d4af37` · `--accent-hover #dfc05a` · `--accent-ink #0d0d0d` · `--accent-soft
#282003` · `--up #a3c46b` · `--down #e06c6c` · `--warning #f59e0b` · `--danger #e06c6c` · greeks
delta `#d4af37`, gamma `#b4a6d6`, theta `#f59e0b`, vega `#8db8d0` · display, body and mono
`"JetBrains Mono"` · radius 0 · density as Terminal · `--chart-stroke --ink` · `--paper #c8a6ea` · `--paper-soft #231a2d`.

### Fósforo

Bardo's Phosphor. `--bg #040a06` · `--surface #08110b` · `--surface-2 #0f2216` · `--line #1d4f30` ·
`--line-soft #163220` · `--ink #cbf7d5` · `--muted #86dba0` · `--faint #62b57f` · `--accent #3df57a`
· `--accent-hover #6cf89a` · `--accent-ink #02100a` · `--accent-soft #0b2c16` · `--up #5fe0d0`
(teal: green is the action accent) · `--down #ff6b78` · `--warning #e8d35a` · `--danger #ff6b78` ·
greeks delta `#3df57a`, gamma `#c59bf0`, theta `#e8d35a`, vega `#6cc8ff` · display, body and mono
`"JetBrains Mono"` · radius 0 · density as Terminal · `--chart-stroke --ink` · `--paper #e59bf0` · `--paper-soft #2b1233`.

### Papel (light)

Bardo's Paper. `--bg #f2f2ef` · `--surface #ffffff` · `--surface-2 #ecece8` · `--line #dcdcd7` ·
`--line-soft #e9e9e5` · `--ink #17181a` · `--muted #4a4e54` · `--faint #5f646b` · `--accent #9a5800`
(Bardo's amber text color: the token also colors links and must keep 4.5:1) · `--accent-hover
#7f4800` · `--accent-ink #ffffff` · `--accent-soft #fbead0` · `--up #1c7a3d` · `--down #bf2f28` ·
`--warning #7f5b00` · `--danger #bf2f28` · greeks delta `#9a5800`, gamma `#7b4bb8`, theta
`#7f5b00`, vega `#1f5fb0` · display and body `"Segoe UI", system-ui, sans-serif` · mono `"IBM Plex
Mono"` · radius 6px · density as Instrumento · `--chart-stroke --accent` · `color-scheme: light` · `--paper #6f3aa3` · `--paper-soft #f1e6fb`.

### Type scale (px, Instrumento values)

11 overline (uppercase, 0.06em tracking) · 12 meta · 13 body and panel title · 15 inputs · 18 stat
value (mono) · 22 page headline (display) · 26 hero value (mono, e.g. equity). Overline and meta
are fixed; the other steps scale with the theme's density factor (Terminal 0.95, Amplo 1.06,
rounded to whole px), which is how the three artboards differ. Numbers always
`font-variant-numeric: tabular-nums` in `--font-mono`.

### Spacing and layout

4px base: 4, 6, 8, 10, 12, 14, 16, 20, 24, 32. Page padding 16px 20px. Panel gap 14px. Content
grid `minmax(0,1fr) 320px`, stacked when the content area is too narrow for both. Pages fill the
content area at every width: no page sits in a centered max-width column, and only running prose
is held to 72ch. Charts fill their panel width; payoff keeps a 800×340 aspect up to 420px tall,
equity and drawdown a fixed height. Hit targets ≥ 32px desktop in every theme, table row actions included, ≥ 44px on
touch. "Touch" is the `touch:` variant (under 768px or a coarse pointer): the shared primitives
grow by themselves, so callers never add their own size override; checkboxes, radios and switches
keep their drawn size and grow only the hit area.

### Motion

120ms ease-out on hover and focus; 180ms ease-in-out on rail collapse and panel open; chart lines
draw once on first paint (300ms); live values flash `--accent-soft` for 400ms on change.
`prefers-reduced-motion`: no draw and no flash.

## Chart palette and rules

Follow the dataviz method. The asset chart draws the price as candles (default), bars, line or
area, chosen in its toolbar and remembered in the browser for every asset; changing it keeps the
zoom. A background refresh keeps the zoom and scroll of the price and exchange-rate charts while the data only gained newer sessions; a rewritten history or another theme opens the chart again. It is 420px tall, 520px from 1024px up. Candles: `--up` and `--down` bodies with wicks in `--muted`; bars in `--up` and `--down`;
line and area draw the close as a 2px `--chart-stroke` line, the area filled flat with it at 12%
opacity. The Ibovespa, one value a day, is always a line, with no toolbar. Volume
bars in `--surface-2`; overlays (SMA, EMA) in `--greek-vega` and `--greek-gamma`; indicator panes
below the price with their own y scale. Payoff: line in `--chart-stroke`, gain area `--up` at 12%
opacity, loss area `--down` at 12%, zero line dashed `--muted`, spot as a dotted vertical rule in
`--ink`, break-evens as hollow markers with labels (a crowded label drops below the zero line),
max loss and max gain as dotted rules labeled in their color. When the engine returns a T+0
curve (P&L today, ADR-0077) it is drawn under the expiry line as a thinner (1px) solid `--muted`
line with no area, never in `--up`/`--down` (it is a second reading of the same P&L, not a gain or
a loss) and never dashed (the zero line is). The x window frames the strikes, break-evens and spot
with a margin of three quarters of their span, at least 5% of spot, and never leaves the engine's
sampled range (0.8x–1.2x of spot plus every strike and break-even); the pointer read-out snaps to
the engine's expiry samples and never prints an interpolated value, adding "Hoje: R$ …" with a
`--muted` marker on the T+0 line when that curve has a sample at the same price. A legend names
the expiry line and, when drawn, the T+0 line ("Resultado hoje"); away from the builder
(suggestion cards) it also names the spot and the break-even mark. Pricing stored before the T+0
curve existed draws the expiry line alone.
Backtest equity curve: 260px, the y scale fitted to what is drawn (never forced to zero, no area
fill), equity in `--chart-stroke`, the CDI over the same sessions thin in `--series-2`, the initial
capital as a dashed `--muted` line with its label, a legend above and a readout per session by
pointer or arrow keys; drawdown is a `--down` area in its own panel. Distribution of returns: one
bar per readable bin (12 to 40, zero always an edge), losses `--down` and gains `--up`, unchanged
sessions left out and counted in a sentence, extreme ones gathered in a capped end bar. The paper
portfolio's curve keeps drawdown below it. Greeks by their tokens, never by `--up`/`--down`.
Risk bands: within limit `--up`, near limit (≥ 80%) `--warning`, breach `--down`. Grid recessive
(`--line-soft`), axis labels `--muted` 11px mono, direct labels only for extremes and break-evens.
Never dual axes, never pie charts.

Chart readings (ADR-0094) draw over the candles as 1px lines (a figure's outline 2px), one colour
per group and never `--up`, `--down` or `--accent`, which would read as gain, loss or an action:
support and resistance `--muted`, breakout `--ink`, Fibonacci `--greek-gamma`, head and shoulders
`--greek-vega`, double top or bottom `--greek-theta`. Breakout levels, Fibonacci ratios and
necklines are dashed. The readings' lines never change the price scale and have no price line or crosshair
marker; only levels, the breakout and the ratios are named on the price axis. Under 560px of chart no drawing and no volume has a tag on that axis, only the last price, and a line under the legend points at where the values are. The chart writes dates,
prices (two decimals) and compact volume in pt-BR and opens on the last 130 candles, fewer where a
candle would get under 6px; earlier ones are a scroll away. A wrapping row of
checkboxes with a colour swatch is both the legend and the way to hide a group, remembered in the
browser. On the nominal price nothing is drawn and a line says why. The readings panel and the notices
have targets 32px tall, 44px on phones (the legend's whole row is its target), and never break "R$"
from its number. In the readings panel under the chart, rows go started, holding, then drawing only;
every row keeps its verdict sentence and folds its tables behind "Ver o histórico". Each row has at most one quiet
"Perguntar sobre isso" text button, between its sentences and its record, which only drafts a
question in the chat. A comparison of backtest runs draws each run's cumulative
return (`equity / initialCapital − 1`) on one percentage axis, one line per run in `--series-1`,
`--series-2`, `--series-3` in run order, with a dashed `--muted` zero line, a legend above, a
direct label at each line's end and a crosshair tooltip; three runs at most, the size at which the
three series tokens separate every pair under colour-vision deficiency (ADR-0023). The series
tokens are the same in every theme and never stand for gain, loss or risk.

The expected range (ADR-0102) is one more group, last in the legend, on by default and remembered
like the others: four 1px `--ink` lines (shared with the breakout, which lies before the last close) from the last close through 5, 10 and 20 sessions
ahead, the narrow range solid and the wide one dashed, with no axis title. It is the one drawing
that does change the price scale, so that it is never cut. The time axis holds the future sessions
whether or not it is shown, and the opening view counts them among its candles. From 560px of chart up it
also leaves empty room after them, so the names on the price axis cover none of the lines. The exchange-rate
chart draws the same four lines under a "Faixa esperada" legend entry; the Ibovespa's does not.

The exchange-rate chart (ADR-0101) keeps the PTAX in `--chart-stroke` and draws over it 1px
averages, 20 in `--greek-gamma`, 50 in `--greek-vega` and 200 in `--greek-theta`, and each support or
resistance as a 1px `--muted` line that never changes the scale, named on the price axis from 560px of chart up. It writes
four decimals and dates in pt-BR and opens on the last 250 rates; its legend is the same row of
checkboxes, all on at each visit.

The dollar's value chart (ADR-0104) is a `visx` line of one value a month since 1999, 240px tall, in
`--chart-stroke`, with the average since 1999 as a dashed 1px `--muted` line and today's PTAX as a
solid 1px `--ink` line (the accent would read as the series itself where `--chart-stroke` is the
accent). Reais with two decimals on the y axis, years on the x axis, the first and the newest labelled when
both fit; a text legend with swatches. Its title says the values are corrected for inflation and a
muted line under it at whose prices; a read-out above the plot names the month under the pointer,
the newest month otherwise, with only its value in the mono font. A finger lifting leaves the month
it read. The notice the New York Fed requires is the panel's last line, 12px in `--faint`, whenever
the break-even shows.

## Component inventory

shadcn/ui primitives (mandatory, restyled by tokens): Button, Input, Label, Select, Combobox
(instrument and series search), Tabs, Dialog, DropdownMenu, Popover, Tooltip, Toast, Sheet, Table,
Badge (chips), Progress, Skeleton, Switch, Form controls, Command (`Ctrl K` palette).

Links inside a sentence are always underlined (a base rule in `globals.css`). A link on its own (a
line, a table cell, a panel footer) takes `standaloneLink`, which underlines on hover only and gives
it the 32px / 44px target. Unchecked checkboxes and radios are bordered in `--muted`, not `--line`.
A table or other sideways scroller is a tab stop (`ScrollRegion`) only while it actually scrolls.

Domain components (custom): Fold (a ghost trigger with a chevron over a Collapsible, closed),
SectionNav (the one-column section links, 44px targets, current one in `--accent`), AppShell (grid, rail or top tabs, header, status bar), TopNav (Studio's
header tabs), StatusBar (Studio's foot), MarketBar, PageHeader, Panel,
StatBlock, LegsTable (side, quantity, instrument, type, strike, expiry, price, delta, IV),
PayoffChart, GreeksPanel, ErrorNotice (the Error state over the shadcn Alert; field validation
stays a plain inline message), RiskNotice (warning with the breached limit and the "record anyway"
rule), DecisionBar, ChatPanel (right sheet, `--chat-panel-width`: 440px, 480px from 1920px, resized from
768px by a hairline grip on its left edge, `--accent` on hover, focus and drag, from 360px to 960px;
pushes the page from 1280px, overlays it below, full screen on phones; the composer has the web
search switch on one row and model, effort and send on the next; under a reply, the prices the
investor typed or the engine estimated, each beside its last close, then the links to the simulator
and the decision form), AnalysisPanel (thesis, counter-thesis, risks, invalidation, confidence,
outlook, inputs cited, prompt version and model), CandleChart (`lightweight-charts`), SignalRow (strategy,
instrument, evaluation time, late flag, proposal summary), StrategyEditor (closed vocabulary
forms), ChartWithReadings (a wrapping toolbar with the chart mode on the left and Ajustada / Nominal on
the right, 32px tall and 44px on phones; CandleChart; the drawing legend), ChartReadingsPanel (name and
state on the left, sentences and, per kind, the verdict sentence in `--ink` 13px with a 3-row track
record on the right; all neutral ink),
ChartNoticeList ("Ativos" tab: ticker, sentence, `nova` chip, muted verdict in words, links; six
rows, the rest behind a Collapsible whose trigger turns into "Ver menos"; a line counts the tickers
not read yet), ClosingChainPanel (asset page side column: month chips, then call price, strike and put
price around the last close, the nearest strike's row on `--accent-soft`, a dash where a side did not
trade), BacktestReport (equity with CDI, drawdown beside distribution at the same height,
result per walk-forward window, operations (one still open at the end says so instead of a closing
date), missed entries and limit breaches (one short panel when both are empty), each table showing ten rows plus every operation
still open, the rest behind "Mostrar todas"; on phones the metrics follow the equity curve; the 320px side
column has one metric per row, label and a plain sentence at left and value at right, total return
and the CDI first, then notes and how to read the result; gains carry "+", the max fall its "−"), TodaySuggestionsPanel ("Obter sugestões" as an outlined button at the header's right, under the
title on phones; its hint under the header; research results under the cards; one visible
paragraph with the basis of a suggestion, that it can be wrong and that the decision is the
user's, the seen-archive sentence while archiving is on, then a "Sobre as sugestões"
disclosure), FirstSteps ("Para começar": ordered list of four, a tick in `--accent` and a
screen-reader "feito" or "a fazer" on each, a done label muted and its row compact on phones, the
first pending one boxed in `--accent` on `--surface-2`; four columns when there is room;
"Dispensar" hides it for good, and so does finishing all four), PositionsTable,
PortfolioSummary (the Carteira's stat strip), PortfolioActions
(the Carteira's header button and menu), JournalEntry (decision, thesis, horizon, score, and under it the
AI analyses that informed it; an analysis with no decision is its own entry: subject, thesis,
outlook with its horizon date, likelihood, outlook score), ThemePicker and LayoutPicker (radio
cards with a thumbnail of the shell in the option's own tokens or a wireframe of the layout),
GuidedTour (a dim layer with a hairline `--accent` cutout around one element and a Popover step
card: progress, title, one or two short sentences, "Pular tour", "Voltar", "Próximo" or "Concluir"; ADR-0046;
the page scrolls each target clear of the header and the bottom bars, and with no room on any side the
card sits over the target).

## States

- **Loading**: skeleton blocks in `--surface-2`, one page skeleton (header, main and side column) while a
  route loads, panel skeletons matching their final layout; never spinners over
  numbers; no pulse under `prefers-reduced-motion`.
- **Empty**: a title, one sentence saying what will appear and one action ("Sua watchlist está
  vazia"), under the page's normal header; no action where one already sits in the header or where
  the panel only waits for data. No illustrations.
- **Error**: notice with `--danger` icon, plain-language cause, one retry action; numbers already
  on screen stay visible. A page that fails to render shows a title, one sentence, "Tentar de
  novo", a way out and the error code, never the error's message.
- **Not found**: a title, one sentence and one way out, inside the shell when signed in.
- **Stale**: freshness in the market bar ("fechamento de ontem", "cotação com atraso de 5 min");
  a stale mark on a position shows its date next to the value and the fair value alongside
  (ADR-0014).
- **Late signal**: chip `atrasado` in `--warning` with the evaluation time (ADR-0010).
- **Limit breach**: RiskNotice in `--warning` border, the breached limit named with both values;
  in Carteira a per-operation line starts with its operation (underlying and opening date), linked,
  and the whole row is the target; the portfolio-wide limit names none; decisions stay enabled and the breach is recorded (ADR-0004, ADR-0014).
- **No risk profile**: pricing proceeds with a `sem perfil de risco` chip linking to Configurações.
- **Paper portfolio**: chip `Simulada` in `--paper` text and border on `--paper-soft`, beside the
  page headline and the portfolio switcher, on every screen that shows a paper portfolio's
  figures (ADR-0085). Never a risk color: a simulated ledger is not a warning.
- **Approximation notes**: every note code from the engine (`european_pricing`,
  `intraday_option_fill_at_fair_value`, `short_window_not_annualized`, ...) renders as a
  `--muted` line under the affected number, never hidden.
- **Screen readers**: a state change that isn't purely visual (searching, no results,
  rate-limited, error) is also announced once through a polite live region (`CommandStatus` in the
  shared Command primitive), never per keystroke.

## Formatting (pt-BR)

- Currency: `R$ 1.234,56`; negative `−R$ 1.234,56` (true minus); credits `+ R$ 340,00`.
- Prices: `38,42`; strikes `40,00`; two decimals for stocks and options, four for rates.
- Percentages: comma decimal, at most two decimals in text (`2,08%`, `28,4%`), always two in a
  column or set of figures (`2,20%`, `+2,20%`, `0,00%`); rates `10,65% a.a.`.
- Greeks: delta and gamma to four decimals per unit, aggregated as integers per operation; theta in
  `R$ / sessão`; vega in `R$ / ponto`.
- Dates: `17/10/2026` in tables; `17 de outubro` in prose; times `14:32`; sessions `28 sessões`.
- Tickers and series in `--font-mono` uppercase (`PETR4`, `PETRJ400`).
- Time zone: `America/Sao_Paulo`.
- Vocabulary: `UBIQUITOUS_LANGUAGE.md` is binding for every label; the pt-BR term is the
  glossary's translation, never an invention.

## Design gate

Every UI ticket ships with: `npx impeccable detect` clean, `/impeccable critique` by `ui-critic`
with no blocking findings in the default theme, and the token contrast test green for every
theme (4.5:1 text on `--bg` and `--surface`, 3:1 chart and semantic colors on `--bg`).
`/impeccable audit` belongs to the owner.
