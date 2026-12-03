---
status: accepted
date: 2026-12-03
---

# The Magic Formula ranks companies on engine-computed earnings yield and return on capital (#409, amends 0013, 0017, 0060, 0083)

## Context

Issue #409 asks for Greenblatt's Magic Formula and two single-metric screens over the CVM
statements ADR-0083 stores. Greenblatt ranks companies by earnings yield (EBIT over enterprise
value) and by return on capital (EBIT over net working capital plus net fixed assets), adds the two
ranks and leaves financial companies and utilities out. The planning pass prototyped every
definition below against real data before fixing it: ITR 2025 and 2026, DFP 2025, FCA 2026, the 42
COTAHIST sessions to 2026-12-02 and B3's instruments registry of 2026-11-12.

What the data showed:

- **Share counts.** Of 259 companies with both a CVM capital table and a B3 registry count, 169
  file the table in units, 69 in thousands and 21 differ for a real reason (a reverse split or a
  capital increase after the period end, an unlisted class, one garbage table). The registry's
  `MktCptlstn` is the number of shares issued for the share type, in units, the same value on every
  PN-class ticker of a company (PNA and PNB both carry the PN total) and the unit count on a unit.
- **EBIT.** Account `3.05` includes the equity-method result (`3.04.06`): 97% of Itaúsa's.
- **Return on capital on PP&E alone** is meaningless for whole Brazilian sectors: EcoRodovias
  2,994%, Cury 784%, Iguatemi 519%, Motiva 315%, Multiplan 304%. Concession infrastructure is
  booked as an intangible (ICPC 01), malls as investment property, a homebuilder's land and
  receivables as long-term inventories and receivables.
- **Non-controlling interests** reach 43% of enterprise value (HBR Realty); consolidated EBIT
  includes all of a subsidiary's profit.
- **Liquidity.** Close times traded quantity tracks COTAHIST's financial volume within 1.5%
  (median ratio 1.0003, 5th percentile 0.986, 95th 1.013), so no new candle column is needed.
- **Tickers.** The FCA lists only some of a company's tickers (Klabin only `KLBN11`).
- **B3's registry** answered HTTP 400 for every date from 2026-11-13 to 2026-12-02 when this was
  written; 2026-11-12 was the newest file it served.

## Decision

**Definitions.** All from the newest visible statement and the trailing twelve months ending at it
(ADR-0083's chain), standard chart, consolidated when the company files one.

| figure            | definition                                                                                                                                                   |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| EBIT              | `3.05` − `3.04.06`, trailing twelve months: operating profit without the equity-method result                                                                |
| market cap        | per share class, shares outstanding × class price, summed (below)                                                                                            |
| enterprise value  | market cap + `2.01.04` + `2.02.01` + `2.03.09` − `1.01.01` − `1.01.02`                                                                                       |
| capital employed  | (`1.01` − `1.01.01` − `1.01.02`) − (`2.01` − `2.01.04`) + `1.02.01.04` + `1.02.01.05` + `1.02.01.06` + `1.02.02.02` + `1.02.03` + (`1.02.04` − `1.02.04.02`) |
| earnings yield    | EBIT / enterprise value, when enterprise value is positive                                                                                                   |
| return on capital | EBIT / capital employed, when capital employed is positive                                                                                                   |
| EV/EBIT           | enterprise value / EBIT, when both are positive                                                                                                              |

`2.03.09` (non-controlling interests) and `1.02.04.02` (goodwill) exist only on a consolidated
statement and count as zero on an individual one, whose chart keeps goodwill inside investments.
Capital employed is Greenblatt's net working capital (current assets without
cash, minus current liabilities without debt) plus net fixed assets, where fixed assets are read
as every operating long-lived asset the standard chart names: PP&E with right-of-use assets
(`1.02.03`), investment property (`1.02.02.02`), intangibles without goodwill (`1.02.04` −
`1.02.04.02`), and the long-term part of the operating cycle (receivables `1.02.01.04`, inventories
`1.02.01.05`, biological assets `1.02.01.06`). With it the same companies read 14% (Motiva), 21%
(Multiplan), 55% (Cury), 41% (WEG), 7% (Suzano). All eight extra accounts are fixed accounts of the
standard chart (`ST_CONTA_FIXA = S` in ITR 2026).

Known limits, accepted: goodwill a company books outside the fixed goodwill line stays in capital
(lowers its return, never raises it); lease liabilities booked outside loans (`2.01.05`) are not
debt here; all cash and short-term investments count as excess cash; `MktCptlstn` and the capital
table can lag a capital event by days or months.

**Shares outstanding and market cap.** The count comes from B3's registry, not from the EPS-based
inference of ADR-0083, which leaves a third of the statements unknown and carries the
per-thousand risk its own text names. For each class (ON, PN):

- shares issued = the largest registry count among the class's tickers, visible at the reading and
  at most 100 days older than the reading session; a corporate action on any of the company's
  tickers with an ex-date after the count's session and on or before the reading session makes the
  count unusable, since it is on the old scale;
