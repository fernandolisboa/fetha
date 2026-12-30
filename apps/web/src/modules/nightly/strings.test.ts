import { describe, expect, it } from "vitest";

import { t } from "./strings";

describe("a source left pending", () => {
  it("is worded for any reason it is pending, a value not yet out or a batch left over", () => {
    expect(t.panel.sourcePending).toBe("pendente; a próxima execução continua");
  });
});
