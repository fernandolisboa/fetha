import { Decimal } from "decimal.js";

import type { ShareCountScale, StatementBasis, StatementChart, StatementForm } from "../../schema";

import { CvmFileFormatError, digitsOf, failOnTooManySkipped } from "./parser";
import {
  capitalRowSchema,
  companyStatementSchema,
  radDocumentUrlSchema,
  statementIndexRowSchema,
  statementRowSchema,
  type CapitalRow,
  type CompanyStatement,
  type StatementIndexRow,
} from "./schema";

type StatementKind = "BPA" | "BPP" | "DRE";

type StatementEntry =
  | { kind: "index" }
  | { kind: "capital" }
  | { kind: "statement"; statement: StatementKind; basis: StatementBasis };

// The entries of a DFP or ITR zip this ingestion reads (docs/adr/0083); every
// other entry (cash flows, equity changes, value added, auditors' reports)
// is never inflated. The individual statements are read only to stand in for
// a company that files no consolidated one.
export function statementEntries(
  form: StatementForm,
  year: number,
): ReadonlyMap<string, StatementEntry> {
  const prefix = `${form}_cia_aberta`;
  const suffix = `${String(year)}.csv`;
  const entries = new Map<string, StatementEntry>([
    [`${prefix}_${suffix}`, { kind: "index" }],
    [`${prefix}_composicao_capital_${suffix}`, { kind: "capital" }],
  ]);
  for (const statement of ["BPA", "BPP", "DRE"] as const) {
    entries.set(`${prefix}_${statement}_con_${suffix}`, {
      kind: "statement",
      statement,
      basis: "consolidated",
    });
    entries.set(`${prefix}_${statement}_ind_${suffix}`, {
      kind: "statement",
      statement,
      basis: "individual",
    });
  }
  return entries;
}

// Depth-one and depth-two accounts (enough to tell the chart apart and to
// find a financial company's equity and net income), the deeper standard
// accounts curated below, the controlling shareholders' share of net income
// and basic earnings per share (both only to check the share count's unit).
const IN_SCOPE_ACCOUNT =
  /^(\d(\.\d{2})?|1\.01\.0[12]|1\.02\.01\.0[4-6]|1\.02\.02\.02|1\.02\.0[34]|1\.02\.04\.02|2\.01\.04|2\.02\.01|2\.03\.09|3\.04\.06|3\.\d{2}\.01|3\.99\.01\.\d{2})$/;

// Bumped whenever this parser reads a line it did not before, so a file read
// under an older version is read again and fills the new columns
// (docs/adr/0087).
export const STATEMENT_LINES_VERSION = 2;

const STANDARD_BALANCE = {
  totalAssets: "1",
  currentAssets: "1.01",
  cash: "1.01.01",
  shortTermInvestments: "1.01.02",
  propertyPlantEquipment: "1.02.03",
  longTermReceivables: "1.02.01.04",
  longTermInventories: "1.02.01.05",
  longTermBiologicalAssets: "1.02.01.06",
  investmentProperty: "1.02.02.02",
  intangibles: "1.02.04",
  goodwill: "1.02.04.02",
  currentLiabilities: "2.01",
  shortTermDebt: "2.01.04",
  longTermDebt: "2.02.01",
  equity: "2.03",
  nonControllingInterest: "2.03.09",
} as const;

const STANDARD_REVENUE = "3.01";
const STANDARD_EBIT = "3.05";
const STANDARD_EQUITY_METHOD_INCOME = "3.04.06";
const STANDARD_NET_INCOME = "3.11";

// The CVM's standard chart is fixed for these two accounts; a bank's or an
// insurer's chart reuses the codes for other lines ("Receitas de
// Intermediação Financeira", "Caixa e Equivalentes de Caixa").
const STANDARD_REVENUE_DESCRIPTION = "receita de venda de bens e/ou serviços";
const STANDARD_CURRENT_ASSETS_DESCRIPTION = "ativo circulante";
const FINANCIAL_EQUITY = /^patrimônio líquido/;
const FINANCIAL_NET_INCOME = /^lucro.*per[íi]odo$/;
const CONTROLLING_SHARE = /^atribu[íi]do a(os)? s[óo]cios da (empresa )?controladora/;