- shares outstanding = issued × (1 − filed treasury / filed capital), both from the newest
  statement's capital table, where the unknown unit cancels (treasury is a median of 0% of capital
  and 3.3% at the 95th percentile); the ratio is skipped when the table is missing, its capital is
  zero or its treasury exceeds its capital;
- class price = the newest close, within the liquidity window, of the class's most liquid ticker;
  a class with no close in the window takes the other class's price (flag
  `priced_at_other_class`);
- a class the statement reports capital for but the registry lists no ticker of (Banco ABC's ON)
  is estimated as the listed class's count times the filed capital ratio between the two classes,
  at the listed class's price (flag `unlisted_class_estimated`);
- a unit is never priced as shares: it counts for liquidity and as the representative ticker only.

Flag `share_count_unconfirmed` marks a class whose registry count over its filed capital is not
within 0.8 to 1.25 of either 1 or 1,000, or whose statement has no capital table: the cross-check
ADR-0083 asked for, shown beside the figure rather than hidden. Flags qualify a computed market
cap; a company without one carries none. `company_statements` keeps
`shares_on`, `shares_pn` and `share_count_scale` for a future historical read; nothing here reads
them.

**Liquidity.** Average daily traded value = the sum of close × traded quantity over the last 42
sessions, divided by the number of sessions in that window (42, or fewer while the calendar holds
fewer; a session without a candle counts zero), for the company's most liquid
ticker, units included. That ticker represents the company on the screen.

**Sector.** From the FCA's `Setor_Atividade` (`fca_cia_aberta_geral_<year>.csv`, in the zip the
`cvm_filings` source already reads), classified at the edge after dropping the holding prefix
"Emp. Adm. Part. - ": `financial` for Bancos, Intermediação Financeira, Seguradoras e Corretoras,
Previdência Privada, Crédito Imobiliário, Arrendamento Mercantil, Factoring, Securitização de
Recebíveis and Bolsas de Valores/Mercadorias e Futuros; `utility` for Energia Elétrica and
Saneamento, Serv. Água e Gás; `other` for the rest. A company whose newest statement uses the
financial chart is financial whatever its sector says.

**Statuses and exclusions.** Each company gets one status from `companyFundamentals`, the first
that applies: `financial`, `no_statement`, `stale_statement` (newest visible period end more than
200 days before the reading session; a company on time is at most about 184 days behind),
`incomplete_statement` (the trailing chain is broken, a line a formula needs is empty, or total
assets are zero: ADR-0083's placeholder statements), `no_price`, `no_share_count`, else `computed`.
Each figure is still filled when its own inputs exist, so a company without a price keeps its
return on capital. `rankCompanies` then gives every company it leaves out exactly one reason, the
first that applies: `financial`, `utility` (only when the filter is on), the status above when it
is not `computed`, `non_positive_ebit`, `non_positive_enterprise_value`,
`non_positive_capital`, `below_liquidity`.

**One universe, three rankings.** A ranked company has both metrics. Each row carries its earnings
yield rank, its return on capital rank and its combined rank (the Magic Formula): ranks are
sequential, a single metric sorts descending with the company id breaking ties, the combined rank
sorts by rank sum, then earnings yield descending, then company id. The "Valor" and "Qualidade"
screens are the same rows sorted by one rank, so a company never appears in one and vanishes from
another. Financial companies are always out; utilities are behind a filter that starts on; the
liquidity floor defaults to R$ 1 million a day (126 companies ranked on 2026-12-02; 164 with no
floor, 111 at R$ 3 million, 95 at R$ 10 million).

**No look-ahead.** A statement's `asOf` is the end of its delivery day in São Paulo (03:00 UTC of
the next day), so a reading at a session's close sees only statements delivered on earlier days:
ADR-0083's "pair with the next session's close", by construction rather than by caller discipline.
Share counts and candles follow the engine's usual `asOf <= at` rule.

**Engine (amends ADR-0013).** Two methods, no `ENGINE_VERSION` bump (nothing checkpointed reads
them):

- `companyFundamentals({ view, companies, statements, shareCounts, at })` returns one
  `CompanyFundamentals` per company: status, representative ticker, the statement used, EBIT,
  market cap, enterprise value, capital employed and average daily traded value in centavos, the
  three ratios as decimal strings, and flags. It does the point-in-time selection (newest version
  per period among the visible ones), the trailing twelve months and every formula; its
  thresholds are a public constant, `companyFundamentalsThresholds`. `apps/web`'s
  `fundamentalsAsOf` and `trailingTwelveMonths` (ADR-0083) move into it and are deleted.
- `rankCompanies({ companies, spec })`, pure over the first method's output, with
  `spec = { minAverageDailyTradedValue, excludeUtilities }`, returns the ranked rows and the
  excluded companies with their reason.

Ratios are rounded half-even to six decimal places and ranked on the rounded value, so a ranking is
reproducible from a stored reading alone.

