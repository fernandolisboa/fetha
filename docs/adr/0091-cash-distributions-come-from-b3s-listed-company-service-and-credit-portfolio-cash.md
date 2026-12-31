---
status: accepted
date: 2026-12-03
---

# Cash distributions (proventos) come from B3's listed-company service and credit portfolio cash (#410, amends 0007, 0021)

## Context

Fetha has no dividend data (ADR-0070: B3 options are dividend-protected, so pricing never needed
any). A portfolio of stocks and FIIs, though, earns much of its return as dividends, JCP and FII
income ("rendimentos"). Today the real portfolio's derived cash (ADR-0021) ignores the proventos
the user received, and a paper portfolio (ADR-0085) understates the return of every payer.

B3's listed-company service answers one JSON document per issuer:
`https://sistemaswebb3-listados.b3.com.br/listedCompaniesProxy/CompanyCall/GetListedSupplementCompany/<base64
of {"issuingCompany":"PETR","language":"pt-br"}>`. Its `cashDividends` rows carry `isinCode`,
`label` (`DIVIDENDO`, `JRS CAP PROPRIO`, `RENDIMENTO`), `rate` per share in Brazilian number
format, `lastDatePrior` (the last session "com"), `paymentDate`, `approvedOn` and `relatedTo`.
Measured on 2026-12-03: it serves companies and FIIs alike (HGLG, KNRI), covers roughly the last
twelve months of "com" dates (PETR from 2025-12-22, HGLG from 2025-12-30), lists rights and
subscription-receipt ISINs next to the shares' own (BBAS `A04OR`, HGLG `R26M17`), and answers an
unknown code with an empty company rather than an error. Its paged history sibling,
`GetListedCashDividends` (by trading name), reaches back to 2007 but has neither ISIN nor payment
date, so it cannot place a credit on the day cash landed. The owner approved this service as the
source on 2026-12-02.

## Decision

**Source.** `market-data` reads `GetListedSupplementCompany` as a reference source, `proventos`,
on the same footing as ADR-0062's index service: a public B3 data service under its Market Data
policy v3.0.4 §7.9/§7.10 (end-of-day and historical data redistributed free, no prior
authorisation), never an HTML page, never an intraday value, from the nightly job alone. This
amends ADR-0007's narrowed exclusion a second time: B3's listed-company service may be read for
corporate-event reference data, one request per issuer per night.

