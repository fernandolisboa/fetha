import type { ChatPanelData } from "./types";

// Reads run in parallel, so only the answer of the last one started counts: an older one could
// bring back a title or a conversation changed since.
export function createPanelLoads(
  read: () => Promise<ChatPanelData>,
  apply: (event: { type: "panel_loaded"; data: ChatPanelData } | { type: "panel_failed" }) => void,
) {
  let latest = 0;
  let loading = false;

  async function load(): Promise<void> {
    latest += 1;
    const mine = latest;
    loading = true;
    let event: Parameters<typeof apply>[0];
    try {
      event = { type: "panel_loaded", data: await read() };
    } catch {
      event = { type: "panel_failed" };
    }
    if (mine !== latest) return;
    loading = false;
    apply(event);
  }

  return {
    load,
    // After a rename or a delete: a read already on its way may predate it.
    restartPending: (): Promise<void> => (loading ? load() : Promise.resolve()),
  };
}