// An income period no longer than this is a quarter; a longer one is the
// year to date. It also bounds the gap between a nine-month statement and
// its fiscal year's end (../../fundamentals.ts).
export const MAX_QUARTER_DAYS = 100;

// The ratio of shares implied by net income over earnings per share to the
// shares filed must sit within half a decade of 1 (filed in units) or of
// 1,000 (filed in thousands); anything else is left unknown (docs/adr/0083).
const SCALE_TOLERANCE = new Decimal(0.5);
const THOUSAND_ORDER = new Decimal(3);

// What a line's description says, decided as the line is read: keeping the
// description itself would pin the whole inflated chunk it was sliced from.
type AccountLabel =
  "standard" | "equity" | "net_income" | "controlling_share" | "ordinary_share" | "other";

interface AccountLine {
  label: AccountLabel;
  amount: Decimal;
}

interface StatementDraft {
  balance: Map<string, AccountLine>;
  results: Map<string, Map<string, AccountLine>>;
}

interface Columns {
  index: (name: string) => number;
  count: number;
}

function isInScope(columns: Columns, fields: readonly string[]): boolean {
  return IN_SCOPE_ACCOUNT.test(fields[columns.index("CD_CONTA")]?.trim() ?? "");
}

// Some companies file a consolidated statement of zeros beside a real
// individual one (TIM S.A., DFP 2025); the zeros are a placeholder, not
// figures (docs/adr/0083).
function carriesFigures(draft: StatementDraft): boolean {
  const lines = [
    ...draft.balance.values(),
    ...[...draft.results.values()].flatMap((period) => [...period.values()]),
  ];
  return lines.some((line) => !line.amount.isZero());
}

export interface ParsedCompanyStatements {
  statements: CompanyStatement[];
  skipped: number;
}

export interface StatementsParser {
  line: (entry: string, line: string) => void;
  finish: () => ParsedCompanyStatements;
}

function statementKey(cnpj: string, referenceDate: string, version: number): string {
  return `${cnpj}|${referenceDate}|${String(version)}`;
}

function normalized(description: string): string {
  return description.normalize("NFC").trim().toLowerCase();
}

function nonEmpty(value: string | undefined): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed.length > 0 ? trimmed : null;
}

function labelOf(account: string, description: string): AccountLabel {
  const text = normalized(description);
  if (account === STANDARD_REVENUE) {
    return text === STANDARD_REVENUE_DESCRIPTION ? "standard" : "other";
  }
  if (account === STANDARD_BALANCE.currentAssets) {
    return text === STANDARD_CURRENT_ASSETS_DESCRIPTION ? "standard" : "other";
  }
  if (FINANCIAL_EQUITY.test(text)) {
    return "equity";
  }
  if (FINANCIAL_NET_INCOME.test(text)) {
    return "net_income";
  }
  if (text === "on") {
    return "ordinary_share";
  }
  return CONTROLLING_SHARE.test(text) ? "controlling_share" : "other";
}

