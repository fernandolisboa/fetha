import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const chart = vi.hoisted(() => vi.fn<(props: Record<string, unknown>) => null>(() => null));
const readExchangeRates = vi.hoisted(() => vi.fn());
const readDollarValuation = vi.hoisted(() => vi.fn(() => Promise.resolve(null)));
const loadSessionsAhead = vi.hoisted(() =>
  vi.fn(() => Promise.resolve({ ahead: [] as string[], outdatedFrom: null })),
);
const { ChatPanelButton, exchangeRateSeries, latestExchangeRate } = vi.hoisted(() => ({
  ChatPanelButton: vi.fn(() => null),
  exchangeRateSeries: vi.fn(),
  latestExchangeRate: vi.fn(),
}));

type PanelProps = { title?: string; subtitle?: string; children: ReactNode };

vi.mock("@/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/modules/auth", () => ({ requirePageUser: () => Promise.resolve({}) }));
vi.mock("@/modules/chat", () => ({ ChatPanelButton }));
vi.mock("@/modules/market-data", async () => ({
  ...(await vi.importActual("@/modules/market-data/client")),
  ...(await vi.importActual("@/modules/market-data/adapters/bacen-sgs/schema")),
  t: (await vi.importActual<{ t: unknown }>("@/modules/market-data/strings")).t,
  ...(await vi.importActual("@/modules/market-data/components/exchange-rate-reading-panel")),
  ...(await vi.importActual("@/modules/market-data/components/expected-range-panel")),
  ...(await vi.importActual("@/modules/market-data/components/dollar-valuation-panel")),
  readDollarValuation,
  ...(await vi.importActual("@/modules/market-data/expected-range-sentences")),
  ...(await vi.importActual("@/modules/market-data/expected-range")),
  loadSessionsAhead,
  ...(await vi.importActual("@/modules/market-data/price-quote")),
  ...(await vi.importActual("@/modules/market-data/components/quote-line")),
  ExchangeRateChart: chart,
  readExchangeRates,
  exchangeRateSeries,
  latestExchangeRate,
}));
vi.mock("@/modules/shell", () => ({
  PageHeader: ({ actions, detail }: { actions: ReactNode; detail: ReactNode }) =>
    createElement("header", null, detail, actions),
  SectionNav: ({ sections }: { sections: { id: string }[] }) =>
    createElement("nav", null, sections.map((entry) => entry.id).join(" ")),
  Panel: ({ title, subtitle, children }: PanelProps) =>
    createElement("section", null, title, subtitle, children),
}));

import ExchangeRatePage from "./page";

async function render(pair: string) {
  return renderToStaticMarkup(await ExchangeRatePage({ params: Promise.resolve({ pair }) }));
}

const { readExchangeRates: read } = await vi.importActual<
  typeof import("@/modules/market-data/exchange-rate-reading")
>("@/modules/market-data/exchange-rate-reading");

// A sawtooth around a falling line: enough rates for every average, turns and levels.
function series(count: number, pair = "USDBRL") {
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(2026, 0, 1 + index)).toISOString().slice(0, 10);
    const wave = [0, 1, 2, 3, 4, 5, 6, 5, 4, 3, 2, 1][index % 12] ?? 0;
    return {
      pair,
      date: sessionDateSchema.parse(date),
      asOf: new Date(`${date}T16:30:00.000Z`),
      rate: decimalStringSchema.parse((6 - index / 1000 + wave / 100).toFixed(6)),
    };
  });
}

vi.mock("@/components/fold", () => ({
  Fold: ({ title, children }: { title: ReactNode; children: ReactNode }) =>
    createElement("section", null, createElement("h3", null, title), children),
}));

describe("the chat button of an exchange-rate page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    exchangeRateSeries.mockResolvedValue([]);
    readExchangeRates.mockImplementation(read);
  });

  it.each(["USDBRL", "EURBRL"])("opens the chat on %s", async (pair) => {
    latestExchangeRate.mockResolvedValue({
      pair,
      date: sessionDateSchema.parse("2026-12-21"),
      asOf: new Date("2026-12-21T16:30:00.000Z"),
      rate: decimalStringSchema.parse("5.675900"),
    });

    await render(pair.toLowerCase());

    expect(ChatPanelButton).toHaveBeenCalledWith(
      { subject: { kind: "exchange_rate", ticker: pair } },
      undefined,
    );
  });

  it("is not there while the pair has no rate", async () => {
    latestExchangeRate.mockResolvedValue(undefined);

    await render("USDBRL");

    expect(ChatPanelButton).not.toHaveBeenCalled();
  });
});

