import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { ChatPanelButton, exchangeRateSeries, latestExchangeRate } = vi.hoisted(() => ({
  ChatPanelButton: vi.fn(() => null),
  exchangeRateSeries: vi.fn(),
  latestExchangeRate: vi.fn(),
}));

vi.mock("@/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/modules/auth", () => ({ requireUser: () => Promise.resolve({}) }));
vi.mock("@/modules/chat", () => ({ ChatPanelButton }));
vi.mock("@/modules/market-data", async () => ({
  ...(await vi.importActual("@/modules/market-data/client")),
  ...(await vi.importActual("@/modules/market-data/adapters/bacen-sgs/schema")),
  t: (await vi.importActual<{ t: unknown }>("@/modules/market-data/strings")).t,
  RateLineChart: () => null,
  exchangeRateSeries,
  latestExchangeRate,
}));
vi.mock("@/modules/shell", () => ({
  PageHeader: ({ actions }: { actions: unknown }) => actions,
  Panel: () => null,
}));

import ExchangeRatePage from "./page";

async function render(pair: string) {
  renderToStaticMarkup(await ExchangeRatePage({ params: Promise.resolve({ pair }) }));
}

describe("the chat button of an exchange-rate page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    exchangeRateSeries.mockResolvedValue([]);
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
