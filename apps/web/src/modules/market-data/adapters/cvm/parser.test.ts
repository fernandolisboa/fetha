import { readFileSync } from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { CvmFileFormatError, parseFcaSectors, parseFcaTickers, parseIpeFilings } from "./parser";

// Recorded from dados.cvm.gov.br on 2026-10-13 (ipe_cia_aberta_2026.zip and
// fca_cia_aberta_2026.zip, both regenerated 2026-10-11) and, for the FCA's
// general table, on 2026-12-02 (regenerated 2026-11-29): real rows, kept
// latin1 with CRLF line ends as CVM ships them.
function readFixture(name: string): string {
  return readFileSync(path.join(import.meta.dirname, "fixtures", name), { encoding: "latin1" });
}

const ipeFixture = readFixture("ipe-sample.csv");
const fcaFixture = readFixture("fca-valor-mobiliario-sample.csv");
const fcaGeneralFixture = readFixture("fca-geral-sample.csv");

const IPE_HEADER =
  "CNPJ_Companhia;Nome_Companhia;Codigo_CVM;Data_Referencia;Categoria;Tipo;Especie;Assunto;Data_Entrega;Tipo_Apresentacao;Protocolo_Entrega;Versao;Link_Download";
const RAD_LINK =
  "https://www.rad.cvm.gov.br/ENET/frmDownloadDocumento.aspx?Tela=ext&descTipo=IPE&CodigoInstituicao=1&numProtocolo=1&numSequencia=1&numVersao=1";

function ipeRow(overrides: Partial<Record<string, string>> = {}): string {
  const values: Record<string, string> = {
    CNPJ_Companhia: "33.000.167/0001-01",
    Nome_Companhia: "PETROLEO BRASILEIRO S.A. PETROBRAS",
    Codigo_CVM: "9512",
    Data_Referencia: "2026-10-01",
    Categoria: "Fato Relevante",
    Tipo: "",
    Especie: "",
    Assunto: "Assunto",
    Data_Entrega: "2026-10-01",
    Tipo_Apresentacao: "AP - Apresentação",
    Protocolo_Entrega: "009512IPE011020260100000000-01",
    Versao: "1",
    Link_Download: RAD_LINK,
    ...overrides,
  };
  return IPE_HEADER.split(";")
    .map((column) => values[column] ?? "")
    .join(";");
}

