import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { CvmFileFormatError } from "./parser";
import { parseCompanyStatements } from "./statements-parser";
import type { CompanyStatement } from "./schema";

// Recorded from dados.cvm.gov.br on 2026-12-02 (itr_cia_aberta_2025.zip,
// dfp_cia_aberta_2025.zip and itr_cia_aberta_2026.zip, regenerated
// 2026-11-29): real rows of Petrobras (standard chart, consolidated, MIL),
// Banco do Brasil (financial chart), Longdis (individual only, UNIDADE) and
// Vale's first quarter (a second version, share counts filed in thousands)
// and TIM's annual statement (a consolidated statement of zeros beside the
// real individual one),
// kept latin1 with CRLF line ends as CVM ships them, trimmed to the lines
// this ingestion reads plus a few it must ignore.
function readEntries(directory: string): Map<string, string> {
  const folder = path.join(import.meta.dirname, "fixtures", "statements", directory);
  return new Map(
    readdirSync(folder).map((name) => [
      name,
      readFileSync(path.join(folder, name), { encoding: "latin1" }),
    ]),
  );
}

const PETROBRAS = "33000167000101";
const BANCO_DO_BRASIL = "00000000000191";
const LONGDIS = "02338534000158";
const VALE = "33592510000154";
const TIM = "02421421000111";

function find(
  statements: readonly CompanyStatement[],
  cnpj: string,
  periodEnd: string,
): CompanyStatement {
  const statement = statements.find(
    (candidate) => candidate.cnpj === cnpj && candidate.periodEnd === periodEnd,
  );
  if (!statement) {
    throw new Error(`no statement for ${cnpj} at ${periodEnd}`);
  }
  return statement;
}

