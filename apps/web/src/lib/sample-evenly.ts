// Thinned by index, not by value, keeping the first and the last (docs/adr/0057): the sampled
// curve spans the same range as the whole one. `maxPoints` is at least 2.
export function sampleEvenly<T>(points: readonly T[], maxPoints: number): T[] {
  if (points.length <= maxPoints) {
    return [...points];
  }
  const step = (points.length - 1) / (maxPoints - 1);
  return Array.from({ length: maxPoints }, (_, index) => {
    const sourceIndex = Math.round(index * step);
    return points[Math.min(sourceIndex, points.length - 1)] as T;
  });
}
