import type { RelativeStrengthReading } from "@fetha/contracts";
import type { RelativeStrength } from "@fetha/engine";
import { desc, sql } from "drizzle-orm";

import type { Database } from "@/db/client";

import { relativeStrengthRankings } from "./schema";

export interface RankingRow {
  session: string;
  reading: RelativeStrength | RelativeStrengthReading;
  engineVersion: string;
}

export async function storedRankingSize(
  db: Database,
): Promise<{ session: string; ranked: number } | null> {
  const [row] = await db
    .select({
      session: relativeStrengthRankings.session,
      ranked: sql<number>`jsonb_array_length(${relativeStrengthRankings.reading} -> 'ranked')`,
    })
    .from(relativeStrengthRankings)
    .orderBy(desc(relativeStrengthRankings.session))
    .limit(1);
  return row ?? null;
}

// The reading as stored: whatever an engine wrote on some night, parsed by the reader.
export async function storedRanking(db: Database): Promise<{ reading: unknown } | null> {
  const [row] = await db
    .select({ reading: relativeStrengthRankings.reading })
    .from(relativeStrengthRankings)
    .orderBy(desc(relativeStrengthRankings.session))
    .limit(1);
  return row ?? null;
}

// Only the newest ranking is kept and it only moves forward. The lock serializes a cron run and a
// manual one and makes the session check here authoritative whatever the caller checked before.
export async function replaceRanking(
  db: Database,
  row: RankingRow,
): Promise<"replaced" | "superseded"> {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('relative_strength_rankings'))`);
    const [stored] = await tx
      .select({ session: relativeStrengthRankings.session })
      .from(relativeStrengthRankings)
      .orderBy(desc(relativeStrengthRankings.session))
      .limit(1);
    if (stored && stored.session > row.session) return "superseded";
    await tx.delete(relativeStrengthRankings);
    await tx.insert(relativeStrengthRankings).values(row);
    return "replaced";
  });
}