describe("parseCompanyStatements", () => {
  const itr = parseCompanyStatements("itr", 2025, readEntries("itr-2025"));
  const dfp = parseCompanyStatements("dfp", 2025, readEntries("dfp-2025"));

  it("reads one statement per company, period and delivered version, with no row skipped", () => {
    expect(itr.skipped).toBe(0);
    expect(dfp.skipped).toBe(0);
    expect(itr.statements).toHaveLength(10);
    expect(dfp.statements).toHaveLength(4);
  });

  it("curates a standard consolidated quarter, normalizing MIL to reais exactly", () => {
    expect(find(itr.statements, PETROBRAS, "2025-09-30")).toEqual({
      cnpj: PETROBRAS,
      form: "itr",
      periodEnd: "2025-09-30",
      version: 1,
      deliveredOn: "2025-11-06",
      companyName: "PETROLEO BRASILEIRO S.A. PETROBRAS",
      basis: "consolidated",
      chart: "standard",
      fiscalYearStart: "2025-01-01",
      quarterStart: "2025-07-01",
      revenueQuarter: "127906000000",
      ebitQuarter: "43635000000",
      netIncomeQuarter: "32847000000",
      revenueYearToDate: "370178000000",
      ebitYearToDate: "117143000000",
      netIncomeYearToDate: "94952000000",
      totalAssets: "1212038000000",
      currentAssets: "149361000000",
      cash: "47675000000",
      shortTermInvestments: "14326000000",
      propertyPlantEquipment: "912442000000",
      currentLiabilities: "182367000000",
      shortTermDebt: "64216000000",
      longTermDebt: "311867000000",
      equity: "424961000000",
      equityMethodIncomeQuarter: "184000000",
      equityMethodIncomeYearToDate: "933000000",
      nonControllingInterest: "2027000000",
      longTermReceivables: "4415000000",
      longTermInventories: "0",
      longTermBiologicalAssets: "0",
      investmentProperty: "0",
      intangibles: "13391000000",
      goodwill: "0",
      sharesOn: "7442231382",
      sharesPn: "5446501379",
      shareCountScale: "unit",
      filedOnCapital: "7442231382",
      filedPnCapital: "5446501379",
      filedOnTreasury: "0",
      filedPnTreasury: "0",
      documentUrl:
        "https://www.rad.cvm.gov.br/ENETCONSULTA/frmDownloadDocumento.aspx?CodigoInstituicao=1&NumeroSequencialDocumento=152792",
    });
  });

  it("keeps the delivered version the statement entries carry, dated by its own delivery", () => {
    const restated = find(itr.statements, PETROBRAS, "2025-06-30");
    expect(restated.version).toBe(2);
    expect(restated.deliveredOn).toBe("2025-08-07");
    expect(find(itr.statements, VALE, "2025-03-31")).toMatchObject({
      version: 2,
      deliveredOn: "2025-04-25",
    });
  });

  it("reads a first quarter's single income period as both the quarter and the year to date", () => {
    const first = find(itr.statements, PETROBRAS, "2025-03-31");
    expect(first.quarterStart).toBe("2025-01-01");
    expect(first.fiscalYearStart).toBe("2025-01-01");
    expect(first.ebitQuarter).toBe(first.ebitYearToDate);
  });

  it("reads an annual statement's income as its year to date, with no quarter", () => {
    expect(find(dfp.statements, PETROBRAS, "2025-12-31")).toMatchObject({
      form: "dfp",
      fiscalYearStart: "2025-01-01",
      quarterStart: null,
      revenueQuarter: null,
      ebitQuarter: null,
      netIncomeQuarter: null,
      shareCountScale: "unit",
    });
  });

  it("falls back to the individual statement only when no consolidated one exists, in UNIDADE", () => {
    expect(find(itr.statements, LONGDIS, "2025-09-30")).toMatchObject({
      basis: "individual",
      chart: "standard",
      ebitQuarter: "-26292",
      ebitYearToDate: "-179813",
      netIncomeYearToDate: "-179450",
      cash: "1",
      shortTermInvestments: "98306",
      equity: "96265",
      sharesOn: "11238268",
      sharesPn: "0",
      shareCountScale: "unit",
    });
    expect(find(itr.statements, PETROBRAS, "2025-09-30").basis).toBe("consolidated");
  });

  it("takes the individual statement when the consolidated one is a placeholder of zeros", () => {
    expect(find(dfp.statements, TIM, "2025-12-31")).toMatchObject({
      basis: "individual",
      chart: "standard",
      revenueYearToDate: "26624721000",
      ebitYearToDate: "6344032000",
      netIncomeYearToDate: "4311984000",
      totalAssets: "56939179000",
      currentAssets: "13464205000",
      cash: "3610324000",
      shortTermInvestments: "2274316000",
      propertyPlantEquipment: "23171451000",
      currentLiabilities: "15201168000",
      shortTermDebt: "925626000",
      longTermDebt: "1853097000",
      equity: "23977391000",
    });
  });

  it("marks a bank's chart financial, with no standardized EBIT or working-capital lines", () => {
    expect(find(itr.statements, BANCO_DO_BRASIL, "2025-09-30")).toMatchObject({
      chart: "financial",
      revenueQuarter: null,
      ebitQuarter: null,
      ebitYearToDate: null,
      currentAssets: null,
      cash: null,
      shortTermInvestments: null,
      propertyPlantEquipment: null,
      currentLiabilities: null,
      shortTermDebt: null,
      longTermDebt: null,
      totalAssets: "2540770431000",
      equity: "187149880000",
      netIncomeQuarter: "3006743000",
      netIncomeYearToDate: "10766859000",
      sharesOn: "5708463641",
      sharesPn: "0",
      shareCountScale: "unit",
      filedOnCapital: "5730834040",
      filedPnCapital: "0",
      filedOnTreasury: "22370399",
      filedPnTreasury: "0",
    });
  });

  it("leaves the capital-employed lines empty on a bank's chart, which reuses their codes", () => {
    expect(find(itr.statements, BANCO_DO_BRASIL, "2025-09-30")).toMatchObject({
      equityMethodIncomeQuarter: null,
      equityMethodIncomeYearToDate: null,
      nonControllingInterest: null,
      longTermReceivables: null,
      longTermInventories: null,
      longTermBiologicalAssets: null,
      investmentProperty: null,
      intangibles: null,
      goodwill: null,
    });
  });

  it("scales share counts a company filed in thousands, checked against its earnings per share", () => {
    expect(find(itr.statements, VALE, "2025-03-31")).toMatchObject({
      sharesOn: "4268780000",
      sharesPn: "0",
      shareCountScale: "thousand",
      filedOnCapital: "4539008",
      filedOnTreasury: "270228",
    });
  });
});

const INDEX_HEADER = "CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;CD_CVM;CATEG_DOC;ID_DOC;DT_RECEB;LINK_DOC";
const BALANCE_HEADER =
  "CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;CD_CVM;GRUPO_DFP;MOEDA;ESCALA_MOEDA;ORDEM_EXERC;DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA;ST_CONTA_FIXA";
const RESULT_HEADER =
  "CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;CD_CVM;GRUPO_DFP;MOEDA;ESCALA_MOEDA;ORDEM_EXERC;DT_INI_EXERC;DT_FIM_EXERC;CD_CONTA;DS_CONTA;VL_CONTA;ST_CONTA_FIXA";

