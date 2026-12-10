import { and, asc, count, eq, gte, inArray, lt, max, min, notInArray, sql, sum } from "drizzle-orm";

import type { Database, Transaction } from "@/db/client";
import { UserScopedRepository } from "@/lib/user-scoped-repository";

import { openProviderKey, sealProviderKey } from "./key-box";
import {
  DEFAULT_FOREX_PAIRS,
  forexInstrumentSpecSchema,
  forexPairSchema,
  oandaEnvironmentSchema,
  type ForexHourlyBar,
  type ForexInstrumentSpec,
  type ForexOhlc,
  type ForexPair,
  type ForexSource,
  type OandaEnvironment,
} from "./forex-types";
import type { PairState, QuotaUsage, RefreshPlan } from "./refresh-plan";
import {
  forexBackfillState,
  forexBacktestSummaries,
  forexCandles,
  forexInstrumentSpecs,
  forexProviderCalls,
  forexSettings,
} from "./schema";
import {
  applyStudySettingsPatch,
  forexStudySettingsPatchSchema,
  overridesForPairs,
  readStudySettings,
  type ForexStudySettings,
  type ForexStudySettingsPatchInput,
} from "./study-settings";

const INSERT_CHUNK = 500;

export interface KeyStatus {
  configured: boolean;
  last4: string | null;
  updatedAt: Date | null;
  // false only when a stored ciphertext no longer opens (the app secret rotated, a tampered row).
  readable: boolean;
}

export type ProviderKey =
  { status: "none" } | { status: "unreadable" } | { status: "ok"; key: string };

export interface ForexSettingsState {
  pairs: ForexPair[];
  oandaEnvironment: OandaEnvironment;
  twelveData: KeyStatus;
  oanda: KeyStatus;
}

export interface ForexPlacement {
  keySaved: boolean;
  pairs: ForexPair[];
}

export interface PairCoverage {
  pair: ForexPair;
  bars: number;
  first: Date;
  last: Date;
}

type SettingsRow = typeof forexSettings.$inferSelect;

export type StudySettingsUpdate =
  { status: "ok"; settings: ForexStudySettings } | { status: "error"; error: "unknown_pair" };

const keyColumns = {
  twelve_data: {
    ciphertext: "twelveDataKeyCiphertext",
    last4: "twelveDataKeyLast4",
    updatedAt: "twelveDataKeyUpdatedAt",
  },
  oanda: {
    ciphertext: "oandaTokenCiphertext",
    last4: "oandaTokenLast4",
    updatedAt: "oandaTokenUpdatedAt",
  },
} as const satisfies Record<ForexSource, Record<string, keyof SettingsRow>>;

function parsePairs(value: unknown): ForexPair[] {
  const parsed = forexPairSchema.array().safeParse(value);
  return parsed.success ? parsed.data : [...DEFAULT_FOREX_PAIRS];
}

function ohlc(
  open: string | null,
  high: string | null,
  low: string | null,
  close: string | null,
): ForexOhlc | null {
  return open === null || high === null || low === null || close === null
    ? null
    : ({ open, high, low, close } as ForexOhlc);
}

// The source whose data the app reads: OANDA when its token is saved (it quotes both sides and
// may be charted), Twelve Data otherwise; null with neither, and then nothing is fetched at all.
export function activeSource(state: {
  twelveData: { configured: boolean };
  oanda: { configured: boolean };
}): ForexSource | null {
  if (state.oanda.configured) return "oanda";
  if (state.twelveData.configured) return "twelve_data";
  return null;
}

export class ForexRepository extends UserScopedRepository {
  private async settingsRow(): Promise<SettingsRow | undefined> {
    const [row] = await this.db
      .select()
      .from(forexSettings)
      .where(eq(forexSettings.userId, this.userId))
      .limit(1);
    return row;
  }

