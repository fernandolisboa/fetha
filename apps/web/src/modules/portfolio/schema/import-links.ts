import { foreignKey, index, pgTable, text, timestamp, unique } from "drizzle-orm/pg-core";

import { user } from "../../auth/schema";

import { fills } from "./portfolio";

// A B3 row with no fill of its own (ADR-0021): `fillId` names the hand-typed fill that is the
// same trade, and is null when the user deleted the fill the row had.
export const fillImportLinks = pgTable(
  "fill_import_links",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    importKey: text("import_key").notNull(),
    fillId: text("fill_id"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    unique("fill_import_links_user_id_import_key_fill_id_unique")
      .on(table.userId, table.importKey, table.fillId)
      .nullsNotDistinct(),
    index("fill_import_links_fill_id_idx").on(table.fillId),
    foreignKey({
      name: "fill_import_links_fill_id_user_id_fk",
      columns: [table.fillId, table.userId],
      foreignColumns: [fills.id, fills.userId],
    }),
  ],
);
