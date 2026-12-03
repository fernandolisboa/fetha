import { cookies } from "next/headers";
import { instantSchema } from "@fetha/contracts";

import { readE2EForexReplay } from "@/modules/auth";

export const E2E_FOREX_NOW_COOKIE = "fetha-e2e-forex-now";

export function forexNowFrom(cookie: string | undefined, replay: boolean, wallClock: Date): Date {
  if (!replay) return wallClock;
  const parsed = instantSchema.safeParse(cookie);
  return parsed.success ? new Date(parsed.data) : wallClock;
}

// The clock every forex action and the refresh read: the wall clock, except under the e2e replay
// switch (never on production, `readE2EForexReplay`), where a cookie may set it.
export async function forexNow(): Promise<Date> {
  const replay = readE2EForexReplay();
  if (!replay) return new Date();
  const store = await cookies();
  return forexNowFrom(store.get(E2E_FOREX_NOW_COOKIE)?.value, replay, new Date());
}