describe("parseIpeFilings", () => {
  it("keeps the four categories, drops meeting ballots, placeholders and duplicates", () => {
    const { filings, skipped } = parseIpeFilings(ipeFixture);

    expect(skipped).toBe(0);
    expect(filings.map((filing) => filing.protocol)).toEqual([
      "009512IPE280120260137027168-94",
      "009512IPE100220260185205247-68",
      "009512IPE280720260274877668-50",
      "004170IPE120120260160641669-14",
      "004170IPE300420260196468480-42",
      "009512IPE160420260160029146-20",
      "009512IPE160420260148201974-79",
      "014451IPE200820260170018973-72",
      "080152IPE300420260193312515-18",
    ]);
  });

  it("maps a row to digits-only CNPJ, closed category and the RAD link", () => {
    const { filings } = parseIpeFilings(ipeFixture);

    expect(filings[0]).toEqual({
      protocol: "009512IPE280120260137027168-94",
      version: 1,
      cnpj: "33000167000101",
      companyName: "PETRÓLEO BRASILEIRO S.A. - PETROBRAS",
      category: "material_fact",
      kind: null,
      subject: "Petrobras aumenta Reservas Provadas em 2025",
      deliveredOn: "2026-01-28",
      documentUrl:
        "https://www.rad.cvm.gov.br/ENET/frmDownloadDocumento.aspx?Tela=ext&descTipo=IPE&CodigoInstituicao=1&numProtocolo=1470713&numSequencia=995419&numVersao=1",
    });
  });

  it("joins a meeting's type and species into its kind and splits `||` subjects", () => {
    const { filings } = parseIpeFilings(ipeFixture);
    const notice = filings.find((filing) => filing.protocol === "009512IPE160420260160029146-20");
    const minutes = filings.find((filing) => filing.protocol === "014451IPE200820260170018973-72");

    expect(notice?.category).toBe("shareholder_meeting");
    expect(notice?.kind).toBe("AGO · Edital de Convocação");
    expect(minutes?.subject).not.toContain("||");
    expect(minutes?.subject).toContain("; ");
  });

  it("keeps a comunicado's type as its kind", () => {
    const { filings } = parseIpeFilings(ipeFixture);
    const notice = filings.find((filing) => filing.protocol === "004170IPE120120260160641669-14");

    expect(notice?.category).toBe("market_notice");
    expect(notice?.kind).toBe("Apresentações a analistas/agentes do mercado");
  });

  it("decodes latin1 names", () => {
    const { filings } = parseIpeFilings(ipeFixture);

    expect(filings.some((filing) => filing.subject.includes("Produção"))).toBe(true);
  });

  it("rejects a link off CVM's RAD host instead of storing it", () => {
    const content = [
      IPE_HEADER,
      ipeRow({ Link_Download: "javascript:alert(1)" }),
      ipeRow({
        Protocolo_Entrega: "009512IPE011020260100000000-02",
        Link_Download: "https://evil.example/frmDownloadDocumento.aspx",
      }),
      ipeRow({
        Protocolo_Entrega: "009512IPE011020260100000000-03",
        Link_Download: RAD_LINK.replace("https:", "http:"),
      }),
    ].join("\n");

    expect(parseIpeFilings(content)).toEqual({ filings: [], skipped: 3 });
  });

  it("counts a wrong-field-count line as malformed only when its category is in scope", () => {
    const content = [
      IPE_HEADER,
      ipeRow(),
      ipeRow({ Assunto: "Assunto; com ponto e vírgula" }),
      ipeRow({ Categoria: "Dados Econômico-Financeiros", Assunto: "Outro; assunto" }),
    ].join("\n");

    expect(parseIpeFilings(content)).toEqual({
      filings: [expect.objectContaining({ subject: "Assunto" })],
      skipped: 1,
    });
  });

  it("fails the whole file once more than 20 in-scope rows are malformed", () => {
    const rows = Array.from({ length: 21 }, (_, index) =>
      ipeRow({ Protocolo_Entrega: `P-${String(index)}`, Data_Entrega: "not a date" }),
    );

    expect(() => parseIpeFilings([IPE_HEADER, ...rows].join("\n"))).toThrow(CvmFileFormatError);
  });

  it("fails on a file missing a column it reads", () => {
    expect(() => parseIpeFilings("CNPJ_Companhia;Categoria\n1;Fato Relevante")).toThrow(
      CvmFileFormatError,
    );
  });
});

describe("parseFcaTickers", () => {
  it("maps share codes to their company's CNPJ and drops non-codes", () => {
    const { tickers, skipped } = parseFcaTickers(fcaFixture);

    expect(skipped).toBe(0);
    expect(tickers).toEqual([
      { ticker: "PETR3", cnpj: "33000167000101", referenceDate: "2026-01-01" },
      { ticker: "PETR4", cnpj: "33000167000101", referenceDate: "2026-01-01" },
      { ticker: "VALE3", cnpj: "33592510000154", referenceDate: "2026-01-01" },
      { ticker: "TGMA3", cnpj: "02351144000118", referenceDate: "2026-01-01" },
      { ticker: "ENGI11", cnpj: "00864214000106", referenceDate: "2026-01-01" },
    ]);
  });

  it("drops debentures even when their code looks like a share code", () => {
    const header = fcaFixture.split(/\r?\n/)[0] ?? "";
    const columns = header.split(";");
    const row = columns
      .map((column) => {
        switch (column) {
          case "CNPJ_Companhia":
            return "33.000.167/0001-01";
          case "Data_Referencia":
            return "2026-01-01";
          case "Valor_Mobiliario":
            return "Debêntures";
          case "Codigo_Negociacao":
            return "PETR16";
          default:
            return "";
        }
      })
      .join(";");

    expect(parseFcaTickers([header, row].join("\n")).tickers).toEqual([]);
  });

  it("drops a code two companies claim in the same file, and counts it", () => {
    const header = "CNPJ_Companhia;Data_Referencia;Valor_Mobiliario;Codigo_Negociacao";
    const content = [
      header,
      "11.111.111/0001-11;2026-03-01;Ações Ordinárias;ABCD3",
      "22.222.222/0001-22;2026-05-01;Ações Ordinárias;ABCD3",
      "33.333.333/0001-33;2026-04-01;Ações Ordinárias;WXYZ3",
      "33.333.333/0001-33;2026-06-01;Ações Ordinárias;WXYZ3",
    ].join("\n");

    expect(parseFcaTickers(content)).toEqual({
      tickers: [{ ticker: "WXYZ3", cnpj: "33333333000133", referenceDate: "2026-06-01" }],
      skipped: 1,
    });
  });
});

