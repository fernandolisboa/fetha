import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Database } from "@/db/client";

const market = vi.hoisted(() => ({
  latestCandle: vi.fn(),
  latestExchangeRate: vi.fn(),
  latestIngestedSession: vi.fn(),
  optionSeriesDetail: vi.fn(),
}));
vi.mock("@/modules/market-data", async () => ({
  ...(await vi.importActual("@/modules/market-data/exchange-rate-match")),
  ...market,
}));
vi.mock("@/modules/portfolio", () => ({ getMyHeldOperation: vi.fn(), getMyOperation: vi.fn() }));
vi.mock("@/modules/radar", () => ({ getSuggestion: vi.fn() }));
vi.mock("./tools/operation-subject", () => ({ isOperationNotFound: () => false }));
vi.mock("./tools/resolve-legs", () => ({ resolveLegs: vi.fn() }));

const { readChatSubject } = await import("./subject");

const NOW = new Date("2026-12-22T15:00:00Z");
const rate = (date: string, value: string) => ({
  date: sessionDateSchema.parse(date),
  rate: decimalStringSchema.parse(value),
});
const read = (ticker: string) =>
  readChatSubject(null as unknown as Database, { kind: "exchange_rate", ticker }, NOW);

beforeEach(() => {
  vi.resetAllMocks();
  market.latestIngestedSession.mockResolvedValue("2026-12-21");
});

describe("readChatSubject on an exchange rate", () => {
  it("reads a pair with its newest rate as state and the market's newest close", async () => {
    market.latestExchangeRate.mockResolvedValue(rate("2026-12-22", "5.432100"));

    await expect(read("USDBRL")).resolves.toEqual({
      subject: { kind: "exchange_rate", ticker: "USDBRL" },
      facts: { kind: "exchange_rate", ticker: "USDBRL", underlying: "USDBRL" },
      state: "2026-12-22|5.432100",
      newestClose: "2026-12-21",
    });
  });

  it.each([
    ["a newer rate", rate("2026-12-23", "5.432100")],
    ["a revised rate", rate("2026-12-22", "5.432200")],
  ])("changes its state with %s", async (_name, next) => {
    market.latestExchangeRate.mockResolvedValue(rate("2026-12-22", "5.432100"));
    const before = await read("USDBRL");
    market.latestExchangeRate.mockResolvedValue(next);

    expect((await read("USDBRL"))?.state).not.toBe(before?.state);
  });

  it("does not know a pair it serves no page for, nor ask for its rate", async () => {
    await expect(read("GBPBRL")).resolves.toBeNull();
    expect(market.latestExchangeRate).not.toHaveBeenCalled();
  });

  it("does not know a pair with no rate", async () => {
    market.latestExchangeRate.mockResolvedValue(undefined);

    await expect(read("EURBRL")).resolves.toBeNull();
  });
});
