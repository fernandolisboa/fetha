import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  foreignKey,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { user } from "../../auth/schema";

import { portfolios } from "./portfolios";

export const cashEntryKindValues = ["dividend", "jcp", "income", "fraction"] as const;
export type CashEntryKind = (typeof cashEntryKindValues)[number];

// Proventos and fraction-auction cash credited to the real portfolio from the user's own B3 "Movimentação" export
// (docs/adr/0091): user-scoped and portfolio-scoped by the same composite foreign key as
// `fills` (ADR-0085) — the import only ever writes to the user's real portfolio (a paper
// portfolio is credited by `creditPaperDistributions` instead, never by an import). No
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
    portfolioId: text("portfolio_id").notNull(),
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
    index("cash_entries_portfolio_id_credited_on_idx").on(table.portfolioId, table.creditedOn),
    uniqueIndex("cash_entries_user_id_import_key_idx").on(table.userId, table.importKey),
    foreignKey({
      name: "cash_entries_portfolio_id_user_id_fk",
      columns: [table.portfolioId, table.userId],
      foreignColumns: [portfolios.id, portfolios.userId],
    }).onDelete("cascade"),
    check(
      "cash_entries_kind_check",
      sql`${table.kind} in ('dividend', 'jcp', 'income', 'fraction')`,
    ),
    check("cash_entries_source_check", sql`${table.source} in ('b3_import')`),
    check("cash_entries_amount_centavos_positive_check", sql`${table.amountCentavos} > 0`),
    check(
      "cash_entries_quantity_positive_check",
      sql`${table.quantity} is null or ${table.quantity} > 0`,
    ),
  ],
);