  private keyStatus(row: SettingsRow | undefined, source: ForexSource, secret: string): KeyStatus {
    const columns = keyColumns[source];
    const ciphertext = row?.[columns.ciphertext];
    if (row === undefined || ciphertext === null || ciphertext === undefined) {
      return { configured: false, last4: null, updatedAt: null, readable: true };
    }
    return {
      configured: true,
      last4: row[columns.last4],
      updatedAt: row[columns.updatedAt],
      readable: openProviderKey(ciphertext, secret, this.userId, source).ok,
    };
  }

  // Never more than `{ configured, last4, updatedAt, readable }` per key: the ciphertext and the
  // plaintext have no path to a page (docs/adr/0084).
  async settings(secret: string): Promise<ForexSettingsState> {
    const row = await this.settingsRow();
    const environment = oandaEnvironmentSchema.safeParse(row?.oandaEnvironment);
    return {
      pairs: parsePairs(row?.pairs ?? null),
      oandaEnvironment: environment.success ? environment.data : "practice",
      twelveData: this.keyStatus(row, "twelve_data", secret),
      oanda: this.keyStatus(row, "oanda", secret),
    };
  }

  // A saved key, readable or not (docs/adr/0090 section 1): the shell's entry and search need no
  // ciphertext, so none is selected.
  async placement(): Promise<ForexPlacement> {
    const [row] = await this.db
      .select({
        pairs: forexSettings.pairs,
        keySaved: sql<boolean>`(${forexSettings.twelveDataKeyCiphertext} is not null or ${forexSettings.oandaTokenCiphertext} is not null)`,
      })
      .from(forexSettings)
      .where(eq(forexSettings.userId, this.userId))
      .limit(1);
    return { keySaved: row?.keySaved ?? false, pairs: parsePairs(row?.pairs ?? null) };
  }

  // The plaintext this returns goes only to a provider adapter, server-side, inside the refresh or
  // a key check; never to a page, a client component, a log or an export.
  async readKey(source: ForexSource, secret: string): Promise<ProviderKey> {
    const row = await this.settingsRow();
    const ciphertext = row?.[keyColumns[source].ciphertext];
    if (ciphertext === null || ciphertext === undefined) return { status: "none" };
    const opened = openProviderKey(ciphertext, secret, this.userId, source);
    return opened.ok ? { status: "ok", key: opened.plaintext } : { status: "unreadable" };
  }

  async saveKey(
    source: ForexSource,
    key: string,
    secret: string,
    environment?: OandaEnvironment,
  ): Promise<void> {
    const columns = keyColumns[source];
    const now = new Date();
    const values = {
      [columns.ciphertext]: sealProviderKey(key, secret, this.userId, source),
      [columns.last4]: key.slice(-4),
      [columns.updatedAt]: now,
      ...(environment === undefined ? {} : { oandaEnvironment: environment }),
    };
    await this.db.transaction(async (tx) => {
      // A token for another OANDA environment sees other prices: what the old one fetched goes.
      if (source === "oanda") await this.purgeSource(tx, "oanda");
      // Another key may reach further back: a pair is "exhausted" only for the key that said so.
      await tx
        .delete(forexBackfillState)
        .where(
          and(eq(forexBackfillState.userId, this.userId), eq(forexBackfillState.source, source)),
        );
      await tx
        .insert(forexSettings)
        .values({ userId: this.userId, ...values })
        .onConflictDoUpdate({
          target: forexSettings.userId,
          set: { ...values, updatedAt: now },
        });
    });
  }

  // Removing a key turns its provider off and takes along everything fetched with it: the data
  // was licensed to that key (docs/adr/0084).
  async removeKey(source: ForexSource): Promise<void> {
    const columns = keyColumns[source];
    await this.db.transaction(async (tx) => {
      await tx
        .update(forexSettings)
        .set({
          [columns.ciphertext]: null,
          [columns.last4]: null,
          [columns.updatedAt]: null,
          updatedAt: new Date(),
        })
        .where(eq(forexSettings.userId, this.userId));
      await this.purgeSource(tx, source);
    });
  }

