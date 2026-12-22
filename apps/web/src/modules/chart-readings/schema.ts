import type { ChartOutcome, ChartReadings } from "@fetha/engine";
import {
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";

// Reference data (docs/adr/0096): no user_id, written only by the nightly step. A row with a null
// `reading` is a ticker the step has not reached yet (pending).
export const chartReadings = pgTable(
  "chart_readings",
  {
    ticker: text("ticker").notNull(),
    session: date("session", { mode: "string" }).notNull(),
    asOf: timestamp("as_of", { withTimezone: true }).notNull(),
    reading: jsonb("reading").$type<ChartReadings>(),
    computedAt: timestamp("computed_at", { withTimezone: true }),
    seededAt: timestamp("seeded_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.ticker, table.session] }),
    index("chart_readings_session_idx").on(table.session),
  ],
);

export const chartReadingOutcomes = pgTable("chart_reading_outcomes", {
  session: date("session", { mode: "string" }).primaryKey(),
  asOf: timestamp("as_of", { withTimezone: true }).notNull(),
  tickers: integer("tickers").notNull(),
  fromSession: date("from_session", { mode: "string" }),
  toSession: date("to_session", { mode: "string" }),
  outcomes: jsonb("outcomes").$type<ChartOutcome[]>().notNull(),
  engineVersion: text("engine_version").notNull(),
  computedAt: timestamp("computed_at", { withTimezone: true }).defaultNow().notNull(),
});
