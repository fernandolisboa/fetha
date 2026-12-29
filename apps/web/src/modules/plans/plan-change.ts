import type { SessionDate } from "@fetha/contracts";

export type PlanChangeNotice = { kind: "new_close"; session: SessionDate } | { kind: "changed" };

interface PlanVersion {
  session: SessionDate;
  fingerprint: string;
}

// How Fetha's latest plan differs from the one on screen: `shown` is always Fetha's own plan,
// never the user's edit of it.
export function planChange(shown: PlanVersion, latest: PlanVersion): PlanChangeNotice | null {
  if (latest.session > shown.session) return { kind: "new_close", session: latest.session };
  if (latest.session === shown.session && latest.fingerprint === shown.fingerprint) return null;
  return { kind: "changed" };
}
