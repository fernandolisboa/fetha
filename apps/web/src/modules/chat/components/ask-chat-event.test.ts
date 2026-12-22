import { afterEach, describe, expect, it, vi } from "vitest";

import { askChat, onAskChat } from "./ask-chat-event";

afterEach(() => vi.unstubAllGlobals());

describe("asking the chat from elsewhere on the page", () => {
  it("delivers the question until the listener leaves", () => {
    vi.stubGlobal("window", new EventTarget());
    const listener = vi.fn();
    const leave = onAskChat(listener);

    askChat("E agora?");
    leave();
    askChat("De novo?");

    expect(listener.mock.calls).toEqual([["E agora?"]]);
  });
});
