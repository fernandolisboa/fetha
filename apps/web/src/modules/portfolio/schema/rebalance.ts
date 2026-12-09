import { sql } from "drizzle-orm";
import {
  bigint,
  check,
  date,
  foreignKey,
  index,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

import { lotRuleSchema, rebalanceCalendarSchema, rebalanceModeSchema } from "@fetha/contracts";

import { user } from "../../auth/schema";

import { portfolios } from "./portfolios";

export const rebalanceTriggers = ["calendar", "band"] as const;
export type RebalanceTrigger = (typeof rebalanceTriggers)[number];
export const rebalanceProposalStatuses = [
  "open",
  "applied",
  "executed",
  "ignored",
  "superseded",
] as const;
export type RebalanceProposalStatus = (typeof rebalanceProposalStatuses)[number];

function inList(values: readonly string[]) {
  return sql.raw(values.map((value) => `'${value}'`).join(", "));
}

export interface StoredTargetAsset {
  ticker: string;
  weight: string;
}

// One target allocation per portfolio (docs/adr/0093). Weights and band are kept as the exact
// six-place decimal strings the engine reads. `last_calendar_check_session` is the newest session
// the nightly step checked the calendar on ("When a proposal is due").
export const rebalanceTargets = pgTable(
  "rebalance_targets",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    portfolioId: text("portfolio_id").notNull(),
    assets: jsonb("assets").$type<StoredTargetAsset[]>().notNull(),
    cashWeight: numeric("cash_weight", { precision: 7, scale: 6, mode: "string" }).notNull(),
    calendar: text("calendar"),
    band: numeric("band", { precision: 7, scale: 6, mode: "string" }),
    minimumTradeCentavos: bigint("minimum_trade_centavos", { mode: "number" }).notNull(),
    mode: text("mode").notNull(),
    lots: text("lots").notNull(),
    lastCalendarCheckSession: date("last_calendar_check_session", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("rebalance_targets_portfolio_id_idx").on(table.portfolioId),
    index("rebalance_targets_user_id_idx").on(table.userId),
    foreignKey({
      name: "rebalance_targets_portfolio_id_user_id_fk",
      columns: [table.portfolioId, table.userId],
      foreignColumns: [portfolios.id, portfolios.userId],
    }).onDelete("cascade"),
    check(
      "rebalance_targets_calendar_check",
      sql`${table.calendar} is null or ${table.calendar} in (${inList(rebalanceCalendarSchema.options)})`,
    ),
    check(
      "rebalance_targets_mode_check",
      sql`${table.mode} in (${inList(rebalanceModeSchema.options)})`,
    ),
    check("rebalance_targets_lots_check", sql`${table.lots} in (${inList(lotRuleSchema.options)})`),
    check(
      "rebalance_targets_trigger_check",
      sql`${table.calendar} is not null or ${table.band} is not null`,
    ),
    check(
      "rebalance_targets_weights_check",
      sql`${table.cashWeight} between 0 and 1 and (${table.band} is null or ${table.band} > 0 and ${table.band} <= 1)`,
    ),
    check("rebalance_targets_minimum_trade_check", sql`${table.minimumTradeCentavos} >= 0`),
  ],
);

// One proposal per portfolio per due session (docs/adr/0093): the unique index is what makes a
// re-run of the nightly step idempotent. `proposal` is the engine's `RebalanceProposal` as
// computed, with its own `provenance.engineVersion`.
export const rebalanceProposals = pgTable(
  "rebalance_proposals",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    portfolioId: text("portfolio_id").notNull(),
    session: date("session", { mode: "string" }).notNull(),
    trigger: text("trigger").$type<RebalanceTrigger>().notNull(),
    proposal: jsonb("proposal").$type<unknown>().notNull(),
    engineVersion: text("engine_version").notNull(),
    status: text("status").$type<RebalanceProposalStatus>().notNull().default("open"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("rebalance_proposals_portfolio_id_session_idx").on(
      table.portfolioId,
      table.session,
    ),
    index("rebalance_proposals_user_id_status_idx").on(table.userId, table.status),
    foreignKey({
      name: "rebalance_proposals_portfolio_id_user_id_fk",
      columns: [table.portfolioId, table.userId],
      foreignColumns: [portfolios.id, portfolios.userId],
    }).onDelete("cascade"),
    check(
      "rebalance_proposals_status_check",
      sql`${table.status} in (${inList(rebalanceProposalStatuses)})`,
    ),
    check(
      "rebalance_proposals_trigger_check",
      sql`${table.trigger} in (${inList(rebalanceTriggers)})`,
    ),
    check(
      "rebalance_proposals_resolved_check",
      sql`(${table.status} = 'open') = (${table.resolvedAt} is null)`,
    ),
  ],
);
