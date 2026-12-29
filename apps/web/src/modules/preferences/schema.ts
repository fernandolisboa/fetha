import { sql } from "drizzle-orm";
import { pgTable, text, boolean, timestamp, integer, check } from "drizzle-orm/pg-core";

import { user } from "../auth/schema";
import { DEFAULT_ARCHIVE_MINUTES, MAX_ARCHIVE_MINUTES } from "./suggestion-archive";

export const preferences = pgTable(
  "preferences",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: "cascade" }),
    theme: text("theme").notNull().default("instrumento"),
    layout: text("layout").notNull().default("workspace"),
    suggestionDensity: text("suggestion_density").notNull().default("full"),
    railCollapsed: boolean("rail_collapsed").notNull().default(false),
    tourDismissedAt: timestamp("tour_dismissed_at", { withTimezone: true }),
    assetTourDismissedAt: timestamp("asset_tour_dismissed_at", { withTimezone: true }),
    firstStepsDismissedAt: timestamp("first_steps_dismissed_at", { withTimezone: true }),
    assetOpenedAt: timestamp("asset_opened_at", { withTimezone: true }),
    suggestionArchiveEnabled: boolean("suggestion_archive_enabled").notNull().default(false),
    suggestionArchiveAfterMinutes: integer("suggestion_archive_after_minutes")
      .notNull()
      .default(DEFAULT_ARCHIVE_MINUTES),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check(
      "preferences_suggestion_archive_after_minutes_range",
      sql`${table.suggestionArchiveAfterMinutes} between 1 and ${sql.raw(String(MAX_ARCHIVE_MINUTES))}`,
    ),
  ],
);
