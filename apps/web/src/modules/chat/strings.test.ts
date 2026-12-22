import { describe, expect, it } from "vitest";

import { chatStrings } from "./strings";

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
