import { describe, expect, it } from "vitest";

import { subjectColumns, subjectOfRow } from "./subject-row";
import type { ChatSubject } from "./types";

const subjects: ChatSubject[] = [
  { kind: "asset", ticker: "PETR4" },
  { kind: "option", ticker: "PETRA40" },
  { kind: "exchange_rate", ticker: "USDBRL" },
  { kind: "held_operation", ticker: "PETR4", id: "a" },
  { kind: "contemplated_operation", ticker: "PETR4", id: "b" },
  { kind: "suggestion", ticker: "PETR4", id: "c" },
  {
    kind: "draft_operation",
    ticker: "PETR4",
    draft: {
      legs: [{ role: "stock", side: "buy", ticker: "PETR4", quantity: 100 }] as never,
      recipeId: null,
    },
  },
];

const unreadableDraft = {
  kind: "draft_operation",
  ticker: "PETR4",
  draft: { legs: [], recipeId: null },
};

describe("subject rows", () => {
  it.each(subjects)("reads back a $kind it wrote", (subject) => {
    expect(subjectOfRow(subjectColumns(subject))).toEqual(subject);
  });

  it.each([
    ["a draft that is not one", "draft_operation", { legs: "x" }],
    ["a missing draft", "draft_operation", null],
    ["an unknown kind", "backtest", null],
  ])("reads %s as a draft with no legs, which no subject reader accepts", (_name, kind, draft) => {
    expect(
      subjectOfRow({
        subjectKind: kind,
        subjectTicker: "PETR4",
        subjectId: null,
        subjectDraft: draft,
      }),
    ).toEqual(unreadableDraft);
  });
});
