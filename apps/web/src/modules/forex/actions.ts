"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { getDb } from "@/db/client";
import { readBetterAuthSecret } from "@/lib/secret-box";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  forCurrentUser,
  requireUser,
  withAuthenticatedAction,
} from "@/modules/auth";
import { recordAccess } from "@/modules/audit";

import type { ForexDataProvider } from "./forex-data-provider";
import { findMyForexIdeas } from "./find-my-forex-ideas";
import { ForexIdeasRepository } from "./forex-ideas-repository";
import {
  barsOpenSince,
  brlFromSnapshot,
  cardModelFor,
  forexIdeaOutcomeCopy,
  storedIdeaToFound,
  type ForexIdeasActionView,
} from "./forex-ideas-view";
import { forexNow } from "./forex-now";
import { ForexRepository } from "./forex-repository";
import {
  forexSourceSchema,
  MAX_FOREX_PAIRS,
  oandaEnvironmentSchema,
  type ForexPair,
  type ForexSource,
  type OandaEnvironment,
} from "./forex-types";
import { normalizePairs } from "./normalize-pairs";
import { createForexProvider } from "./provider-factory";
import { oandaTokenSchema, twelveDataKeySchema } from "./provider-key-schema";
import { refreshForexData, type RefreshResult } from "./refresh";
import { scoreDueForexIdeas } from "./score-due-forex-ideas";
import { toNewForexIdea } from "./store-forex-idea";
import { forexStudySettingsPatchSchema, type ForexStudySettings } from "./study-settings";

const SETTINGS_PATH = "/configuracoes";
const FOREX_PATH = "/forex";
const KEY_RATE_LIMIT = { windowSeconds: 60, max: 5 };
const PAIRS_RATE_LIMIT = { windowSeconds: 60, max: 20 };
const REFRESH_RATE_LIMIT = { windowSeconds: 60, max: 6 };
const IDEAS_RATE_LIMIT = { windowSeconds: 60, max: 6 };
const STUDY_SETTINGS_RATE_LIMIT = { windowSeconds: 60, max: 20 };

export type ForexKeyActionResult =
  | { status: "ok"; last4: string }
  | { status: "ok_removed" }
  | { status: "ok_tested" }
  | {
      status: "error";
      error:
        "invalid" | "key_invalid" | "key_unreachable" | "no_account" | "rate_limited" | "no_key";
    };

function providerFor(
  source: ForexSource,
  key: string,
  environment: OandaEnvironment,
): ForexDataProvider {
  return createForexProvider({ source, key, environment });
}

const saveKeyInputSchema = z.discriminatedUnion("source", [
  z.strictObject({ source: z.literal("twelve_data"), key: twelveDataKeySchema }),
  z.strictObject({
    source: z.literal("oanda"),
    key: oandaTokenSchema,
    environment: oandaEnvironmentSchema,
  }),
]);

async function rateLimited<T>(
  bucket: string,
  limit: { windowSeconds: number; max: number },
  run: () => Promise<T>,
): Promise<T | { status: "error"; error: "rate_limited" }> {
  try {
    return await withAuthenticatedAction(async () => {
      const user = await requireUser();
      await enforceAccountRateLimit(getDb(), user.email, bucket, limit);
      return run();
    });
  } catch (error) {
    if (error instanceof AccountRateLimitExceededError) {
      return { status: "error", error: "rate_limited" };
    }
    throw error;
  }
}

// Saving checks the key with one live call first (Twelve Data's usage endpoint, OANDA's account
// list); nothing is stored when the provider refuses it.
export async function saveForexKeyAction(input: unknown): Promise<ForexKeyActionResult> {
  const parsed = saveKeyInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid" };
  const { source, key } = parsed.data;
  const environment = parsed.data.source === "oanda" ? parsed.data.environment : "practice";

  return rateLimited("forex/save-key", KEY_RATE_LIMIT, async () => {
    const provider = providerFor(source, key, environment);
    const check = await provider.checkKey();
    const repository = await forCurrentUser(getDb(), ForexRepository);
    if (!check.ok) return { status: "error", error: check.error } as const;
    await repository.saveKey(
      source,
      key,
      readBetterAuthSecret(),
      source === "oanda" ? environment : undefined,
    );
    await repository.recordCredits(source, provider.checkKeyCredits, await forexNow());
    revalidatePath(SETTINGS_PATH, "layout");
    return { status: "ok", last4: key.slice(-4) } as const;
  });
}

