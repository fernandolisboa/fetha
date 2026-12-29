export function currentSection(
  ids: readonly string[],
  onScreen: ReadonlySet<string>,
  previous: string,
): string {
  return ids.find((id) => onScreen.has(id)) ?? previous;
}