  private async purgeSource(tx: Transaction, source: ForexSource): Promise<void> {
    await tx
      .delete(forexCandles)
      .where(and(eq(forexCandles.userId, this.userId), eq(forexCandles.source, source)));
    await tx
      .delete(forexBackfillState)
      .where(
        and(eq(forexBackfillState.userId, this.userId), eq(forexBackfillState.source, source)),
      );
    await tx
      .delete(forexProviderCalls)
      .where(
        and(eq(forexProviderCalls.userId, this.userId), eq(forexProviderCalls.source, source)),
      );
    // A summary derived from a source's own cached bars goes with it (docs/adr/0090 section 12,
    // "kept when a key or pair goes"), same as the backfill state above.
    await tx
      .delete(forexBacktestSummaries)
      .where(
        and(
          eq(forexBacktestSummaries.userId, this.userId),
          eq(forexBacktestSummaries.source, source),
        ),
      );
    if (source === "oanda") {
      await tx.delete(forexInstrumentSpecs).where(eq(forexInstrumentSpecs.userId, this.userId));
    }
  }

  async studySettings(): Promise<ForexStudySettings> {
    return readStudySettings(await this.settingsRow());
  }

  async updateStudySettings(patch: ForexStudySettingsPatchInput): Promise<StudySettingsUpdate> {
    const valid = forexStudySettingsPatchSchema.parse(patch);
    return this.db.transaction(async (tx) => {
      await this.lockUserScope(tx, "forex-settings");
      const [row] = await tx
        .select()
        .from(forexSettings)
        .where(eq(forexSettings.userId, this.userId))
        .limit(1);
      const pairs = parsePairs(row?.pairs ?? null);
      const named = Object.entries(valid.pairOverrides ?? {});
      if (named.some(([pair, override]) => override !== null && !pairs.includes(pair))) {
        return { status: "error", error: "unknown_pair" } as const;
      }
      const next = applyStudySettingsPatch(readStudySettings(row), valid);
      const values = {
        accountCurrency: next.accountCurrency,
        capitalMinor: next.capitalMinor,
        riskFraction: next.riskFraction,
        leverage: next.leverage,
        slippagePips: next.slippagePips,
        spreadPips: next.spreadPips,
        pairOverrides: next.pairOverrides,
        enabledStrategies: next.enabledStrategies,
      };
      await tx
        .insert(forexSettings)
        .values({ userId: this.userId, ...values })
        .onConflictDoUpdate({
          target: forexSettings.userId,
          set: { ...values, updatedAt: new Date() },
        });
      return { status: "ok", settings: next } as const;
    });
  }

  // A pair leaving the list takes its cached bars, rules and study overrides with it.
  async setPairs(pairs: readonly ForexPair[]): Promise<void> {
    const value = forexPairSchema.array().parse(pairs);
    await this.db.transaction(async (tx) => {
      await this.lockUserScope(tx, "forex-settings");
      const [row] = await tx
        .select()
        .from(forexSettings)
        .where(eq(forexSettings.userId, this.userId))
        .limit(1);
      const kept = overridesForPairs(readStudySettings(row).pairOverrides, value);
      await tx
        .insert(forexSettings)
        .values({ userId: this.userId, pairs: value })
        .onConflictDoUpdate({
          target: forexSettings.userId,
          set: { pairs: value, pairOverrides: kept, updatedAt: new Date() },
        });
      await tx
        .delete(forexCandles)
        .where(and(eq(forexCandles.userId, this.userId), notInArray(forexCandles.pair, value)));
      await tx
        .delete(forexBackfillState)
        .where(
          and(
            eq(forexBackfillState.userId, this.userId),
            notInArray(forexBackfillState.pair, value),
          ),
        );
      await tx
        .delete(forexInstrumentSpecs)
        .where(
          and(
            eq(forexInstrumentSpecs.userId, this.userId),
            notInArray(forexInstrumentSpecs.pair, value),
          ),
        );
      await tx
        .delete(forexBacktestSummaries)
        .where(
          and(
            eq(forexBacktestSummaries.userId, this.userId),
            notInArray(forexBacktestSummaries.pair, value),
          ),
        );
    });
  }

