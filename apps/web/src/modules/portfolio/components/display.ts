import type { SessionDate } from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";

export function sessionLabel(date: SessionDate): string {
  return formatSessionDate(date);
}

export function signColor(value: number | null): string | undefined {
  if (value === null || value === 0) return undefined;
  return value > 0 ? "var(--up)" : "var(--down)";
}