const sourceInputSchema = z.strictObject({ source: forexSourceSchema });

export async function testForexKeyAction(input: unknown): Promise<ForexKeyActionResult> {
  const parsed = sourceInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid" };
  const { source } = parsed.data;

  return rateLimited("forex/test-key", KEY_RATE_LIMIT, async () => {
    const repository = await forCurrentUser(getDb(), ForexRepository);
    const secret = readBetterAuthSecret();
    const stored = await repository.readKey(source, secret);
    if (stored.status === "none") return { status: "error", error: "no_key" } as const;
    if (stored.status === "unreadable") return { status: "error", error: "key_invalid" } as const;
    const { oandaEnvironment } = await repository.settings(secret);
    const provider = providerFor(source, stored.key, oandaEnvironment);
    const check = await provider.checkKey();
    if (check.ok) {
      await repository.recordCredits(source, provider.checkKeyCredits, await forexNow());
    }
    return check.ok
      ? ({ status: "ok_tested" } as const)
      : ({ status: "error", error: check.error } as const);
  });
}

// No rate limit: removing makes no outbound call, and it must always be possible.
export async function removeForexKeyAction(input: unknown): Promise<ForexKeyActionResult> {
  const parsed = sourceInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid" };
  return withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), ForexRepository);
    await repository.removeKey(parsed.data.source);
    revalidatePath(SETTINGS_PATH, "layout");
    return { status: "ok_removed" } as const;
  });
}

export type SetForexPairsResult =
  | { status: "ok"; pairs: ForexPair[] }
  | { status: "error"; error: "invalid" | "empty" | "too_many" | "rate_limited" };

const pairsInputSchema = z.strictObject({ pairs: z.array(z.string().max(16)).max(100) });

export async function setForexPairsAction(input: unknown): Promise<SetForexPairsResult> {
  const parsed = pairsInputSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid" };
  const pairs = normalizePairs(parsed.data.pairs);
  if (pairs === null) return { status: "error", error: "invalid" };
  if (pairs.length === 0) return { status: "error", error: "empty" };
  if (pairs.length > MAX_FOREX_PAIRS) return { status: "error", error: "too_many" };

  return rateLimited("forex/set-pairs", PAIRS_RATE_LIMIT, async () => {
    const repository = await forCurrentUser(getDb(), ForexRepository);
    await repository.setPairs(pairs);
    revalidatePath(SETTINGS_PATH, "layout");
    return { status: "ok", pairs } as const;
  });
}

export type SetForexStudySettingsResult =
  | { status: "ok"; settings: ForexStudySettings }
  | { status: "error"; error: "invalid" | "unknown_pair" | "rate_limited" };

export async function setForexStudySettingsAction(
  input: unknown,
): Promise<SetForexStudySettingsResult> {
  const parsed = forexStudySettingsPatchSchema.safeParse(input);
  if (!parsed.success) return { status: "error", error: "invalid" };

  return rateLimited("forex/study-settings", STUDY_SETTINGS_RATE_LIMIT, async () => {
    const repository = await forCurrentUser(getDb(), ForexRepository);
    const result = await repository.updateStudySettings(parsed.data);
    if (result.status === "ok") revalidatePath(SETTINGS_PATH, "layout");
    return result;
  });
}

export type RefreshForexActionResult =
  RefreshResult | { status: "error"; error: "rate_limited" | "unavailable" };

