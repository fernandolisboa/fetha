import { createBrowserSetting } from "@/lib/browser-setting";

const setting = createBrowserSetting("fetha.chat.panel-width");

// What the investor chose, which may be wider than this window allows; null when nothing was.
export function panelWidthSnapshot(): number | null {
  const stored = Number(setting.snapshot());
  return Number.isFinite(stored) && stored > 0 ? stored : null;
}

export function setPanelWidth(width: number): void {
  setting.set(String(width));
}

export function resetPanelWidth(): void {
  setting.clear();
}

export function subscribeToPanelWidth(listener: () => void): () => void {
  return setting.subscribe(listener);
}
