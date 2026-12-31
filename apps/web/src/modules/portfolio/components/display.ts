import { formatSessionDate } from "@/lib/format/date-time";

export function operationLabel(operation: { underlying: string; openedAt: string }): string {
  return `${operation.underlying} · ${formatSessionDate(operation.openedAt)}`;
}

export function signColor(value: number | null): string | undefined {
  if (value === null || value === 0) return undefined;
  return value > 0 ? "var(--up)" : "var(--down)";
}