  async pairStates(source: ForexSource, pairs: readonly ForexPair[]): Promise<PairState[]> {
    if (pairs.length === 0) return [];
    const rows = await this.db
      .select({
        pair: forexCandles.pair,
        latest: max(forexCandles.time),
        oldest: min(forexCandles.time),
      })
      .from(forexCandles)
      .where(
        and(
          eq(forexCandles.userId, this.userId),
          eq(forexCandles.source, source),
          inArray(forexCandles.pair, [...pairs]),
        ),
      )
      .groupBy(forexCandles.pair);
    const exhausted = await this.db
      .select({ pair: forexBackfillState.pair })
      .from(forexBackfillState)
      .where(
        and(
          eq(forexBackfillState.userId, this.userId),
          eq(forexBackfillState.source, source),
          inArray(forexBackfillState.pair, [...pairs]),
        ),
      );
    const spans = new Map(rows.map((row) => [row.pair, row]));
    const exhaustedPairs = new Set(exhausted.map((row) => row.pair));
    return pairs.map((pair) => ({
      pair,
      latestBar: spans.get(pair)?.latest ?? null,
      oldestBar: spans.get(pair)?.oldest ?? null,
      exhausted: exhaustedPairs.has(pair),
    }));
  }

  async markExhausted(
    source: ForexSource,
    pair: ForexPair,
    exhaustedBefore: Date,
    checkedAt: Date,
  ): Promise<void> {
    await this.db
      .insert(forexBackfillState)
      .values({ userId: this.userId, source, pair, exhaustedBefore, checkedAt })
      .onConflictDoUpdate({
        target: [forexBackfillState.userId, forexBackfillState.source, forexBackfillState.pair],
        set: { exhaustedBefore, checkedAt },
      });
  }

