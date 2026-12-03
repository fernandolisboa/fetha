---
status: accepted
date: 2026-12-02
---

# Company fundamentals come from the CVM's DFP and ITR statements, stored point in time (#408, amends 0017, 0060)

## Context

Screens such as the Magic Formula (#409) need EBIT, debt, cash, working capital, fixed assets and
share counts per company, as they were known on each date. Fetha already reads the CVM's open
data for filings and the ticker-to-CNPJ map (ADR-0060); the same publisher, under the same ODbL
license, publishes every listed company's annual (DFP) and quarterly (ITR) statements:
`https://dados.cvm.gov.br/dados/CIA_ABERTA/DOC/{DFP,ITR}/DADOS/{dfp,itr}_cia_aberta_<year>.zip`.
The planning pass took every recommendation of the issue; this records them with the measurements
behind them.

Measured on 2026-12-02 against the files CVM regenerated on 2026-11-29:

| file     | zip     | inflated (19 entries) | needed entries                                | statements | parse | peak RSS |
| -------- | ------- | --------------------- | --------------------------------------------- | ---------- | ----- | -------- |
| ITR 2025 | 31.7 MB | 842 MB                | BPA/BPP/DRE con + ind, capital, index: 326 MB | 2,085      | 3.5 s | 275 MB   |
| ITR 2026 | 29.6 MB |                       |                                               | 1,910      | 3.0 s |          |
| ITR 2024 | 32.7 MB |                       |                                               | 2,161      | 3.2 s | 292 MB   |
| ITR 2019 | 24.4 MB | 656 MB                |                                               | 1,832      | 2.8 s | 245 MB   |
| DFP 2025 | 12.9 MB | 287 MB                |                                               | 673        | 1.1 s | 248 MB   |
| DFP 2019 | 11.2 MB |                       |                                               | 671        | 1.0 s | 188 MB   |

Parse is the whole streamed read in the development sandbox (Node 22, one core): download chunks
in, statements out, before any database write; peak RSS includes Node's own baseline of about
80 MB. ITR 2022, 2023 and 2024 are already above ADR-0060's 32 MB zip cap.

## Decision

**What is stored.** A curated, standardized set of lines per (CNPJ, form, period end,
version) in `company_statements`, not every line of every statement:

| line                                  | standard chart account |
| ------------------------------------- | ---------------------- |
| revenue                               | `3.01`                 |
| EBIT                                  | `3.05`                 |
| net income (consolidated, all owners) | `3.11`                 |
| total assets                          | `1`                    |
| current assets                        | `1.01`                 |
| cash and equivalents                  | `1.01.01`              |
| short-term investments                | `1.01.02`              |
| PP&E                                  | `1.02.03`              |
| current liabilities                   | `2.01`                 |
| short-term loans and financing        | `2.01.04`              |
| long-term loans and financing         | `2.02.01`              |
| equity                                | `2.03`                 |

plus ON and PN shares outstanding (capital minus treasury, from `composicao_capital`), the chart
(`standard` or `financial`), the basis (`consolidated` or `individual`), the fiscal year's start,
the delivery date (`DT_RECEB`), the version (`VERSAO`) and the RAD link when the index has one.
The form (`itr` or `dfp`) is the CVM's name for the kind of statement; the column is not called
`document`, which already means the filed artifact a RAD link points to (ADR-0060).
Income lines come twice from an ITR, for the quarter and for the year to date, and once from a
DFP, for the year (its year to date); this is the statement's period kind: quarter, year to date
or annual. Only the current period (`ORDEM_EXERC = ÚLTIMO`) is read; the comparative columns are
the previous year's figures as restated, which point-in-time reads must not see early. About
2,800 rows a year (2,100 ITR + 700 DFP); the parsed rows of ITR 2025 serialize to 1.8 MB of JSON,
so 2019 to 2026 is in the order of 20 MB on Neon, far under the 300 MB the planning pass set as
the stop line.

**Amounts.** `VL_CONTA` is multiplied by 1,000 when `ESCALA_MOEDA` is `MIL` and kept as is when it
is `UNIDADE`, with `decimal.js`, and stored in an unconstrained Postgres `numeric`, so every
amount is exact reais (never a JavaScript `number`). Earnings per share (`3.99.*`) are reais per
share whatever the scale and are never multiplied.

**Consolidated first.** A company's consolidated statement is stored; its individual one only
when it files no consolidated statement for that period and version, or files one whose every
line is zero (731 of 2,085 ITR 2025 statements). The zeros are a placeholder beside a real
individual statement: TIM S.A.'s DFP 2025 consolidated lines are all 0 while its individual one
reports R$ 26.6 billion of revenue, and Rio Paranapanema and CLI Sul do the same, CLI Sul in all
three 2025 ITRs. Re-read after that rule, DFP 2025 gives 673 statements and ITR 2025 2,085, none
skipped, and no stored statement has zero total assets and zero equity except three new
companies' first quarter (Belora RDVC City, Revee, OranjeBTC), whose only statement is all zero
as filed.

**Financial companies.** Banks and insurers file another chart under the same codes (`3.01`
"Receitas de Intermediação Financeira", `1.01` "Caixa e Equivalentes de Caixa"). A statement is
`financial` when its `3.01` is not "Receita de Venda de Bens e/ou Serviços" or its `1.01` is not
"Ativo Circulante" (91 of 2,085 in ITR 2025). For them v1 stores total assets, equity (the
depth-two `2.xx` account named "Patrimônio Líquido…") and net income (the depth-two `3.xx` account
named "Lucro… do Período"), and leaves revenue, EBIT and every working-capital line empty.

**Share counts.** `composicao_capital` carries no unit, and companies fill it in units or in
thousands alike (Petrobras files 7,442,231,382 ON shares; Vale files 4,539,008 for about 4.5
billion). Net income attributable to the controlling shareholders over basic earnings per share
(the ON line, else the smallest non-zero class, so a class filed per unit or per lot cannot skew
it) gives the count the company itself used; the base-10 order of its ratio to the filed count says
`unit` (within ±0.5 of 0) or `thousand` (within ±0.5 of 3), and the counts are stored in units. Any
other ratio, a missing or zero EPS, or a missing capital table leaves the scale `unknown` and the
counts empty rather than guessed. ITR 2025: 906 unit, 409 thousand, 770 unknown; spot checks of
Itaú, Ambev, WEG, B3, Magazine Luiza, Itaúsa and Engie come out right. A company that files both
the counts and the EPS per thousand shares would pass as `unit` and be 1,000 times too small; the
quant review of #409 must cross-check market capitalization before it ranks on it. The 2019 zips
have no `composicao_capital` entry at all, so 2019 counts are all `unknown`.

**Point in time.** The statement entries carry only each period's newest version; the index entry
lists every version with its own `DT_RECEB`. A statement is stored with the delivery date of the
version it carries and is visible only from that date; a restatement is a new row, and nothing is
overwritten (`ON CONFLICT DO NOTHING`, the same rule as `company_filings`). The nightly read
therefore keeps each version it saw; a version superseded before Fetha first read its file (any
backfilled year) is lost, and its period stays invisible until the surviving version's delivery
date: late, never early. A delivery date past today is dropped and counted, as in ADR-0060.

**Reading them.** Pure helpers in `apps/web`, next to the CVM code, not in `packages/engine` (no
`ENGINE_VERSION` bump; #409 decides what the engine receives):
`companyStatementsDeliveredBy(db, cnpj, date)` loads the versions delivered on or before `date`;
`fundamentalsAsOf(statements, cnpj, date)` keeps each period's newest version among them; and
`trailingTwelveMonths(statements)` returns trailing income and the newest balance sheet with
`decimal.js`. When the newest statement is a DFP its year is the trailing figure, provided it
spans at least 360 days (a shorter one is a stub after a fiscal-year change, and leaves income
empty); otherwise the last four quarters are chained back by date (each quarter starts the day
after the previous one ends), where the fourth quarter of a fiscal year is the DFP's year minus
the nine months of that year's third ITR. A broken chain or a quarter missing a line leaves that
line empty, and so does any statement in the chain whose basis (consolidated or individual) or
chart differs from the newest one's: those figures do not add up.

"As of `date`" includes statements delivered on `date` itself. CVM receives them during the day,
usually after the close, so a reader that pairs them with prices must use the next session's
close, or ask for the day before in a historical run.

**Parsing and size caps.** The zip is streamed (`fflate`'s `Unzip`): only the needed entries
inflate, chunk by chunk as the download arrives, and each line is handed to the parser as soon as
it is complete, so no entry is ever held inflated whole. fflate does buffer the compressed bytes
of an entry until it reaches that entry's end, which the 64 MB zip cap bounds. The parser keeps
only in-scope lines
(per-row Zod, ADR-0060's rule: more than 20 malformed in-scope rows, a wrong field count included when the line's account is in scope,
fail the whole file) and keeps what an account's description says as a label rather than the
string, which would pin its whole inflated chunk in memory (with the strings kept, ITR 2025 peaked
at 597 MB RSS and did not fit a 256 MB heap; with labels it runs under a 96 MB heap). Caps: 64 MB
per zip, checked on `Content-Length` and on the bytes received; 256 MB per entry, declared and
inflated (the inflated count is what holds, since a header can understate); and the needed
entries' count times 256 MB for the whole file. A needed entry name that appears twice is refused:
only a crafted zip does that. An error stops the read and cancels the download. The download times out after 30 s (ITR 2025 took 0.6 s from the sandbox).

**Function limits.** The largest needed entry (ITR 2025 `BPP_ind`, 93 MB inflated) streams within
the whole-file figures above: about 3.5 s and under 300 MB RSS, against a 2 GB function and a
300 s `maxDuration`. No chunking across invocations per entry is needed; the source still reads its
files one at a time and leaves the rest to the next run when its deadline passes (below).

**Ingestion.** A ninth source, `cvm_fundamentals`, session-bound like the others (ADR-0017). Like
`cvm_filings` the files are cumulative, so the first session an invocation attempts reads them
and every other gap shares that outcome, and the source stays out of `ingest().ok`: nothing in the
run reads it, and a CVM outage shows in the nightly report and the owner's manual run without
turning the cron red. It runs last, after `ptax`, so its weekly read never costs another source its
start budget: no session starts past 80% of `maxDuration`. It reads, in order, this year's ITR,
last year's DFP, last year's ITR and this year's DFP; no file starts past 85%, and the files left
make the session `pending`, read by the next run. Each request is conditional on the stored
`Last-Modified` (`cvm_statement_files`, one row per file): a 304, or the same header from a server
that ignored the condition, reads nothing; CVM regenerates every file weekly, so a night with no
regeneration costs four small requests. A file's statements and its `Last-Modified` are written in
one transaction. A 404 (the year not generated yet) is recorded as read with no header and is not
an error.

**Backfill.** Only the owner's manual trigger (ADR-0042) backfills, one year per invocation (its
ITR and DFP), newest first from two years ago down to 2019. A year is done once both files have a
row in `cvm_statement_files`; a manual run that finds none left reports the source `skipped` with
no rows from the backfill. It runs after the session-bound read, within the same 80% start budget,
writes no `ingestion_runs` row, and its failure is reported like the source's own. Six manual
runs fill 2024 down to 2019 once the nightly has read 2025 and 2026.

**Attribution.** ODbL requires it wherever the figures are shown: `marketDataStrings
.companyStatements.attribution` ("Demonstrações financeiras (DFP e ITR) entregues à CVM. Fonte:
dados abertos da CVM (ODbL).") is ready for #409's screen and asset panel; this ticket shows no
figure.

## Consequences

- Two shared reference tables, read-only to users (CLAUDE.md principle 5): `company_statements`
  and `cvm_statement_files`. No user-scoped table, so no isolation test.
- No new cron and no environment variable. The e2e suite's manual triggers do not backfill: the
  nightly job skips the backfill whenever it replays recorded instruments registries
  (`E2E_B3_INSTRUMENTS_DIR`, set only by CI's e2e job), so CI never downloads past years. The
  session-bound read of the current files still runs there, against the real CVM.
- Share counts are `unknown` for about a third of the statements, mostly closed or loss-making
  companies without a usable EPS; #409 excludes those companies rather than guess.
- A company that changes CNPJ keeps its old statements under the old CNPJ, as with filings.

## Considered options

- **Every line of every statement**: ITR 2025's six statement entries alone hold 1.62 million
  lines, 813,095 of them current-period; hundreds of times the curated table, for lines no screen
  reads.
- **Backfill from 2024 only**, matching price history: cheaper, but a future ranking backtest and
  trailing figures for 2024 need 2023 and before; the backfill costs six owner clicks.
- **The comparative columns for the prior-year quarter**: would give trailing figures without
  last year's own ITRs, but they are restated numbers known only at the later delivery date.
- **Statements in the engine**: kept at the edge until #409 settles the engine method's inputs.

## Addendum: more lines, a lines version, and the engine reads them (2026-12-03, #409, ADR-0087)

`company_statements` gains the equity-method result (`3.04.06`), non-controlling interests
(`2.03.09`), the long-lived operating assets (`1.02.01.04` to `1.02.01.06`, `1.02.02.02`,
`1.02.04`, `1.02.04.02`) and the capital table's raw counts. `cvm_statement_files.lines_version`
makes a file read under an older version be requested unconditionally again; its rows fill only the
new, still empty columns of a version already stored, so nothing that was stored is overwritten.
`fundamentalsAsOf`, `trailingTwelveMonths` and `companyStatementsDeliveredBy` are gone from
`apps/web`: the engine's `companyFundamentals` does the point-in-time selection and the trailing
twelve months, and the edge stamps a statement visible from the end of its delivery day, which
replaces "pair it with the next session's close". Market capitalization reads B3's registry
counts, not the EPS-inferred `shares_on` and `shares_pn`, which stay stored. ADR-0087 has the full
decision.
