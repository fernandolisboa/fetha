import { date, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// The nightly relative-strength ranking (docs/adr/0103): the newest session's only, the engine's
// reading whole. Shared reference data, read-only to users.
export const relativeStrengthRankings = pgTable("relative_strength_rankings", {
  session: date("session", { mode: "string" }).primaryKey(),
  reading: jsonb("reading").notNull(),
  engineVersion: text("engine_version").notNull(),
  computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
});
