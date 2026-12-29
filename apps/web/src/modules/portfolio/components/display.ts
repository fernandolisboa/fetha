export function signColor(value: number | null): string | undefined {
  if (value === null || value === 0) return undefined;
  return value > 0 ? "var(--up)" : "var(--down)";
}
