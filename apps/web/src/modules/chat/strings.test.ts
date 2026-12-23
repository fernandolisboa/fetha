import { describe, expect, it } from "vitest";

import { chatStrings, subjectLabel } from "./strings";

describe("the busy refusal", () => {
  it("is true for both limits: a conversation's one question and the account's three", () => {
    expect(chatStrings.ptBR.notices.busy).toBe(
      "O Fetha ainda está respondendo outra pergunta sua. Espere terminar.",
    );
    expect(chatStrings.en.notices.busy).toBe(
      "Fetha is still answering another question of yours. Wait for it to finish.",
    );
  });
});

describe("an exchange-rate subject", () => {
  it("is named as two currency codes", () => {
    expect(subjectLabel({ kind: "exchange_rate", ticker: "USDBRL" })).toBe("USD/BRL");
  });

  it("names the PTAX in the progress and read lines", () => {
    expect(chatStrings.ptBR.progress.read_exchange_rate("USDBRL")).toBe("Lendo a PTAX de USD/BRL");
    expect(chatStrings.ptBR.reads.read_exchange_rate("EURBRL")).toBe("a PTAX de EUR/BRL");
  });
});
