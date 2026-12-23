import { describe, expect, it } from "vitest";

import { askChatBodySchema } from "./request-schema";

const leg = { role: "stock", side: "buy", ticker: "PETR4", quantity: 100 };
const body = (subject: unknown) => ({
  conversationId: null,
  subject,
  question: "q",
  modelId: "anthropic:sonnet",
});
const accepts = (subject: unknown) => askChatBodySchema.safeParse(body(subject)).success;
const draft = (legs: unknown[], recipeId: unknown = null) => ({
  kind: "draft_operation",
  ticker: "PETR4",
  draft: { legs, recipeId },
});

describe("askChatBodySchema effort", () => {
  const asset = { kind: "asset", ticker: "PETR4" };

  it("is medium when a tab of the previous build sends none", () => {
    expect(askChatBodySchema.parse(body(asset)).effort).toBe("medium");
  });

  it.each(["low", "medium", "high"])("takes %s", (effort) => {
    expect(askChatBodySchema.parse({ ...body(asset), effort }).effort).toBe(effort);
  });

  it.each(["xhigh", "max", ""])("refuses %j", (effort) => {
    expect(askChatBodySchema.safeParse({ ...body(asset), effort }).success).toBe(false);
  });
});

describe("askChatBodySchema subjects", () => {
  it.each([
    ["an asset", { kind: "asset", ticker: "PETR4" }],
    ["an option", { kind: "option", ticker: "PETRA40" }],
    ["an exchange rate", { kind: "exchange_rate", ticker: "USDBRL" }],
    ["a held operation", { kind: "held_operation", ticker: "PETR4", id: "a" }],
    ["a contemplated operation", { kind: "contemplated_operation", ticker: "PETR4", id: "a" }],
    ["a suggestion", { kind: "suggestion", ticker: "PETR4", id: "a" }],
    ["a draft", draft([leg])],
    ["a draft from a recipe", draft([leg], "recipe-1")],
  ])("accepts %s", (_name, subject) => {
    expect(accepts(subject)).toBe(true);
  });

  it.each([
    ["an exchange rate with an id", { kind: "exchange_rate", ticker: "USDBRL", id: "a" }],
    ["an asset with an id", { kind: "asset", ticker: "PETR4", id: "a" }],
    ["an operation with no id", { kind: "held_operation", ticker: "PETR4" }],
    ["an empty id", { kind: "suggestion", ticker: "PETR4", id: "" }],
    ["an id of 201 characters", { kind: "suggestion", ticker: "PETR4", id: "a".repeat(201) }],
    ["an id with a NUL", { kind: "suggestion", ticker: "PETR4", id: "a\u0000" }],
    ["a draft with no legs", draft([])],
    ["a draft of nine legs", draft(Array.from({ length: 9 }, () => leg))],
    ["a draft leg with a price", draft([{ ...leg, price: "1" }])],
    ["a recipe id with a NUL", draft([leg], "a\u0000")],
    ["an unknown kind", { kind: "backtest", ticker: "PETR4" }],
  ])("refuses %s", (_name, subject) => {
    expect(accepts(subject)).toBe(false);
  });
});