export function daysBetween(start: string, end: string): number {
  return (Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000;
}

// The index links each document over plain http; RAD serves the same path
// over https, the only scheme the link schema accepts (docs/adr/0060).
function radLink(raw: string | undefined): string | null {
  const link = nonEmpty(raw)?.replace(/^http:\/\//, "https://") ?? null;
  return link !== null && radDocumentUrlSchema.safeParse(link).success ? link : null;
}

const IDENTITY_COLUMNS = ["CNPJ_CIA", "DT_REFER", "VERSAO", "DENOM_CIA"];
const STATEMENT_COLUMNS = [
  ...IDENTITY_COLUMNS,
  "MOEDA",
  "ESCALA_MOEDA",
  "ORDEM_EXERC",
  "DT_FIM_EXERC",
  "CD_CONTA",
  "DS_CONTA",
  "VL_CONTA",
];

function requiredColumns(entry: StatementEntry): string[] {
  switch (entry.kind) {
    case "index":
      return [...IDENTITY_COLUMNS, "DT_RECEB", "LINK_DOC"];
    case "capital":
      return [
        ...IDENTITY_COLUMNS,
        "QT_ACAO_ORDIN_CAP_INTEGR",
        "QT_ACAO_PREF_CAP_INTEGR",
        "QT_ACAO_ORDIN_TESOURO",
        "QT_ACAO_PREF_TESOURO",
      ];
    case "statement":
      return entry.statement === "DRE" ? [...STATEMENT_COLUMNS, "DT_INI_EXERC"] : STATEMENT_COLUMNS;
  }
}

function readHeader(line: string, entryName: string, entry: StatementEntry): Columns {
  const names = line.split(";");
  const missing = requiredColumns(entry).find((name) => !names.includes(name));
  if (missing !== undefined) {
    throw new CvmFileFormatError(`${entryName} missing column "${missing}"`);
  }
  return {
    count: names.length,
    index: (name) => {
      const position = names.indexOf(name);
      if (position === -1) {
        throw new CvmFileFormatError(`${entryName} missing column "${name}"`);
      }
      return position;
    },
  };
}

function amountOf(line: AccountLine | undefined): string | null {
  return line ? line.amount.toFixed() : null;
}

function isFinancialChart(draft: StatementDraft, yearToDate: Map<string, AccountLine>): boolean {
  const revenue = yearToDate.get(STANDARD_REVENUE);
  const currentAssets = draft.balance.get(STANDARD_BALANCE.currentAssets);
  return (
    (revenue !== undefined && revenue.label !== "standard") ||
    (currentAssets !== undefined && currentAssets.label !== "standard")
  );
}

function depthTwoMatching(
  lines: Map<string, AccountLine>,
  root: string,
  label: AccountLabel,
): string | undefined {
  return [...lines.entries()]
    .filter(([code]) => /^\d\.\d{2}$/.test(code) && code.startsWith(`${root}.`))
    .filter(([, line]) => line.label === label)
    .map(([code]) => code)
    .sort()
    .at(-1);
}

// The ON share's basic EPS, else the smallest non-zero class: a class line
// filed per unit or per lot would otherwise skew the share-count check.
function earningsPerShare(lines: Map<string, AccountLine>): Decimal | null {
  const basic = [...lines.entries()]
    .filter(([code, line]) => code.startsWith("3.99.01.") && !line.amount.isZero())
    .map(([, line]) => line);
  const ordinary = basic.find((line) => line.label === "ordinary_share");
  if (ordinary) {
    return ordinary.amount.abs();
  }
  if (basic.length > 0) {
    return Decimal.min(...basic.map((line) => line.amount.abs()));
  }
  const total = lines.get("3.99")?.amount.abs();
  return total && !total.isZero() ? total : null;
}

// The capital composition carries no unit, and companies file it in units
// or in thousands of shares alike (Vale files 4,539,008 for about 4.5
// billion shares). Net income over basic earnings per share gives the share
// count the company used, so the order of magnitude of its ratio to the
// filed count tells the two apart; any other ratio is left unknown.
function shareCountScale(
  controllingNetIncome: Decimal | null,
  perShare: Decimal | null,
  filed: Decimal,
): ShareCountScale {
  if (!controllingNetIncome || controllingNetIncome.isZero() || !perShare || filed.lte(0)) {
    return "unknown";
  }
  const order = controllingNetIncome.abs().div(perShare).div(filed).log(10);
  if (order.abs().lt(SCALE_TOLERANCE)) {
    return "unit";
  }
  if (order.minus(THOUSAND_ORDER).abs().lt(SCALE_TOLERANCE)) {
    return "thousand";
  }
  return "unknown";
}

type FiledCapital = Pick<
  CompanyStatement,
  "filedOnCapital" | "filedPnCapital" | "filedOnTreasury" | "filedPnTreasury"
>;

function filedCapitalOf(capital: CapitalRow | undefined): FiledCapital {
  return {
    filedOnCapital: capital?.onCapital ?? null,
    filedPnCapital: capital?.pnCapital ?? null,
    filedOnTreasury: capital?.onTreasury ?? null,
    filedPnTreasury: capital?.pnTreasury ?? null,
  };
}

function sharesOf(
  capital: CapitalRow | undefined,
  controllingNetIncome: Decimal | null,
  perShare: Decimal | null,
): Pick<CompanyStatement, "sharesOn" | "sharesPn" | "shareCountScale"> {
  if (!capital) {
    return { sharesOn: null, sharesPn: null, shareCountScale: "unknown" };
  }
  const on = new Decimal(capital.onCapital).minus(capital.onTreasury);
  const pn = new Decimal(capital.pnCapital).minus(capital.pnTreasury);
  const scale =
    on.isNegative() || pn.isNegative()
      ? "unknown"
      : shareCountScale(controllingNetIncome, perShare, on.plus(pn));
  if (scale === "unknown") {
    return { sharesOn: null, sharesPn: null, shareCountScale: scale };
  }
  const factor = scale === "thousand" ? 1000 : 1;
  return {
    sharesOn: on.times(factor).toFixed(),
    sharesPn: pn.times(factor).toFixed(),
    shareCountScale: scale,
  };
}

function assemble(
  form: StatementForm,
  draft: StatementDraft,
  basis: StatementBasis,
  index: StatementIndexRow,
  capital: CapitalRow | undefined,
): CompanyStatement {
  const starts = [...draft.results.keys()].sort();
  const fiscalYearStart = starts[0] ?? null;
  const lastStart = starts.at(-1);
  const quarterStart =
    form === "itr" &&
    lastStart !== undefined &&
    daysBetween(lastStart, index.referenceDate) <= MAX_QUARTER_DAYS
      ? lastStart
      : null;
  const none = new Map<string, AccountLine>();
  const yearToDate = (fiscalYearStart && draft.results.get(fiscalYearStart)) || none;
  const quarter = (quarterStart && draft.results.get(quarterStart)) || none;
  const chart: StatementChart = isFinancialChart(draft, yearToDate) ? "financial" : "standard";

  const netIncomeAccount =
    chart === "standard" ? STANDARD_NET_INCOME : depthTwoMatching(yearToDate, "3", "net_income");
  const equityAccount =
    chart === "standard" ? STANDARD_BALANCE.equity : depthTwoMatching(draft.balance, "2", "equity");
  const netIncome = (lines: Map<string, AccountLine>) =>
    netIncomeAccount === undefined ? null : amountOf(lines.get(netIncomeAccount));
  const standard = (lines: Map<string, AccountLine>, account: string) =>
    chart === "standard" ? amountOf(lines.get(account)) : null;
  const balance = (account: string) => standard(draft.balance, account);

  const controlling =
    netIncomeAccount === undefined ? undefined : yearToDate.get(`${netIncomeAccount}.01`);
  const controllingNetIncome =
    controlling?.label === "controlling_share"
      ? controlling.amount
      : netIncomeAccount === undefined
        ? null
        : (yearToDate.get(netIncomeAccount)?.amount ?? null);

  return {
    cnpj: index.cnpj,
    form,
    periodEnd: index.referenceDate,
    version: index.version,
    deliveredOn: index.deliveredOn,
    companyName: index.companyName,
    basis,
    chart,
    fiscalYearStart,
    quarterStart,
    revenueQuarter: quarterStart ? standard(quarter, STANDARD_REVENUE) : null,
    ebitQuarter: quarterStart ? standard(quarter, STANDARD_EBIT) : null,
    netIncomeQuarter: quarterStart ? netIncome(quarter) : null,
    revenueYearToDate: standard(yearToDate, STANDARD_REVENUE),
    ebitYearToDate: standard(yearToDate, STANDARD_EBIT),
    netIncomeYearToDate: netIncome(yearToDate),
    totalAssets: amountOf(draft.balance.get(STANDARD_BALANCE.totalAssets)),
    currentAssets: balance(STANDARD_BALANCE.currentAssets),
    cash: balance(STANDARD_BALANCE.cash),
    shortTermInvestments: balance(STANDARD_BALANCE.shortTermInvestments),
    propertyPlantEquipment: balance(STANDARD_BALANCE.propertyPlantEquipment),
    currentLiabilities: balance(STANDARD_BALANCE.currentLiabilities),
    shortTermDebt: balance(STANDARD_BALANCE.shortTermDebt),
    longTermDebt: balance(STANDARD_BALANCE.longTermDebt),
    equity: equityAccount === undefined ? null : amountOf(draft.balance.get(equityAccount)),
    equityMethodIncomeQuarter: quarterStart
      ? standard(quarter, STANDARD_EQUITY_METHOD_INCOME)
      : null,
    equityMethodIncomeYearToDate: standard(yearToDate, STANDARD_EQUITY_METHOD_INCOME),
    nonControllingInterest:
      basis === "consolidated" ? balance(STANDARD_BALANCE.nonControllingInterest) : null,
    longTermReceivables: balance(STANDARD_BALANCE.longTermReceivables),
    longTermInventories: balance(STANDARD_BALANCE.longTermInventories),
    longTermBiologicalAssets: balance(STANDARD_BALANCE.longTermBiologicalAssets),
    investmentProperty: balance(STANDARD_BALANCE.investmentProperty),
    intangibles: balance(STANDARD_BALANCE.intangibles),
    goodwill: balance(STANDARD_BALANCE.goodwill),
    ...sharesOf(capital, controllingNetIncome, earningsPerShare(yearToDate)),
    ...filedCapitalOf(capital),
    documentUrl: index.documentUrl,
  };
}

// Parses a DFP or ITR zip's needed entries line by line, as they inflate
// (docs/adr/0083): only the lines in scope are kept, folded into one draft
// per (company, period, version, basis), so no entry is ever held whole.
// The statement entries carry only each period's newest version; the index
// lists every version, and gives the one present its delivery date.
export function createStatementsParser(form: StatementForm, year: number): StatementsParser {
  const entries = statementEntries(form, year);
  const headers = new Map<string, Columns>();
  const indexRows = new Map<string, StatementIndexRow>();
  const capitalRows = new Map<string, CapitalRow>();
  const drafts = new Map<string, Map<StatementBasis, StatementDraft>>();
  let skipped = 0;

  function readIndex(columns: Columns, fields: string[]): void {
    const parsed = statementIndexRowSchema.safeParse({
      cnpj: digitsOf(fields[columns.index("CNPJ_CIA")] ?? ""),
      referenceDate: fields[columns.index("DT_REFER")]?.trim(),
      version: Number(fields[columns.index("VERSAO")]),
      companyName: fields[columns.index("DENOM_CIA")]?.trim(),
      deliveredOn: fields[columns.index("DT_RECEB")]?.trim(),
      documentUrl: radLink(fields[columns.index("LINK_DOC")]),
    });
    if (!parsed.success) {
      skipped += 1;
      return;
    }
    const { cnpj, referenceDate, version } = parsed.data;
    indexRows.set(statementKey(cnpj, referenceDate, version), parsed.data);
  }

  function readCapital(columns: Columns, fields: string[]): void {
    const parsed = capitalRowSchema.safeParse({
      cnpj: digitsOf(fields[columns.index("CNPJ_CIA")] ?? ""),
      referenceDate: fields[columns.index("DT_REFER")]?.trim(),
      version: Number(fields[columns.index("VERSAO")]),
      onCapital: fields[columns.index("QT_ACAO_ORDIN_CAP_INTEGR")]?.trim(),
      pnCapital: fields[columns.index("QT_ACAO_PREF_CAP_INTEGR")]?.trim(),
      onTreasury: fields[columns.index("QT_ACAO_ORDIN_TESOURO")]?.trim(),
      pnTreasury: fields[columns.index("QT_ACAO_PREF_TESOURO")]?.trim(),
    });
    if (!parsed.success) {
      skipped += 1;
      return;
    }
    const { cnpj, referenceDate, version } = parsed.data;
    capitalRows.set(statementKey(cnpj, referenceDate, version), parsed.data);
  }

  function readStatement(
    columns: Columns,
    fields: string[],
    statement: StatementKind,
    basis: StatementBasis,
  ): void {
    if (!isInScope(columns, fields)) {
      return;
    }
    const account = fields[columns.index("CD_CONTA")]?.trim() ?? "";
    const parsed = statementRowSchema.safeParse({
      cnpj: digitsOf(fields[columns.index("CNPJ_CIA")] ?? ""),
      referenceDate: fields[columns.index("DT_REFER")]?.trim(),
      version: Number(fields[columns.index("VERSAO")]),
      companyName: fields[columns.index("DENOM_CIA")]?.trim(),
      currency: fields[columns.index("MOEDA")]?.trim(),
      scale: fields[columns.index("ESCALA_MOEDA")]?.trim(),
      order: fields[columns.index("ORDEM_EXERC")]?.trim(),
      periodStart: statement === "DRE" ? fields[columns.index("DT_INI_EXERC")]?.trim() : null,
      periodEnd: fields[columns.index("DT_FIM_EXERC")]?.trim(),
      account,
      description: fields[columns.index("DS_CONTA")]?.trim(),
      amount: fields[columns.index("VL_CONTA")]?.trim(),
    });
    if (!parsed.success) {
      skipped += 1;
      return;
    }
    const row = parsed.data;
    if (row.order !== "ÚLTIMO") {
      return;
    }
    const key = statementKey(row.cnpj, row.referenceDate, row.version);
    const byBasis = drafts.get(key) ?? new Map<StatementBasis, StatementDraft>();
    drafts.set(key, byBasis);
    const draft = byBasis.get(basis) ?? {
      balance: new Map<string, AccountLine>(),
      results: new Map<string, Map<string, AccountLine>>(),
    };
    byBasis.set(basis, draft);
    // Earnings per share are reais per share whatever the statement's scale.
    const amount = new Decimal(row.amount).times(
      row.scale === "MIL" && !account.startsWith("3.99") ? 1000 : 1,
    );
    const line = { label: labelOf(account, row.description), amount };
    if (row.periodStart === null) {
      draft.balance.set(account, line);
      return;
    }
    const period = draft.results.get(row.periodStart) ?? new Map<string, AccountLine>();
    draft.results.set(row.periodStart, period);
    period.set(account, line);
  }

  return {
    line(entryName, rawLine) {
      const entry = entries.get(entryName);
      const line = rawLine.endsWith("\r") ? rawLine.slice(0, -1) : rawLine;
      if (!entry || line.trim().length === 0) {
        return;
      }
      const columns = headers.get(entryName);
      if (!columns) {
        headers.set(entryName, readHeader(line, entryName, entry));
        return;
      }
      const fields = line.split(";");
      if (fields.length !== columns.count) {
        if (entry.kind !== "statement" || isInScope(columns, fields)) {
          skipped += 1;
        }
        return;
      }
      switch (entry.kind) {
        case "index":
          readIndex(columns, fields);
          return;
        case "capital":
          readCapital(columns, fields);
          return;
        case "statement":
          readStatement(columns, fields, entry.statement, entry.basis);
          return;
      }
    },
    finish() {
      const statements: CompanyStatement[] = [];
      for (const [key, byBasis] of drafts) {
        const filed = byBasis.get("consolidated");
        const consolidated = filed && carriesFigures(filed) ? filed : undefined;
        const basis: StatementBasis = consolidated ? "consolidated" : "individual";
        const draft = consolidated ?? byBasis.get("individual");
        const index = indexRows.get(key);
        if (!draft || !index) {
          skipped += 1;
          continue;
        }
        const parsed = companyStatementSchema.safeParse(
          assemble(form, draft, basis, index, capitalRows.get(key)),
        );
        if (!parsed.success) {
          skipped += 1;
          continue;
        }
        statements.push(parsed.data);
      }
      failOnTooManySkipped(skipped, form.toUpperCase());
      return { statements, skipped };
    },
  };
}

export function parseCompanyStatements(
  form: StatementForm,
  year: number,
  entries: ReadonlyMap<string, string>,
): ParsedCompanyStatements {
  const parser = createStatementsParser(form, year);
  for (const [name, content] of entries) {
    for (const line of content.split("\n")) {
      parser.line(name, line);
    }
  }
  return parser.finish();
}
