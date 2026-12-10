import {
  bigint,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import {
  forexAccountCurrencies,
  forexCloseReasonSchema,
  forexMissedEntryReasonSchema,
  type ForexBacktestSummary,
} from "@fetha/contracts";
import type {
  ForexEntrySignal,
  ForexOperationPricing,
  ForexSimulatedOperation,
} from "@fetha/engine";

import { user } from "../auth/schema";
import type { ForexBrlRiskSnapshot, ForexIdeaSettingsSnapshot } from "./forex-idea-snapshot";
import { forexUnscorableReasons } from "./score-forex-idea";

// One row per user. The two key columns are AES-256-GCM ciphertexts (docs/adr/0084): no query
// returns them to a page, a client component or a data export; only the refresh and the key
// actions open them, server-side, to call the provider.
export const forexSettings = pgTable(
  "forex_settings",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .unique()
      .references(() => user.id, { onDelete: "cascade" }),
    // A `ForexPair[]` validated at read and write; null until the user edits the list, so the
    // default list can change without a data migration.
    pairs: jsonb("pairs"),
    twelveDataKeyCiphertext: text("twelve_data_key_ciphertext"),
    twelveDataKeyLast4: text("twelve_data_key_last4"),
    twelveDataKeyUpdatedAt: timestamp("twelve_data_key_updated_at", { withTimezone: true }),
    oandaTokenCiphertext: text("oanda_token_ciphertext"),
    oandaTokenLast4: text("oanda_token_last4"),
    oandaTokenUpdatedAt: timestamp("oanda_token_updated_at", { withTimezone: true }),
    oandaEnvironment: text("oanda_environment").notNull().default("practice"),
    // The study account (docs/adr/0090 section 3), re-validated by `readStudySettings` on read.
    accountCurrency: text("account_currency").notNull().default("USD"),
    capitalMinor: bigint("capital_minor", { mode: "number" }),
    riskFraction: numeric("risk_fraction"),
    leverage: numeric("leverage"),
    slippagePips: numeric("slippage_pips"),
    spreadPips: numeric("spread_pips"),
    pairOverrides: jsonb("pair_overrides").notNull().default({}),
    enabledStrategies: jsonb("enabled_strategies"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check(
      "forex_settings_oanda_environment",
      sql`${table.oandaEnvironment} in ('practice', 'live')`,
    ),
    check(
      "forex_settings_account_currency",
      sql`${table.accountCurrency} in (${sql.raw(forexAccountCurrencies.map((currency) => `'${currency}'`).join(", "))})`,
    ),
    check(
      "forex_settings_capital_minor",
      sql`${table.capitalMinor} > 0 and ${table.capitalMinor} <= ${sql.raw(String(Number.MAX_SAFE_INTEGER))}`,
    ),
    check("forex_settings_risk_fraction", sql`${table.riskFraction} between 0.001 and 0.05`),
    check("forex_settings_leverage", sql`${table.leverage} between 1 and 50`),
    check("forex_settings_slippage_pips", sql`${table.slippagePips} between 0 and 10`),
    check(
      "forex_settings_spread_pips",
      sql`${table.spreadPips} > 0 and ${table.spreadPips} <= 100`,
    ),
    check("forex_settings_pair_overrides", sql`jsonb_typeof(${table.pairOverrides}) = 'object'`),
    check(
      "forex_settings_enabled_strategies",
      sql`jsonb_typeof(${table.enabledStrategies}) = 'array'`,
    ),
  ],
);

// Hourly bars only, fetched with the user's own key and kept in the user's own space
// (docs/adr/0007): H4 and D1 are aggregated from these on read, aligned to 17:00 New York.
export const forexCandles = pgTable(
  "forex_candles",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    pair: text("pair").notNull(),
    time: timestamp("time", { withTimezone: true }).notNull(),
    midOpen: numeric("mid_open").notNull(),
    midHigh: numeric("mid_high").notNull(),
    midLow: numeric("mid_low").notNull(),
    midClose: numeric("mid_close").notNull(),
    bidOpen: numeric("bid_open"),
    bidHigh: numeric("bid_high"),
    bidLow: numeric("bid_low"),
    bidClose: numeric("bid_close"),
    askOpen: numeric("ask_open"),
    askHigh: numeric("ask_high"),
    askLow: numeric("ask_low"),
    askClose: numeric("ask_close"),
    volume: integer("volume"),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.source, table.pair, table.time] }),
    check("forex_candles_source", sql`${table.source} in ('twelve_data', 'oanda')`),
  ],
);

// OANDA's per-instrument rules (pip, minimum size, margin, financing), refreshed at most daily.
export const forexInstrumentSpecs = pgTable(
  "forex_instrument_specs",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    pair: text("pair").notNull(),
    pipSize: numeric("pip_size").notNull(),
    displayPrecision: integer("display_precision").notNull(),
    minimumTradeSize: numeric("minimum_trade_size").notNull(),
    marginRate: numeric("margin_rate").notNull(),
    financing: jsonb("financing"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull(),
  },
  (table) => [primaryKey({ columns: [table.userId, table.pair] })],
);

