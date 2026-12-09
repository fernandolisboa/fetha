// `ForexRefreshProvider`'s own fresh-id set (docs/adr/0090 section 14's "the latest click"): one
// user-started click can run the sync/ideas/summaries loop more than once (the minute quota's own
// retry, docs/adr/0090 section 4), and a later ideas pass in that same loop marks the first
// pass's own fresh ideas `isNew: false` once they are no longer new. "Latest click" means the
// latest user-started click, so this keeps the union of every `isNew` id across the ideas passes
// of one run (same `startedAt`) and starts over only once a new run begins.
export interface FreshIdsRun {
  startedAt: number;
  ids: readonly string[];
}

export function mergeFreshIds(
  previous: FreshIdsRun | null,
  startedAt: number,
  newIds: readonly string[],
): FreshIdsRun {
  if (previous === null || previous.startedAt !== startedAt) {
    return { startedAt, ids: [...newIds] };
  }
  const seen = new Set(previous.ids);
  const merged = [...previous.ids, ...newIds.filter((id) => !seen.has(id))];
  return { startedAt, ids: merged };
}
