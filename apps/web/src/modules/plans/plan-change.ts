import type { SessionDate } from "@fetha/contracts";

import type { PlanActionError } from "./actions";

export type PlanChangeNotice = { kind: "new_close"; session: SessionDate } | { kind: "changed" };

interface PlanVersion {
  session: SessionDate;
  fingerprint: string;
}

type PlanReply =
  | ({ status: "ok" } & PlanVersion)
  | { status: "error"; error: PlanActionError; session?: SessionDate };

// What a reply from the server says about the plan on screen: `shown` is always Fetha's own plan,
// never the user's edit of it. A later session is news even when the server refused.
export function planChange(shown: PlanVersion, reply: PlanReply): PlanChangeNotice | null {
  if (reply.session !== undefined && reply.session > shown.session) {
    return { kind: "new_close", session: reply.session };
  }
  if (reply.status === "error") {
    return reply.error === "plan_changed" ? { kind: "changed" } : null;
  }
  if (reply.session === shown.session && reply.fingerprint === shown.fingerprint) return null;
  return { kind: "changed" };
}