describe("parseFcaSectors", () => {
  it("classes each company by the activity it files, holding prefix and all", () => {
    const { sectors, skipped } = parseFcaSectors(fcaGeneralFixture);

    expect(skipped).toBe(0);
    expect(sectors).toEqual([
      {
        cnpj: "00000000000191",
        activity: "Bancos",
        sector: "financial",
        referenceDate: "2026-01-01",
      },
      {
        cnpj: "00001180000126",
        activity: "Emp. Adm. Part. - Energia Elétrica",
        sector: "utility",
        referenceDate: "2026-01-01",
      },
      {
        cnpj: "00070698000111",
        activity: "Energia Elétrica",
        sector: "utility",
        referenceDate: "2026-01-01",
      },
      {
        cnpj: "00864214000106",
        activity: "Emp. Adm. Part. - Energia Elétrica",
        sector: "utility",
        referenceDate: "2026-01-01",
      },
      {
        cnpj: "15073274000188",
        activity: "Emp. Adm. Part. - Sem Setor Principal",
        sector: "other",
        referenceDate: "2026-01-01",
      },
      {
        cnpj: "33000167000101",
        activity: "Petróleo e Gás",
        sector: "other",
        referenceDate: "2026-01-01",
      },
      {
        cnpj: "33592510000154",
        activity: "Extração Mineral",
        sector: "other",
        referenceDate: "2026-01-01",
      },
    ]);
  });

  const header = "CNPJ_Companhia;Data_Referencia;Versao;Setor_Atividade";

  it("keeps each company's newest reference date, and its newest version on a tie", () => {
    const content = [
      header,
      "11.111.111/0001-11;2026-05-01;1;Bancos",
      "11.111.111/0001-11;2026-03-01;4;Energia Elétrica",
      "22.222.222/0001-22;2026-01-01;2;Energia Elétrica",
      "22.222.222/0001-22;2026-01-01;1;Bancos",
    ].join("\r\n");

    expect(parseFcaSectors(content).sectors.map((row) => [row.cnpj, row.sector])).toEqual([
      ["11111111000111", "financial"],
      ["22222222000122", "utility"],
    ]);
  });

  it("keeps a company with no activity as other, with no label", () => {
    const content = [header, "11.111.111/0001-11;2026-05-01;1;"].join("\n");

    expect(parseFcaSectors(content).sectors).toEqual([
      { cnpj: "11111111000111", activity: null, sector: "other", referenceDate: "2026-05-01" },
    ]);
  });

  it("counts a row its schema rejects or whose field count is off as skipped, and drops the placeholder CNPJ", () => {
    const content = [
      header,
      "11.111.111/0001-11;not-a-date;1;Bancos",
      "11.111.111/0001-11;2026-05-01;1;Bancos;extra",
      "00.000.000/0000-00;2026-05-01;1;Bancos",
      "22.222.222/0001-22;2026-05-01;1;Bancos",
    ].join("\n");

    expect(parseFcaSectors(content)).toEqual({
      sectors: [
        {
          cnpj: "22222222000122",
          activity: "Bancos",
          sector: "financial",
          referenceDate: "2026-05-01",
        },
      ],
      skipped: 2,
    });
  });

  it("fails the whole file past the malformed-row threshold", () => {
    const rows = Array.from({ length: 21 }, () => "11.111.111/0001-11;x;1;Bancos");

    expect(() => parseFcaSectors([header, ...rows].join("\n"))).toThrow(CvmFileFormatError);
  });

  it("fails on a file missing a column it reads", () => {
    expect(() => parseFcaSectors("CNPJ_Companhia;Data_Referencia;Versao\n")).toThrow(
      /Setor_Atividade/,
    );
  });
});