**Computed nightly, read from a snapshot.** Computing on request would load two months of candles
and two years of statements for some 330 companies on every page view, against Neon's 5 GB
monthly transfer on the free plan. A nightly step after ingestion, when COTAHIST succeeded,
computes `companyFundamentals` at the newest session's close and replaces `company_fundamentals`
(one row per company: the engine's reading as `jsonb` behind a contracts-side schema, the company
name, its tickers, the statement's CVM link) in one transaction. The screen reads the snapshot and
ranks it on the server with the user's filters; the asset page reads one row. A stored reading
that no longer parses is treated as absent until the next night. Only the newest snapshot is
kept; a ranking backtest (out of scope) will need its own history.

The snapshot only moves forward. The step does nothing, and says so in the nightly report, when
its session is older than the stored snapshot's or older than the newest session in
`listed_shares`: a manual run on a past session, or a COTAHIST catch-up that ends behind the
registry, would see no share count (the counts are the newest registry's, not a history) and
would replace a good ranking with an empty one. A reading with no company at all is a failure and
leaves the stored rows in place, like an engine refusal.

One company's bad source data never costs the others their reading. A statement figure that does
not fit a safe integer of centavos (a statement filed in the wrong scale) makes that company
`incomplete_statement`; a market cap that does not fit (a garbage share count) makes it
`no_share_count`.

**Data additions.**

- `company_statements` gains the eight accounts above (`3.04.06` for the quarter and the year to
  date) and the capital table's raw counts per class (capital and treasury, as filed).
  `cvm_statement_files` gains `lines_version`; a file read under an older version is requested
  unconditionally again, and its rows fill only the new, still empty columns of a version already
  stored (`COALESCE(existing, new)`), so ADR-0083's "nothing is overwritten" holds for every
  figure already there. The backfill treats a year as done only at the current version.
- `listed_shares` (ticker, share class, shares, session; newest only): the registry's cash rows,
  read by the `instruments` source from the file it already downloads. A row is kept when its
  specification's first token and ticker suffix agree (ON with 3; PN, PNA to PND with 4 to 8;
  UNT with 11) and its count is above 1: a count of exactly 1 is the registry's placeholder for a
  capital it does not carry (41 of the 626 rows of 2026-11-12, all shells or untraded). When the table is empty the source reads the registry of
  the newest session it has already ingested, once, so the first snapshot does not wait for B3's
  next file.
- `company_sectors` (CNPJ, the CVM's activity label, the class above, reference date), written by
  `cvm_filings`.
- A company's tickers are the listed shares whose first four characters match one of its FCA
  tickers (ADR-0060) and whose session is within 10 days of the newest session in `listed_shares`;
  a four-character root two CNPJs claim is ignored. A ticker the registry stopped listing (a PN
  class converted to ON) therefore leaves the company within days instead of holding it at
  `no_share_count`, and one partial file does not drop the tickers it omits.

All four are shared reference data, read-only to users (CLAUDE.md principle 5): no isolation test.

**Screens.** A "Fundamentos" tab beside the radar on the watchlist page: the ranking table (rank,
ticker, company, earnings yield, return on capital, EV/EBIT, enterprise value, market cap,
liquidity, statement date, flags), a switch between Magic Formula, Valor and Qualidade, top N, the
liquidity floor and the utilities filter, and the list of companies left out with the reason. The
asset page gets a fundamentals panel: the three ratios, then EBIT (twelve months), market cap,
enterprise value and capital employed, the statement's date and CVM link, ADR-0083's ODbL
attribution. A stored snapshot that cannot be read shows its own message, distinct from no
snapshot yet. "Criar carteira-alvo" waits for #407.

## Consequences

- The ranking is as fresh as the last nightly run; a session whose COTAHIST failed leaves
  yesterday's snapshot in place, with its session shown.
- While B3's registry publishes no new file the counts age; past 100 days every company turns
  `no_share_count`. The `instruments` source failing is already visible in the nightly report.
- A company whose only traded instrument is its unit has no class price and reads `no_price`
  (unit composition is not in the registry).
- Statements read before this ADR lack the new lines until their file is read again: the four
  current files on the first night, older years on the owner's next manual runs.

## Considered options

- **Greenblatt's literal net fixed assets (PP&E only)**: simplest, and wrong for concessions,
  malls and homebuilders by one or two orders of magnitude (figures above).
- **All non-current assets as fixed capital**: would count deferred taxes, judicial deposits and
  equity-method investments, whose income the EBIT here excludes.
- **Share counts from the CVM capital table**: point in time and with history, but the unit is
  only inferred (unknown for a third), and it lags reverse splits by up to six months. Kept in the
  table for the future ranking backtest, which has no registry history to read.
- **A count age limit of days**: would have emptied the ranking during the registry gap observed
  while planning; a slow-moving count plus the corporate-action guard is the better trade.
- **Separate universes per screen** (earnings yield needing no capital, and so on): three lists
  that disagree about who is in; one universe is easier to read and to test.
- **Computing on request** (the issue's first idea): correct but pays the full read on every view.
- **Excluding on the "200 days" rule by delivery date instead of period end**: a late filer of an
  old period would look fresh.
