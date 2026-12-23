import { chartDrawingGroups } from "./drawing-groups";
import type { ChartDrawingGroup } from "./drawings";

const KEY = "fetha.chart-readings.hidden";
const listeners = new Set<() => void>();
// Holds the choice for this tab when the browser refuses to store it.
let unsaved: string | null = null;

export function hiddenGroupsSnapshot(): string {
  if (unsaved !== null) return unsaved;
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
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
  const next = JSON.stringify(hidden ? [...others, group] : others);
  try {
    window.localStorage.setItem(KEY, next);
    unsaved = null;
  } catch {
    unsaved = next;
  }
  for (const listener of listeners) listener();
}

export function subscribeToHiddenGroups(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}
