import { describe, expect, it } from "vitest";

import { failedPairLines, setupIncompleteLine, stoppedEarlyLines } from "./refresh-copy";

describe("stoppedEarlyLines", () => {
  it("says what the minute quota left for the next update and when", () => {
    expect(
      stoppedEarlyLines(
        [
          { pair: "GBPUSD", reason: "quota_minute" },
          { pair: "AUDUSD", reason: "quota_minute" },
        ],
        60,
      ),
    ).toEqual([
      "Parei no limite da Twelve Data (8 por minuto): GBP/USD e AUD/USD ficam para a próxima atualização, daqui a 1 min.",
    ]);
  });

  it("rounds the wait up to whole minutes and leaves it out when unknown", () => {
    expect(stoppedEarlyLines([{ pair: "EURUSD", reason: "quota_minute" }], 61)).toEqual([
      "Parei no limite da Twelve Data (8 por minuto): EUR/USD fica para a próxima atualização, daqui a 2 min.",
    ]);
    expect(stoppedEarlyLines([{ pair: "EURUSD", reason: "quota_minute" }], null)).toEqual([
      "Parei no limite da Twelve Data (8 por minuto): EUR/USD fica para a próxima atualização.",
    ]);
  });

  it("gives one line per reason, the day's quota and the provider's limit apart", () => {
    expect(
      stoppedEarlyLines(
        [
          { pair: "EURUSD", reason: "quota_day" },
          { pair: "USDJPY", reason: "provider_rate_limited" },
          { pair: "EURJPY", reason: "quota_day" },
        ],
        null,
      ),
    ).toEqual([
      "O limite diário da Twelve Data (800) acabou: EUR/USD e EUR/JPY ficam para amanhã.",
      "O provedor pediu para ir mais devagar: USD/JPY fica para a próxima atualização.",
    ]);
  });
});

describe("stoppedEarlyLines for a restarted history", () => {
  it("says the pair's history starts again", () => {
    expect(stoppedEarlyLines([{ pair: "EURUSD", reason: "history_restarted" }], null)).toEqual([
      "O provedor não tem mais as horas entre o histórico guardado e hoje: o histórico de EUR/USD recomeça a partir do que o provedor tem.",
    ]);
  });
});

describe("setupIncompleteLine", () => {
  it("names the capital and every pair without a spread", () => {
    expect(
      setupIncompleteLine({ capitalMissing: true, pairsWithoutSpread: ["EURUSD", "USDJPY"] }),
    ).toBe("o capital; o spread de EUR/USD, USD/JPY");
  });

  it("names only what is missing", () => {
    expect(setupIncompleteLine({ capitalMissing: false, pairsWithoutSpread: ["GBPUSD"] })).toBe(
      "o spread de GBP/USD",
    );
    expect(setupIncompleteLine({ capitalMissing: true, pairsWithoutSpread: [] })).toBe("o capital");
  });
});

describe("failedPairLines", () => {
  it("gives fixed copy per failure, never a provider's message", () => {
    expect(failedPairLines([{ pair: "USDBRL", reason: "not_found" }])).toEqual([
      "USD/BRL não foi atualizado: par não oferecido.",
    ]);
  });
});
