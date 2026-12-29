import { describe, expect, it } from "vitest";

import { createRunErrorMessage, createRunFieldsMessage } from "./create-run-errors";
import { t } from "./strings";

const filled = {
  universeSize: 1,
  from: "2025-01-02",
  to: "2025-02-03",
  capitalCentavos: 1_000_000,
};

describe("createRunFieldsMessage", () => {
  it("lets a filled form through", () => {
    expect(createRunFieldsMessage(filled)).toBeNull();
  });

  it.each([
    [{ universeSize: 0 }, t.create.noInstrument],
    [{ from: "" }, t.create.missingDates],
    [{ to: "" }, t.create.missingDates],
    [{ from: "2025-02-03", to: "2025-02-03" }, t.create.errors.period_order],
    [{ from: "2025-03-01" }, t.create.errors.period_order],
    [{ capitalCentavos: null }, t.create.invalidCapital],
    [{ capitalCentavos: 0 }, t.create.invalidCapital],
  ])("says what is wrong with %j", (change, message) => {
    expect(createRunFieldsMessage({ ...filled, ...change })).toBe(message);
  });
});

describe("createRunErrorMessage", () => {
  it("has a sentence of its own for every refusal", () => {
    const messages = [
      "invalid",
      "period_order",
      "no_data",
      "too_large",
      "not_in_watchlist",
      "not_found",
      "rate_limited",
      "no_risk_profile",
      "too_many_active",
      "archived",
      "index_in_universe",
    ].map((error) => createRunErrorMessage(error as "invalid"));
    expect(new Set(messages).size).toBe(messages.length);
  });
});