  // Reads the credits spent in the last minute and since midnight UTC (Twelve Data's daily reset),
  // plans with them, and books the plan's credits before any request goes out, all under a
  // per-user lock: two refreshes at once cannot both spend the same credits.
  async reserveCredits(
    source: ForexSource,
    now: Date,
    plan: (usage: QuotaUsage) => RefreshPlan,
  ): Promise<RefreshPlan> {
    return this.db.transaction(async (tx) => {
      await this.lockUserScope(tx, `forex-quota:${source}`);
      const minuteAgo = new Date(now.getTime() - 60_000);
      const midnight = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
      );
      const since = minuteAgo < midnight ? minuteAgo : midnight;
      const [usage] = await tx
        .select({
          lastMinute: sql<number>`coalesce(sum(${forexProviderCalls.credits}) filter (where ${forexProviderCalls.calledAt} > ${minuteAgo}), 0)::int`,
          today: sql<number>`coalesce(sum(${forexProviderCalls.credits}) filter (where ${forexProviderCalls.calledAt} >= ${midnight}), 0)::int`,
        })
        .from(forexProviderCalls)
        .where(
          and(
            eq(forexProviderCalls.userId, this.userId),
            eq(forexProviderCalls.source, source),
            gte(forexProviderCalls.calledAt, since),
          ),
        );
      const result = plan({ lastMinute: usage?.lastMinute ?? 0, today: usage?.today ?? 0 });
      if (result.requests.length > 0) {
        await tx.insert(forexProviderCalls).values({
          userId: this.userId,
          source,
          credits: result.requests.length,
          calledAt: now,
        });
      }
      return result;
    });
  }

  async recordCredits(source: ForexSource, credits: number, at: Date): Promise<void> {
    if (credits <= 0) return;
    await this.db
      .insert(forexProviderCalls)
      .values({ userId: this.userId, source, credits, calledAt: at });
  }

  async creditsUsedToday(source: ForexSource, now: Date): Promise<number> {
    const midnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    const [row] = await this.db
      .select({ total: sum(forexProviderCalls.credits) })
      .from(forexProviderCalls)
      .where(
        and(
          eq(forexProviderCalls.userId, this.userId),
          eq(forexProviderCalls.source, source),
          gte(forexProviderCalls.calledAt, midnight),
        ),
      );
    return Number(row?.total ?? 0);
  }

  // The hours older than the answer's first (all of them for an empty answer) and the pair's
  // backfill state go, then the answer is stored: one transaction, so no reader sees the hole.
  async restartHistory(
    source: ForexSource,
    pair: ForexPair,
    bars: readonly ForexHourlyBar[],
  ): Promise<void> {
    const first = bars.reduce<number | null>((oldest, bar) => {
      const time = Date.parse(bar.time);
      return oldest === null || time < oldest ? time : oldest;
    }, null);
    await this.db.transaction(async (tx) => {
      await tx
        .delete(forexCandles)
        .where(
          and(
            eq(forexCandles.userId, this.userId),
            eq(forexCandles.source, source),
            eq(forexCandles.pair, pair),
            ...(first === null ? [] : [lt(forexCandles.time, new Date(first))]),
          ),
        );
      await tx
        .delete(forexBackfillState)
        .where(
          and(
            eq(forexBackfillState.userId, this.userId),
            eq(forexBackfillState.source, source),
            eq(forexBackfillState.pair, pair),
          ),
        );
      await this.writeHourlyBars(tx, source, pair, bars);
    });
  }

  async upsertHourlyBars(
    source: ForexSource,
    pair: ForexPair,
    bars: readonly ForexHourlyBar[],
  ): Promise<void> {
    await this.writeHourlyBars(this.db, source, pair, bars);
  }

  private async writeHourlyBars(
    executor: Database | Transaction,
    source: ForexSource,
    pair: ForexPair,
    bars: readonly ForexHourlyBar[],
  ): Promise<void> {
    // One row per hour (the last one wins): a page repeating an hour would make a single
    // INSERT ... ON CONFLICT touch the same row twice, which Postgres refuses.
    const unique = [...new Map(bars.map((bar) => [bar.time, bar])).values()];
    for (let start = 0; start < unique.length; start += INSERT_CHUNK) {
      const rows = unique.slice(start, start + INSERT_CHUNK).map((bar) => ({
        userId: this.userId,
        source,
        pair,
        time: new Date(bar.time),
        midOpen: bar.mid.open,
        midHigh: bar.mid.high,
        midLow: bar.mid.low,
        midClose: bar.mid.close,
        bidOpen: bar.bid?.open ?? null,
        bidHigh: bar.bid?.high ?? null,
        bidLow: bar.bid?.low ?? null,
        bidClose: bar.bid?.close ?? null,
        askOpen: bar.ask?.open ?? null,
        askHigh: bar.ask?.high ?? null,
        askLow: bar.ask?.low ?? null,
        askClose: bar.ask?.close ?? null,
        volume: bar.volume,
      }));
      await executor
        .insert(forexCandles)
        .values(rows)
        .onConflictDoUpdate({
          target: [forexCandles.userId, forexCandles.source, forexCandles.pair, forexCandles.time],
          set: {
            midOpen: sql`excluded.mid_open`,
            midHigh: sql`excluded.mid_high`,
            midLow: sql`excluded.mid_low`,
            midClose: sql`excluded.mid_close`,
            bidOpen: sql`excluded.bid_open`,
            bidHigh: sql`excluded.bid_high`,
            bidLow: sql`excluded.bid_low`,
            bidClose: sql`excluded.bid_close`,
            askOpen: sql`excluded.ask_open`,
            askHigh: sql`excluded.ask_high`,
            askLow: sql`excluded.ask_low`,
            askClose: sql`excluded.ask_close`,
            volume: sql`excluded.volume`,
          },
        });
    }
  }

  async hourlyBars(source: ForexSource, pair: ForexPair): Promise<ForexHourlyBar[]> {
    const rows = await this.db
      .select()
      .from(forexCandles)
      .where(
        and(
          eq(forexCandles.userId, this.userId),
          eq(forexCandles.source, source),
          eq(forexCandles.pair, pair),
        ),
      )
      .orderBy(asc(forexCandles.time));
    return rows.map((row) => ({
      time: row.time.toISOString(),
      mid: ohlc(row.midOpen, row.midHigh, row.midLow, row.midClose) as ForexOhlc,
      bid: ohlc(row.bidOpen, row.bidHigh, row.bidLow, row.bidClose),
      ask: ohlc(row.askOpen, row.askHigh, row.askLow, row.askClose),
      volume: row.volume,
    }));
  }

  async coverage(source: ForexSource): Promise<PairCoverage[]> {
    const rows = await this.db
      .select({
        pair: forexCandles.pair,
        bars: count(),
        first: min(forexCandles.time),
        last: max(forexCandles.time),
      })
      .from(forexCandles)
      .where(and(eq(forexCandles.userId, this.userId), eq(forexCandles.source, source)))
      .groupBy(forexCandles.pair)
      .orderBy(asc(forexCandles.pair));
    return rows.flatMap((row) => {
      const pair = forexPairSchema.safeParse(row.pair);
      return pair.success && row.first !== null && row.last !== null
        ? [{ pair: pair.data, bars: row.bars, first: row.first, last: row.last }]
        : [];
    });
  }

  async prune(now: Date, barsBefore: Date): Promise<void> {
    await this.db
      .delete(forexCandles)
      .where(and(eq(forexCandles.userId, this.userId), lt(forexCandles.time, barsBefore)));
    await this.db
      .delete(forexProviderCalls)
      .where(
        and(
          eq(forexProviderCalls.userId, this.userId),
          lt(forexProviderCalls.calledAt, new Date(now.getTime() - 2 * 24 * 60 * 60 * 1000)),
        ),
      );
  }

  async specsFetchedAt(): Promise<Date | null> {
    const [row] = await this.db
      .select({ oldest: min(forexInstrumentSpecs.fetchedAt) })
      .from(forexInstrumentSpecs)
      .where(eq(forexInstrumentSpecs.userId, this.userId));
    return row?.oldest ?? null;
  }

  async replaceSpecs(specs: readonly ForexInstrumentSpec[], fetchedAt: Date): Promise<void> {
    await this.db.transaction(async (tx) => {
      await this.lockUserScope(tx, "forex-specs");
      await tx.delete(forexInstrumentSpecs).where(eq(forexInstrumentSpecs.userId, this.userId));
      if (specs.length === 0) return;
      await tx.insert(forexInstrumentSpecs).values(
        specs.map((spec) => ({
          userId: this.userId,
          pair: spec.pair,
          pipSize: spec.pipSize,
          displayPrecision: spec.displayPrecision,
          minimumTradeSize: spec.minimumTradeSize,
          marginRate: spec.marginRate,
          financing: spec.financing,
          fetchedAt,
        })),
      );
    });
  }

  async specs(): Promise<ForexInstrumentSpec[]> {
    const rows = await this.db
      .select()
      .from(forexInstrumentSpecs)
      .where(eq(forexInstrumentSpecs.userId, this.userId))
      .orderBy(asc(forexInstrumentSpecs.pair));
    return rows.flatMap((row) => {
      const spec = forexInstrumentSpecSchema.safeParse({
        pair: row.pair,
        pipSize: row.pipSize,
        displayPrecision: row.displayPrecision,
        minimumTradeSize: row.minimumTradeSize,
        marginRate: row.marginRate,
        financing: row.financing,
      });
      return spec.success ? [spec.data] : [];
    });
  }
}
