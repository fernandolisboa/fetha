import { sql } from "drizzle-orm";
import { bigint, check, index, pgTable, text, timestamp, uniqueIndex } from "drizzle-orm/pg-core";

import { user } from "../../auth/schema";
import { PORTFOLIO_NAME_MAX_LENGTH } from "../portfolio-name";

export const portfolioKinds = ["real", "paper"] as const;
export type PortfolioKind = (typeof portfolioKinds)[number];

// A named ledger (docs/adr/0085): `fills` and `operations` belong to exactly one. Each user has
// one `real` portfolio, whose starting cash stays the risk profile's declared capital (ADR-0021),
// and up to ten non-archived `paper` ones, each with its own starting cash.
export const portfolios = pgTable(
  "portfolios",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    kind: text("kind").$type<PortfolioKind>().notNull(),
    name: text("name").notNull(),
    startingCashCentavos: bigint("starting_cash_centavos", { mode: "number" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
  },
  (table) => [
    index("portfolios_user_id_created_at_idx").on(table.userId, table.createdAt),
    // Target of the ledger's composite foreign keys: a fill's or an operation's user_id is bound
    // to its portfolio's user_id by the database.
    uniqueIndex("portfolios_id_user_id_idx").on(table.id, table.userId),
    uniqueIndex("portfolios_user_id_real_idx")
      .on(table.userId)
      .where(sql`${table.kind} = 'real'`),
    check(
      "portfolios_kind_check",
      sql`${table.kind} in (${sql.raw(portfolioKinds.map((kind) => `'${kind}'`).join(", "))})`,
    ),
    check(
      "portfolios_starting_cash_check",
      sql`(${table.kind} = 'real' and ${table.startingCashCentavos} is null) or (${table.kind} = 'paper' and coalesce(${table.startingCashCentavos}, 0) > 0)`,
    ),
    check(
      "portfolios_real_not_archived_check",
      sql`${table.kind} = 'paper' or ${table.archivedAt} is null`,
    ),
    check(
      "portfolios_name_check",
      sql`char_length(${table.name}) between 1 and ${sql.raw(String(PORTFOLIO_NAME_MAX_LENGTH))}`,
    ),
  ],
);