export async function refreshForexDataAction(): Promise<RefreshForexActionResult> {
  return rateLimited("forex/refresh", REFRESH_RATE_LIMIT, async () => {
    const user = await requireUser();
    const result = await refreshForexData(getDb(), user, {
      now: await forexNow(),
      secret: readBetterAuthSecret(),
    });
    revalidatePath(SETTINGS_PATH, "layout");
    return result;
  });
}

// Replaces `refreshForexDataAction` for the desk (docs/adr/0090 section 5, step 1): the same
// refresh of section 4, then the scoring of due ideas (section 9), on the refresh's own rate
// limit. Same result shape as the action it replaces, so the desk's `ForexRefreshState` needs no
// change.
export async function syncForexAction(): Promise<RefreshForexActionResult> {
  return rateLimited("forex/refresh", REFRESH_RATE_LIMIT, async () => {
    const user = await requireUser();
    const now = await forexNow();
    const secret = readBetterAuthSecret();
    const result = await refreshForexData(getDb(), user, { now, secret });
    await scoreDueForexIdeas(getDb(), user, { now, secret });
    revalidatePath(FOREX_PATH, "layout");
    return result;
  });
}

export type FindForexIdeasActionResult =
  | { status: "ok"; view: ForexIdeasActionView }
  | { status: "error"; error: "rate_limited" | "unavailable" };

// docs/adr/0090 section 5, step 2: one signal run per enabled strategy × pair, stored under the
// open-idea rule (section 8), returned as a client-safe view model — card models, the user's
// currently open ideas with how many bars they have been open, and fixed copy for every
// strategy × pair with no idea (section 11: never an engine message).
export async function findForexIdeasAction(): Promise<FindForexIdeasActionResult> {
  return rateLimited("forex/ideas", IDEAS_RATE_LIMIT, async () => {
    const user = await requireUser();
    await recordAccess("forex_read");
    const db = getDb();
    const now = await forexNow();
    const results = await findMyForexIdeas(user, now);
    const ideasRepository = new ForexIdeasRepository(db, user);

    const cards: ForexIdeasActionView["cards"] = [];
    const outcomes: ForexIdeasActionView["outcomes"] = [];
    for (const result of results) {
      if (result.kind !== "idea") {
        outcomes.push({
          strategyId: result.strategyId,
          pair: result.pair,
          message: forexIdeaOutcomeCopy(result),
        });
        continue;
      }
      const newIdea = toNewForexIdea(result);
      if (newIdea === null) continue;
      const stored = await ideasRepository.storeIfNew(newIdea);
      if (stored.status === "unreadable") continue;
      // "Already open" can name an older idea than the one just priced (section 8: the same side
      // continuing): the card then redraws from what is actually open, not from this click's
      // fresh pricing.
      const model =
        stored.status === "stored"
          ? cardModelFor(result, result.brl)
          : cardModelFor(storedIdeaToFound(stored.idea), brlFromSnapshot(stored.idea));
      if (model === null) continue;
      cards.push({
        ideaId: stored.idea.id,
        isNew: stored.status === "stored",
        // docs/adr/0090 section 8: this click's own signal bar time, kept only to tell the open
        // idea it matched "o sinal continua (<time>)"; a brand new idea has nothing to continue.
        continuesAt: stored.status === "already_open" ? result.signal.at : null,
        model,
      });
    }

    const storedIds = new Set(cards.map((card) => card.ideaId));
    const open = await ideasRepository.openIdeas();
    const openIdeas: ForexIdeasActionView["openIdeas"] = [];
    for (const idea of open) {
      if (storedIds.has(idea.id)) continue;
      const model = cardModelFor(storedIdeaToFound(idea), brlFromSnapshot(idea));
      if (model === null) continue;
      openIdeas.push({
        ideaId: idea.id,
        barsOpen: barsOpenSince(idea.signalAt, idea.timeframe, now),
        model,
      });
    }

    return { status: "ok", view: { cards, openIdeas, outcomes } };
  });
}
