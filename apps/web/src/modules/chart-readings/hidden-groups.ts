import { browserSetting } from "@/lib/browser-setting";

import { chartDrawingGroups } from "./drawing-groups";
import type { ChartDrawingGroup } from "./drawings";

const setting = browserSetting("fetha.chart-readings.hidden");

export function hiddenGroupsSnapshot(): string {
  return setting.read();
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
  setting.write(JSON.stringify(hidden ? [...others, group] : others));
}

export const subscribeToHiddenGroups = setting.subscribe;
