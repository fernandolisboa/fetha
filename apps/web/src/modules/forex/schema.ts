import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { forexAccountCurrencies } from "@fetha/contracts";

import { user } from "../auth/schema";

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
