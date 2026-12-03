import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { user } from "../../auth/schema";

export const cashEntryKindValues = ["dividend", "jcp", "income"] as const;
export type CashEntryKind = (typeof cashEntryKindValues)[number];

// Proventos credited to the real portfolio from the user's own B3
// "Movimentação" export (docs/adr/0091): user-scoped, no `portfolio_id` yet
// (paper portfolios, #405, are not merged — a later ticket adds it). No
// `operationId`: a credit is ledger arithmetic, never a leg of a structure.
export const cashEntries = pgTable(
  "cash_entries",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ticker: text("ticker").notNull(),
    kind: text("kind").$type<CashEntryKind>().notNull(),
    creditedOn: date("credited_on", { mode: "string" }).notNull(),
    quantity: integer("quantity"),
    amountPerShare: numeric("amount_per_share", { precision: 18, scale: 6 }),
    amountCentavos: bigint("amount_centavos", { mode: "number" }).notNull(),
    institution: text("institution").notNull(),
    source: text("source").notNull().default("b3_import"),
    importKey: text("import_key").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("cash_entries_user_id_credited_on_idx").on(table.userId, table.creditedOn),
    uniqueIndex("cash_entries_user_id_import_key_idx").on(table.userId, table.importKey),
    check("cash_entries_kind_check", sql`${table.kind} in ('dividend', 'jcp', 'income')`),
    check("cash_entries_source_check", sql`${table.source} in ('b3_import')`),
    check("cash_entries_amount_centavos_positive_check", sql`${table.amountCentavos} > 0`),
    check(
      "cash_entries_quantity_positive_check",
      sql`${table.quantity} is null or ${table.quantity} > 0`,
    ),
  ],
);
