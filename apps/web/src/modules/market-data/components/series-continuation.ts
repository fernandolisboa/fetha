// Each point is its session and values as one string. The window of sessions slides, so points may
// drop from the start, but those still there must be unchanged and only newer ones added.
export function continuesSeries(previous: readonly string[], next: readonly string[]): boolean {
  const [first] = next;
  if (first === undefined) return false;
  const start = previous.indexOf(first);
  return start !== -1 && previous.slice(start).every((point, index) => next[index] === point);
}