function syntheticEntries(results: readonly string[]): Map<string, string> {
  return new Map([
    [
      "itr_cia_aberta_2025.csv",
      `${INDEX_HEADER}\r\n12.345.678/0001-95;2025-03-31;1;EXEMPLO S.A.;000001;ITR;1;2025-05-10;\r\n`,
    ],
    [
      "itr_cia_aberta_BPA_con_2025.csv",
      `${BALANCE_HEADER}\r\n12.345.678/0001-95;2025-03-31;1;EXEMPLO S.A.;000001;DF Consolidado - Balanço Patrimonial Ativo;REAL;UNIDADE;ÚLTIMO;2025-03-31;1;Ativo Total;1000.5000000000;S\r\n`,
    ],
    ["itr_cia_aberta_DRE_con_2025.csv", [RESULT_HEADER, ...results].join("\r\n")],
  ]);
}

function resultRow(account: string, amount: string): string {
  return `12.345.678/0001-95;2025-03-31;1;EXEMPLO S.A.;000001;DF Consolidado - Demonstração do Resultado;REAL;UNIDADE;ÚLTIMO;2025-01-01;2025-03-31;${account};Conta;${amount};S`;
}

describe("parseCompanyStatements on malformed input", () => {
  it("keeps an UNIDADE amount's cents exactly and leaves the RAD link out when the index has none", () => {
    const parsed = parseCompanyStatements(
      "itr",
      2025,
      syntheticEntries([resultRow("3.05", "123456789012345.6700000000")]),
    );
    expect(parsed.statements[0]).toMatchObject({
      totalAssets: "1000.5",
      ebitYearToDate: "123456789012345.67",
      documentUrl: null,
      shareCountScale: "unknown",
      sharesOn: null,
      filedOnCapital: null,
      filedPnCapital: null,
      filedOnTreasury: null,
      filedPnTreasury: null,
    });
  });

  it("reads a first quarter's equity-method result as both the quarter and the year to date", () => {
    const parsed = parseCompanyStatements(
      "itr",
      2025,
      syntheticEntries([resultRow("3.04.06", "-42.5"), resultRow("3.05", "100")]),
    );
    expect(parsed.statements[0]).toMatchObject({
      equityMethodIncomeQuarter: "-42.5",
      equityMethodIncomeYearToDate: "-42.5",
    });
  });

  it("keeps the capital table's counts as filed, whatever their unit", () => {
    const entries = syntheticEntries([resultRow("3.05", "10")]);
    entries.set(
      "itr_cia_aberta_composicao_capital_2025.csv",
      "CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;QT_ACAO_ORDIN_CAP_INTEGR;QT_ACAO_PREF_CAP_INTEGR;QT_ACAO_TOTAL_CAP_INTEGR;QT_ACAO_ORDIN_TESOURO;QT_ACAO_PREF_TESOURO;QT_ACAO_TOTAL_TESOURO\r\n12.345.678/0001-95;2025-03-31;1;EXEMPLO S.A.;600;400;1000;7;9;16\r\n",
    );
    expect(parseCompanyStatements("itr", 2025, entries).statements[0]).toMatchObject({
      shareCountScale: "unknown",
      sharesOn: null,
      filedOnCapital: "600",
      filedPnCapital: "400",
      filedOnTreasury: "7",
      filedPnTreasury: "9",
    });
  });

  it("reads non-controlling interests only from a consolidated statement", () => {
    const balance = (basis: "con" | "ind", account: string, amount: string) =>
      `12.345.678/0001-95;2025-03-31;1;EXEMPLO S.A.;000001;DF - Balanço Patrimonial;REAL;UNIDADE;ÚLTIMO;2025-03-31;${account};Conta;${amount};S`;
    const individual = new Map([
      [
        "itr_cia_aberta_2025.csv",
        `${INDEX_HEADER}\r\n12.345.678/0001-95;2025-03-31;1;EXEMPLO S.A.;000001;ITR;1;2025-05-10;\r\n`,
      ],
      [
        "itr_cia_aberta_BPP_ind_2025.csv",
        [BALANCE_HEADER, balance("ind", "2", "50"), balance("ind", "2.03.09", "5")].join("\r\n"),
      ],
    ]);
    const consolidated = new Map(individual);
    consolidated.delete("itr_cia_aberta_BPP_ind_2025.csv");
    consolidated.set(
      "itr_cia_aberta_BPP_con_2025.csv",
      [BALANCE_HEADER, balance("con", "2", "50"), balance("con", "2.03.09", "5")].join("\r\n"),
    );
    expect(parseCompanyStatements("itr", 2025, individual).statements[0]).toMatchObject({
      basis: "individual",
      nonControllingInterest: null,
    });
    expect(parseCompanyStatements("itr", 2025, consolidated).statements[0]).toMatchObject({
      basis: "consolidated",
      nonControllingInterest: "5",
    });
  });

  it("reads the long-lived operating assets and keeps deeper accounts out of scope", () => {
    const balance = (account: string, amount: string) =>
      `12.345.678/0001-95;2025-03-31;1;EXEMPLO S.A.;000001;DF Consolidado - Balanço Patrimonial Ativo;REAL;MIL;ÚLTIMO;2025-03-31;${account};Conta;${amount};S`;
    const entries = syntheticEntries([resultRow("3.05", "10")]);
    entries.set(
      "itr_cia_aberta_BPA_con_2025.csv",
      [
        BALANCE_HEADER,
        balance("1", "1000"),
        balance("1.02.01.04", "1"),
        balance("1.02.01.05", "2"),
        balance("1.02.01.06", "3"),
        balance("1.02.02.02", "4"),
        balance("1.02.04", "5"),
        balance("1.02.04.02", "6"),
        balance("1.02.04.01", "garbage"),
        balance("1.02.02.01", "garbage"),
        balance("1.02.01.07", "garbage"),
      ].join("\r\n"),
    );
    const parsed = parseCompanyStatements("itr", 2025, entries);
    expect(parsed.skipped).toBe(0);
    expect(parsed.statements[0]).toMatchObject({
      longTermReceivables: "1000",
      longTermInventories: "2000",
      longTermBiologicalAssets: "3000",
      investmentProperty: "4000",
      intangibles: "5000",
      goodwill: "6000",
    });
  });

  it("counts an in-scope row its schema rejects as skipped, and ignores out-of-scope ones", () => {
    const parsed = parseCompanyStatements(
      "itr",
      2025,
      syntheticEntries([resultRow("3.05", "not-a-number"), resultRow("3.04.02", "garbage")]),
    );
    expect(parsed.skipped).toBe(1);
    expect(parsed.statements[0]?.ebitYearToDate).toBeNull();
  });

  it("checks the share-count unit against the ON share's EPS, not a larger per-lot class line", () => {
    const eps = (account: string, description: string, amount: string) =>
      resultRow(account, amount).replace(`;${account};Conta;`, `;${account};${description};`);
    const entries = syntheticEntries([
      resultRow("3.11", "1000"),
      eps("3.99.01.01", "PN", "1000"),
      eps("3.99.01.02", "ON", "1"),
    ]);
    entries.set(
      "itr_cia_aberta_composicao_capital_2025.csv",
      "CNPJ_CIA;DT_REFER;VERSAO;DENOM_CIA;QT_ACAO_ORDIN_CAP_INTEGR;QT_ACAO_PREF_CAP_INTEGR;QT_ACAO_TOTAL_CAP_INTEGR;QT_ACAO_ORDIN_TESOURO;QT_ACAO_PREF_TESOURO;QT_ACAO_TOTAL_TESOURO\r\n12.345.678/0001-95;2025-03-31;1;EXEMPLO S.A.;600;400;1000;0;0;0\r\n",
    );
    expect(parseCompanyStatements("itr", 2025, entries).statements[0]).toMatchObject({
      shareCountScale: "unit",
      sharesOn: "600",
      sharesPn: "400",
    });
  });

  it("fails the whole file past the malformed-row threshold instead of landing part of it", () => {
    const broken = Array.from({ length: 21 }, () => resultRow("3.05", "x"));
    expect(() => parseCompanyStatements("itr", 2025, syntheticEntries(broken))).toThrow(
      CvmFileFormatError,
    );
  });

  it("counts a line whose field count differs from the header's as skipped", () => {
    const parsed = parseCompanyStatements(
      "itr",
      2025,
      syntheticEntries([`${resultRow("3.05", "10")};extra`]),
    );
    expect(parsed.skipped).toBe(1);
  });

  it("ignores out-of-scope lines with the wrong field count, however many", () => {
    const broken = Array.from({ length: 21 }, () => `${resultRow("3.04.02", "1")};extra`);
    const parsed = parseCompanyStatements("itr", 2025, syntheticEntries(broken));
    expect(parsed.skipped).toBe(0);
    expect(parsed.statements).toHaveLength(1);
  });

  it("skips a statement whose version the index does not list", () => {
    const entries = syntheticEntries([resultRow("3.05", "10")]);
    entries.set("itr_cia_aberta_2025.csv", `${INDEX_HEADER}\r\n`);
    const parsed = parseCompanyStatements("itr", 2025, entries);
    expect(parsed.statements).toEqual([]);
    expect(parsed.skipped).toBe(1);
  });

  it("fails on an entry missing a column it reads", () => {
    const entries = syntheticEntries([]);
    entries.set("itr_cia_aberta_2025.csv", "CNPJ_CIA;DT_REFER\r\n");
    expect(() => parseCompanyStatements("itr", 2025, entries)).toThrow(CvmFileFormatError);
  });
});
