// At most `count` Januaries, the newest always among them, the same number of years apart. A spacing
// that lands on the first one too is preferred; otherwise the first is added when it is at least
// `minimumYears` from its neighbour.
export function yearTicks(
  months: readonly string[],
  count: number,
  minimumYears: number,
): string[] {
  const januaries = months.filter((month) => month.slice(5, 7) === "01");
  const span = januaries.length - 1;
  const least = Math.max(1, Math.ceil(januaries.length / Math.max(1, count)));
  let stride = least;
  while (stride <= span / 2 && span % stride !== 0) stride += 1;
  if (span % stride !== 0) stride = least;
  const kept = januaries.filter((_, index) => (span - index) % stride === 0);
  const [first] = januaries;
  return first !== undefined && span % stride >= minimumYears ? [first, ...kept] : kept;
}