// Credits spent against a provider's quota with the user's key, so a refresh never asks for
// more than the plan allows in a minute or a day (Twelve Data Basic: 8 a minute, 800 a day).
export const forexProviderCalls = pgTable(
  "forex_provider_calls",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    credits: integer("credits").notNull(),
    calledAt: timestamp("called_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("forex_provider_calls_user_source_called_at").on(
      table.userId,
      table.source,
      table.calledAt,
    ),
    check("forex_provider_calls_source", sql`${table.source} in ('twelve_data', 'oanda')`),
    check("forex_provider_calls_credits", sql`${table.credits} > 0`),
  ],
);

// A pair whose backfill page came back with no bar: the provider has nothing older than
// `exhausted_before` for this key, so the pair is not asked again until the key or the pair goes.
export const forexBackfillState = pgTable(
  "forex_backfill_state",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    source: text("source").notNull(),
    pair: text("pair").notNull(),
    exhaustedBefore: timestamp("exhausted_before", { withTimezone: true }).notNull(),
    checkedAt: timestamp("checked_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.source, table.pair] }),
    check("forex_backfill_state_source", sql`${table.source} in ('twelve_data', 'oanda')`),
  ],
);

// One signal run's `signalAtEnd`, priced and stored (docs/adr/0090 sections 6, 8 and 12):
// append-only (the `forex_ideas_no_update` trigger, hand-appended to the generated migration the
// same way `research_ideas_no_update` does, drizzle-kit having no first-class trigger API).
// `settings`, `signal`, `pricing` and `pricing_brl` are the idea's full snapshot: scoring (section
// 9) re-validates `definition` with `forexStrategyDefinitionInputSchema` before using it, never
// trusting a stored shape at face value.
export const forexIdeas = pgTable(
  "forex_ideas",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    strategyId: text("strategy_id").notNull(),
    definition: jsonb("definition").notNull(),
    definitionDigest: text("definition_digest").notNull(),
    pair: text("pair").notNull(),
    timeframe: text("timeframe").notNull(),
    side: text("side").notNull(),
    signalAt: timestamp("signal_at", { withTimezone: true }).notNull(),
    signalSession: date("signal_session", { mode: "string" }).notNull(),
    signalBar: jsonb("signal_bar").notNull(),
    source: text("source").notNull(),
    settings: jsonb("settings").notNull().$type<ForexIdeaSettingsSnapshot>(),
    signal: jsonb("signal").notNull().$type<ForexEntrySignal>(),
    pricing: jsonb("pricing").notNull().$type<ForexOperationPricing>(),
    pricingBrl: jsonb("pricing_brl").notNull().$type<ForexBrlRiskSnapshot>(),
    timeLimitBars: integer("time_limit_bars").notNull(),
    timeLimitEndSession: date("time_limit_end_session", { mode: "string" }).notNull(),
    timeLimitEndAt: timestamp("time_limit_end_at", { withTimezone: true }).notNull(),
    engineVersion: text("engine_version").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    // Not a business constraint on its own (`id` is already unique): Postgres requires a unique
    // constraint on exactly the referenced column set before `forex_idea_scores`' composite
    // foreign key below can target `(id, user_id)` (the same pattern as `decisions_id_user_id_idx`).
    uniqueIndex("forex_ideas_id_user_id_idx").on(table.id, table.userId),
    // "At most one open idea per user, strategy, pair and side" (section 8): two clicks on one
    // bar hit this unique key and the existing idea is returned, never a second row.
    uniqueIndex("forex_ideas_user_strategy_pair_side_signal_idx").on(
      table.userId,
      table.strategyId,
      table.pair,
      table.side,
      table.signalAt,
    ),
    index("forex_ideas_user_id_created_at_idx").on(table.userId, table.createdAt),
    check("forex_ideas_side", sql`${table.side} in ('buy', 'sell')`),
    check("forex_ideas_source", sql`${table.source} in ('twelve_data', 'oanda')`),
    check("forex_ideas_timeframe", sql`${table.timeframe} in ('60m', '240m', 'D1')`),
  ],
);

