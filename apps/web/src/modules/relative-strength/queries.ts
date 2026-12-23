import { relativeStrengthReadingSchema, type RelativeStrengthReading } from "@fetha/contracts";

import type { Database } from "@/db/client";
import { safeDbErrorMessage } from "@/db/pg-error";

import { storedRanking } from "./repository";

export async function loadRelativeStrength(db: Database): Promise<RelativeStrengthReading | null> {
  try {
    const row = await storedRanking(db);
    if (!row) return null;
    const parsed = relativeStrengthReadingSchema.safeParse(row.reading);
    if (parsed.success) return parsed.data;
    console.error("stored relative strength reading is unreadable", parsed.error.issues.length);
  } catch (error) {
    console.error("relative strength read failed", safeDbErrorMessage(error));
  }
  return null;
}