**Universe and budget.** The nightly step fetches the issuers (ticker's first four letters) of
every stock or fund ticker that any user follows or holds in any portfolio, market indexes
excluded, sequentially, at most 80 issuers per run, oldest-fetched first, so a large universe
rotates instead of failing. A failed or malformed issuer is counted and skipped; the step reports
`partial` or `failed` without turning the cron red, like the other reference sources. It may only
start before 76% of the run's `maxDuration` has elapsed and stops issuing new requests past 79%,
budget fractions placed after PTAX and before `cvm_fundamentals` (ADR-0083) in `ingest.ts`'s start
order so the heaviest reference sources still get their own share of the run; an issuer not
reached before the hard stop is left untouched and rotates to the next night. When every issuer
attempted in a run fails, the step reports `failed` instead of `succeeded` so a same-day manual
re-run retries it; a partial failure still reports the run as having happened, with the failure
count folded into the skipped-row total, and does not advance `last_fetched_at` for the issuers
that failed.

**Ticker from ISIN.** A row is kept only when its ISIN decodes to a ticker by B3's ISIN layout
(`BR` + issuer + security type + class): `AC` + `NOR` → 3, `NPR` → 4, `NPA` → 5, `NPB` → 6, `NPC`
→ 7, `NPD` → 8; `CD` (units) and `CT` (fund quotas) → 11. Rights, receipts and anything else are
skipped and counted. A decoded ticker nobody holds is stored anyway: the table is shared reference
data.

**Storage.** `cash_distributions` (shared, read-only reference data): ticker, ISIN, kind
(`dividend | jcp | income`), amount per share as `numeric` stored exactly as published, last "com"
session, payment date (nullable: a row announced without one), approval date, first-seen instant.
The natural key is (ISIN, kind, last "com" date, payment date, approval date) — amount is
deliberately excluded from it: re-reading the same window with an unchanged amount inserts
nothing, and a restated amount for the same announcement replaces the stored one instead of
duplicating the row. A row whose payment date gets published later is a new key (payment date
joins the key once it exists); the stale undated row for the same (ISIN, kind, last "com" date,
approval date) is deleted in the same transaction. No backfill before the service's window: the
history call has no payment date (see Context); a backdated simulation (#406) that wants older
proventos records its own decision.

`cash_distribution_issuers` (shared, operational: per-issuer fetch state, not user-facing) tracks
each issuer's `last_fetched_at`, read by the rotation above. On every run, once the current
universe is computed successfully, an issuer no longer followed or held by any user is dropped
(LGPD minimization); an upstream failure that degrades the universe to empty never prunes, so it
can never be read as "nobody follows or holds anything any more".

**Paper portfolios: derived, never stored.** A paper portfolio's cash adds, for each distribution
of a ticker it holds, the position held at the end of the last "com" session (fills on or before
that session, split-adjusted like every other position, ADR-0052) times the amount, credited on
the payment date once that date is on or before today. JCP is credited net of the 15% income-tax
withholding (`gross − round(gross × 0.15)`, centavos half-up): that is what lands in the account.
Dividends and FII income are credited gross. Nothing is reinvested; a rebalance may spend the
cash. It is ledger arithmetic at the portfolio edge (ADR-0021 item 3), a pure function with a
no-look-ahead property test: a fill dated after the "com" session never receives the
distribution.

**Real portfolio: the user's own export.** The B3 investor area's "Movimentação" export (`.xlsx`,
columns `Entrada/Saída`, `Data`, `Movimentação`, `Produto`, `Instituição`, `Quantidade`, `Preço
unitário`, `Valor da Operação`, found by header name, read by ADR-0021's OOXML reader under its
caps) imports credit rows whose `Movimentação` is exactly `Dividendo`, `Juros Sobre Capital
Próprio` or `Rendimento` into `cash_entries`: user-scoped and portfolio-scoped by the same
composite foreign key as `fills` (`(portfolio_id, user_id)` → `portfolios(id, user_id)`, ADR-0085).
The import action always resolves the user's own real portfolio itself (never a client-supplied
portfolio id) and writes only there — a paper portfolio is credited by `creditPaperDistributions`
instead, never by an import; the repository itself refuses an insert against a non-real portfolio
ref as a second line of defense. `Valor da Operação`
is stored as the credited amount in centavos: the export already shows JCP net. Every other row
(trades, transfers, "- Transferido" variants, subscriptions, bonus shares) is skipped and counted.
Each row has an import key like ADR-0021 item 7 (SHA-256 of normalized date, kind, ticker,
institution, quantity and amount plus its occurrence index), unique per user, so a re-import
inserts nothing. The real portfolio's derived cash adds these entries. Reference data never
credits the real portfolio: the export is the record of what was paid.

**Display.** Carteira shows the proventos credited to the selected portfolio by month, with kind
and ticker, and the paper portfolio's "sem proventos" note goes away.

## Consequences

- Stock dividends and subscriptions ("bonificação", "subscrição") stay out; splits and bonus
  shares stay with the corporate-action factors (ADR-0052).
- `cash_entries` ships with isolation tests and joins the LGPD export and deletion (ADR-0027).
- A paper portfolio created today receives every distribution whose "com" date is on or after
  its first fill; history before the service's window is out of reach until #406 decides.
- The ISIN rule is B3's published coding layout; an issuer with an unusual class is skipped and
  counted rather than guessed.
- Known limitation: payment date is part of `cash_distributions`' natural key, so a restatement
  that changes an _already-dated_ row's payment date does not replace it the way an undated row
  turning dated does — both rows stay, as two installments rather than one corrected one. Accepted
  for now; revisit if B3 is observed doing this in practice.

## Addendum: the same service for share events (2026-12-24, #496)

ADR-0105 also reads `stockDividends` from this service, for splits, groupings and bonuses.

## Addendum: a partial proventos run stays pending (2026-12-29, #517)

When an issuer failed, was not reached before the hard stop or did not fit in the batch of 80, the step reports
`pending`, so the day is not marked as succeeded. A later run the same day (UTC, the marker's date) asks only for
the issuers not fetched that day. When every issuer attempted fails and none was fetched
earlier that day, the step still fails; a later run with only failing issuers left stays `pending`.

## Addendum: fraction auctions (2026-12-30, #564)

`cash_entries.kind` adds `fraction`: the Movimentação credit labelled `Leilão de Fração`, the cash
of a fraction a split or bonus left (ADR-0021, #564). Its quantity may be fractional: the column is
then null and the exact text stays in the import key, so the other kinds' keys are unchanged. The
debit `Fração em Ativos` stays skipped. The two labels come from two independent open-source readers
of the export (github.com/rafaelfqueiroz/allmywallet/issues/118 and
github.com/mateusmachado90/luiza_assets_reports/issues/63), not from a B3 document. A paper
portfolio has no import: its credit is derived (addendum below).

## Addendum: fractions of a paper portfolio (2026-12-31, #567)

B3's auction price is not available as reference data, and the auction happens weeks later at
another price. A paper portfolio is therefore credited each long stock fraction times the raw daily
close of the first session on or after the ex-date in which the ticker has a candle, on that
session, once the candle's `asOf` is at or before the instant read. If another split is ex-dated
after the fraction's ex-date and up to that session, the fraction is first divided by its factor, so
both are on one basis. Half-up to centavos, derived on read, never stored. A credit of zero
centavos still counts as paid. When a later event of the ticker cannot be applied, the holding goes
back to its recorded quantity (ADR-0021) and its earlier fraction credits go with it. The real
portfolio is unchanged.