describe("the reading of an exchange-rate page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    readExchangeRates.mockImplementation(read);
  });

  function stored(count: number, pair = "USDBRL") {
    const rows = series(count, pair);
    exchangeRateSeries.mockResolvedValue(rows);
    latestExchangeRate.mockResolvedValue(rows.at(-1));
  }

  it.each([
    ["USDBRL", "A tendência de alta do dólar"],
    ["EURBRL", "Com o euro"],
  ])("shows %s's averages, levels and record beside its chart", async (pair, own) => {
    stored(300, pair);

    const html = await render(pair);

    for (const said of [
      "Médias e suportes",
      "Pela PTAX de 27/10/2026",
      "Tendência",
      "Média 200",
      "PTAX ",
      "Suportes e resistências",
      "A cotação mudou de direção ali",
      "O que isso já mostrou",
      "Como se calcula",
      own,
    ]) {
      expect(html).toContain(said);
    }
    const props = chart.mock.lastCall?.[0];
    expect(props?.points).toHaveLength(300);
    expect(props?.averages).toHaveLength(3);
    expect(props?.levels).not.toHaveLength(0);
    expect(Object.keys((props?.levels as object[] | undefined)?.[0] ?? {})).toEqual([
      "role",
      "rate",
    ]);
  });

  it("puts the rate and its change in the header and offers the sections present", async () => {
    stored(300);

    const usd = await render("USDBRL");
    stored(300, "EURBRL");
    const eur = await render("EURBRL");

    expect(usd).toContain("Última PTAX, 27/10/2026");
    expect(usd).toContain("R$\u00a05,7110");
    expect(usd).toContain("grafico medias dolar faixa-esperada");
    expect(eur).not.toContain("<nav");
  });

  it("shows the expected range under the chart and draws it on the chart", async () => {
    stored(300);
    loadSessionsAhead.mockResolvedValueOnce({
      ahead: Array.from(
        { length: 20 },
        (_, index) => `2026-11-${String(index + 1).padStart(2, "0")}`,
      ),
      outdatedFrom: null,
    });

    const html = await render("USDBRL");

    expect(html.indexOf("Faixa esperada")).toBeGreaterThan(html.indexOf("Médias e suportes"));
    for (const said of ["Em 5 cotações", "2 em cada 3 vezes", "eleições e decisões de juros"]) {
      expect(html).toContain(said);
    }
    expect(chart.mock.lastCall?.[0]?.expected).toMatchObject({ lines: { length: 4 } });
  });

  it("asks whether the dollar is expensive under its chart, before the expected range", async () => {
    stored(300);

    const html = await render("USDBRL");

    expect(readDollarValuation).toHaveBeenCalledOnce();
    expect(html).toContain("Não foi possível fazer essa conta agora.");
    expect(html.indexOf("O dólar está caro?")).toBeGreaterThan(-1);
    expect(html.indexOf("O dólar está caro?")).toBeLessThan(html.indexOf("Faixa esperada"));
  });

  it("reads and shows nothing of it for the euro", async () => {
    stored(300, "EURBRL");

    const html = await render("EURBRL");

    expect(readDollarValuation).not.toHaveBeenCalled();
    expect(html).not.toContain("O dólar está caro?");
  });

  it("says what is missing on a series too short for levels", async () => {
    stored(30);

    const html = await render("USDBRL");

    expect(html).toContain("A tendência precisa de 200 cotações");
    expect(html).toContain("precisa de 50 cotações");
    expect(html).toContain("são necessárias 120 cotações");
  });

  it("keeps the rate and the chart when the reading cannot be computed", async () => {
    stored(300);
    readExchangeRates.mockResolvedValue(null);

    const html = await render("USDBRL");

    expect(html).toContain("Última PTAX");
    expect(html).toContain("Não foi possível calcular a leitura desta PTAX.");
    expect(html).not.toContain("Suportes e resistências");
    expect(chart.mock.lastCall?.[0]).toMatchObject({ averages: [], levels: [] });
  });

  it("has no reading panel and no chart without a rate", async () => {
    exchangeRateSeries.mockResolvedValue([]);
    latestExchangeRate.mockResolvedValue(undefined);

    const html = await render("USDBRL");

    expect(html).toContain("Ainda não há cotação PTAX para este par.");
    expect(html).not.toContain("Médias e suportes");
    expect(chart).not.toHaveBeenCalled();
    expect(readExchangeRates).not.toHaveBeenCalled();
  });
});
