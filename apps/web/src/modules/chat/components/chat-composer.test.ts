import { createElement, createRef } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/planos/novo",
  useSearchParams: () => new URLSearchParams("sugestao=abc"),
}));

import { initialPanelState, panelView } from "../panel-state";
import { ChatComposer } from "./chat-composer";
import type { Chat } from "./use-chat";

describe("ChatComposer", () => {
  it("sends a user whose session ended to sign in and back to the page, query included", () => {
    const state = {
      ...initialPanelState({ kind: "asset", ticker: "PETR4" }),
      notice: "unauthenticated" as const,
    };
    const chat = { state, view: panelView(state), effort: "medium" } as unknown as Chat;
    const html = renderToStaticMarkup(
      createElement(ChatComposer, { chat, textareaRef: createRef<HTMLTextAreaElement>() }),
    );

    expect(html).toContain('href="/entrar?voltar=%2Fplanos%2Fnovo%3Fsugestao%3Dabc"');
  });
});
