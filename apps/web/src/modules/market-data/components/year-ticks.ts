// At most `count` Januaries, the same number of years apart, the newest one always among them.
export function yearTicks(months: readonly string[], count: number): string[] {
  const januaries = months.filter((month) => month.slice(5, 7) === "01");
  const stride = Math.max(1, Math.ceil(januaries.length / Math.max(1, count)));
  return januaries.filter((_, index) => (januaries.length - 1 - index) % stride === 0);
}
