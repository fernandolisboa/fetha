import { createBrowserSetting } from "@/lib/browser-setting";

import { chartDrawingGroups } from "./drawing-groups";
import type { ChartDrawingGroup } from "./drawings";

const setting = createBrowserSetting("fetha.chart-readings.hidden");

export function hiddenGroupsSnapshot(): string {
  return setting.snapshot();
}

export function serverHiddenGroupsSnapshot(): string {
  return "";
}

export function parseHiddenGroups(raw: string): ChartDrawingGroup[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? chartDrawingGroups.filter((group) => parsed.includes(group))
      : [];
  } catch {
    return [];
  }
}

export function setGroupHidden(group: ChartDrawingGroup, hidden: boolean): void {
  const others = parseHiddenGroups(hiddenGroupsSnapshot()).filter((other) => other !== group);
  setting.set(JSON.stringify(hidden ? [...others, group] : others));
}

export function subscribeToHiddenGroups(listener: () => void): () => void {
  return setting.subscribe(listener);
}
