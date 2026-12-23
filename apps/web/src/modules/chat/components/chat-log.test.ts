import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ChatLog } from "./chat-log";
import type { Chat } from "./use-chat";

function renderFailed(queries: string[]): string {
  const chat = {
    state: {
      exchanges: [
        {
          id: "e1",
          question: "Como está PETR4?",
          askedAt: new Date("2026-12-22T15:00:00Z"),
          state: { status: "failed", reason: "unverified", queries },
        },
      ],
      progress: {},
      lost: {},
    },
  } as unknown as Chat;
  return renderToStaticMarkup(
    createElement(ChatLog, { chat, composerRef: createRef<HTMLTextAreaElement>() }),
  );
}

describe("ChatLog", () => {
  it("prints what a failed question searched", () => {
    expect(renderFailed(["PETR4 dividendos", "Petrobras 2026"])).toContain(
      "Buscou na web: “PETR4 dividendos”, “Petrobras 2026”",
    );
  });

  it("says nothing about the web when a failed question did not search", () => {
    expect(renderFailed([])).not.toContain("Buscou na web");
  });
});