// An idea's own `runForexBacktest` outcome at its own exit (section 9 and 12): append-only (the
// `forex_idea_scores_no_update` trigger), exactly one row per idea (`idea_id` primary key). The
// composite foreign key binds this row's own `user_id` to the idea's, over
// `forex_ideas_id_user_id_idx`, so a score can never be attached to another user's idea even if a
// caller passed a foreign `ideaId` by mistake. `outcome`'s fields are mutually exclusive by the
// check constraint below, mirroring `decision_scores_score_xor_unscorable_check`.
export const forexIdeaScores = pgTable(
  "forex_idea_scores",
  {
    ideaId: text("idea_id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    outcome: text("outcome").notNull(),
    closeReason: text("close_reason"),
    missedReason: text("missed_reason"),
    unscorableReason: text("unscorable_reason"),
    operation: jsonb("operation").$type<ForexSimulatedOperation | null>(),
    pnlMinor: bigint("pnl_minor", { mode: "number" }),
    riskMinor: bigint("risk_minor", { mode: "number" }),
    currency: text("currency"),
    engineVersion: text("engine_version").notNull(),
    scoredAt: timestamp("scored_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    index("forex_idea_scores_user_id_scored_at_idx").on(table.userId, table.scoredAt),
    foreignKey({
      name: "forex_idea_scores_idea_id_user_id_fk",
      columns: [table.ideaId, table.userId],
      foreignColumns: [forexIdeas.id, forexIdeas.userId],
    }).onDelete("cascade"),
    check(
      "forex_idea_scores_outcome",
      sql`${table.outcome} in ('closed', 'not_filled', 'unscorable')`,
    ),
    check(
      "forex_idea_scores_close_reason",
      sql`${table.closeReason} is null or ${table.closeReason} in (${sql.raw(forexCloseReasonSchema.options.map((reason) => `'${reason}'`).join(", "))})`,
    ),
    check(
      "forex_idea_scores_missed_reason",
      sql`${table.missedReason} is null or ${table.missedReason} in (${sql.raw(forexMissedEntryReasonSchema.options.map((reason) => `'${reason}'`).join(", "))})`,
    ),
    check(
      "forex_idea_scores_unscorable_reason",
      sql`${table.unscorableReason} is null or ${table.unscorableReason} in (${sql.raw(forexUnscorableReasons.map((reason) => `'${reason}'`).join(", "))})`,
    ),
    check(
      "forex_idea_scores_fields_exclusive",
      sql`(${table.outcome} = 'closed' and ${table.closeReason} is not null and ${table.operation} is not null and ${table.pnlMinor} is not null and ${table.riskMinor} is not null and ${table.currency} is not null and ${table.missedReason} is null and ${table.unscorableReason} is null)
        or (${table.outcome} = 'not_filled' and ${table.missedReason} is not null and ${table.closeReason} is null and ${table.operation} is null and ${table.pnlMinor} is null and ${table.riskMinor} is null and ${table.currency} is null and ${table.unscorableReason} is null)
        or (${table.outcome} = 'unscorable' and ${table.unscorableReason} is not null and ${table.closeReason} is null and ${table.missedReason} is null and ${table.operation} is null and ${table.pnlMinor} is null and ${table.riskMinor} is null and ${table.currency} is null)`,
    ),
  ],
);

// A full-cache run per user, strategy and pair (docs/adr/0090 section 10): replaced when
// recomputed (upsert), not append-only — unlike an idea or its score, a summary is a cache of a
// deterministic computation, not a record of a decision. `period_from`/`period_to` duplicate the
// jsonb `summary.period` as plain columns readable by export and by ad hoc inspection (the LGPD
// export and a one-off query) without parsing `summary`; `isCurrentForexSummary` itself compares
// the parsed envelope's own `period`, not these columns.
export const forexBacktestSummaries = pgTable(
  "forex_backtest_summaries",
  {
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    strategyId: text("strategy_id").notNull(),
    pair: text("pair").notNull(),
    source: text("source").notNull(),
    definitionDigest: text("definition_digest").notNull(),
    settingsDigest: text("settings_digest").notNull(),
    periodFrom: date("period_from", { mode: "string" }).notNull(),
    periodTo: date("period_to", { mode: "string" }).notNull(),
    dataThrough: timestamp("data_through", { withTimezone: true }).notNull(),
    summary: jsonb("summary").notNull().$type<ForexBacktestSummary>(),
    engineVersion: text("engine_version").notNull(),
    computedAt: timestamp("computed_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.strategyId, table.pair] }),
    check("forex_backtest_summaries_source", sql`${table.source} in ('twelve_data', 'oanda')`),
  ],
);

// One row per user, never purged: `/api/forex/summaries`'s own 24-per-10-minute bucket
// (docs/adr/0090 section 5). `enforceAccountRateLimit` cannot host it: its shared bucket
// retention is 60 s (`ACCOUNT_BUCKET_RETENTION_SECONDS`), below this window, and raising that
// shared constant would also loosen every other account bucket and the privacy policy's "a
// minute has passed" wording. Checked with a lock-free compare-and-swap
// (`enforce-forex-summary-rate-limit.ts`), never inside `lockUserScope`'s advisory lock: the
// run this bucket gates can take seconds, and a lock held across it would keep a Neon
// transaction open that long (section 5, "No per-user lock").
export const forexSummaryRateLimit = pgTable("forex_summary_rate_limit", {
  userId: text("user_id")
    .primaryKey()
    .references(() => user.id, { onDelete: "cascade" }),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull(),
});
