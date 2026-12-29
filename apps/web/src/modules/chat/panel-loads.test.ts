import { describe, expect, it, vi } from "vitest";

import { createPanelLoads } from "./panel-loads";
import type { ChatPanelData } from "./types";

function data(used: number): ChatPanelData {
  return { conversations: [], quota: { used, cap: 300 }, status: "own_key_missing" };
}

function setup() {
  const reads: PromiseWithResolvers<ChatPanelData>[] = [];
  const apply = vi.fn();
  const loads = createPanelLoads(() => {
    const read = Promise.withResolvers<ChatPanelData>();
    reads.push(read);
    return read.promise;
  }, apply);
  return { reads, apply, loads };
}

describe("panel loads", () => {
  it("applies only the last one started, whichever answers first", async () => {
    const { reads, apply, loads } = setup();
    const first = loads.load();
    const second = loads.load();
    reads[1]?.resolve(data(2));
    reads[0]?.resolve(data(1));
    await Promise.all([first, second]);
    expect(apply.mock.calls).toEqual([[{ type: "panel_loaded", data: data(2) }]]);
  });

  it("ignores the failure of a superseded one and reports the last one's", async () => {
    const { reads, apply, loads } = setup();
    const first = loads.load();
    const second = loads.load();
    reads[0]?.reject(new Error("old"));
    await first;
    expect(apply).not.toHaveBeenCalled();
    reads[1]?.reject(new Error("new"));
    await second;
    expect(apply.mock.calls).toEqual([[{ type: "panel_failed" }]]);
  });

  it("reads again after a change only while a read is on its way", async () => {
    const { reads, apply, loads } = setup();
    const first = loads.load();
    const again = loads.restartPending();
    reads[0]?.resolve(data(1));
    reads[1]?.resolve(data(2));
    await Promise.all([first, again]);
    expect(apply.mock.calls).toEqual([[{ type: "panel_loaded", data: data(2) }]]);

    await loads.restartPending();
    expect(reads).toHaveLength(2);
  });
});
