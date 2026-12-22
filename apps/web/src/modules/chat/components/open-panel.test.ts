import { describe, expect, it, vi } from "vitest";

import { holdPageForPanel, takeOverPanel } from "./open-panel";

describe("takeOverPanel", () => {
  it("closes the panel that was open, and never the one taking over", () => {
    const first = vi.fn();
    const second = vi.fn();

    takeOverPanel(first);
    takeOverPanel(first);
    expect(first).not.toHaveBeenCalled();

    takeOverPanel(second);
    expect(first).toHaveBeenCalledOnce();
    expect(second).not.toHaveBeenCalled();
  });
});

describe("holdPageForPanel", () => {
  it("keeps the page narrowed until the last panel lets go", () => {
    const root = { dataset: {} } as HTMLElement;
    const releaseFirst = holdPageForPanel(root);
    const releaseSecond = holdPageForPanel(root);

    releaseFirst();
    expect(root.dataset.chatOpen).toBe("");

    releaseSecond();
    expect(root.dataset.chatOpen).toBeUndefined();
  });
});
