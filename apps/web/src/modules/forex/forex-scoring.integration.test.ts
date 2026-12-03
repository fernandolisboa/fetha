import { afterEach, describe, expect, it } from "vitest";
import type { DecimalString, ForexStrategyDefinition, MinorUnits } from "@fetha/contracts";
import { engine, type Candle, type MarketView } from "@fetha/engine";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";

import { computeForexIdeaDefinitionDigest } from "./forex-idea-digest";
import {
  buildFixtureIdea,
  FIXTURE_DEFINITION,
  fixtureD1Slot,
  fixtureDayBars,
} from "./forex-idea-test-support";
import { ForexIdeasRepository, type NewForexIdea } from "./forex-ideas-repository";
import { ForexRepository } from "./forex-repository";
import { scoreDueForexIdeas } from "./score-due-forex-ideas";

const SECRET = process.env.BETTER_AUTH_SECRET ?? "";
const KEY = "aaaaaaaaaaaaaaaaaaaaaaaaaaaa1111";
const decimal = (value: string): DecimalString => value as DecimalString;

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-forex-scoring-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Forex Scoring Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

const dayBars = fixtureDayBars;
const MONDAY = fixtureD1Slot("2026-01-05");
const TUESDAY = fixtureD1Slot("2026-01-06");
const WEDNESDAY = fixtureD1Slot("2026-01-07");

describe("scoreDueForexIdeas", () => {
  it("scores a due idea whose stop is crossed on a later synced candle", async () => {
    const db = getDb();
    const owner = await newUser("closed");
    const repository = new ForexRepository(db, owner);
    const ideasRepository = new ForexIdeasRepository(db, owner);
    await repository.saveKey("twelve_data", KEY, SECRET);
    const fixture = await buildFixtureIdea();
    const stored = await ideasRepository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");

    await repository.upsertHourlyBars("twelve_data", "EURUSD", [
      ...dayBars(MONDAY, ["1.0", "1.0", "1.0", "1.0"]),
      ...dayBars(TUESDAY, ["1.0", "1.0", "1.0", "1.1"]),
      // Wednesday opens at Tuesday's close and gaps through the 50-pip stop.
      ...dayBars(WEDNESDAY, ["1.1", "1.1005", "1.08", "1.085"]),
    ]);

    const scored = await scoreDueForexIdeas(db, owner, {
      now: new Date(WEDNESDAY.close),
      secret: SECRET,
    });

    expect(scored).toHaveLength(1);
    expect(scored[0]?.result.kind).toBe("closed");
    expect(await ideasRepository.openIdeas()).toEqual([]);
    const [record] = await ideasRepository.record();
    expect(record).toMatchObject({ scored: 1, closedByReason: { stop: 1 } });
  });

  it("an idea whose exit has not fired yet stays open and writes nothing", async () => {
    const db = getDb();
    const owner = await newUser("open");
    const repository = new ForexRepository(db, owner);
    const ideasRepository = new ForexIdeasRepository(db, owner);
    await repository.saveKey("twelve_data", KEY, SECRET);
    const fixture = await buildFixtureIdea();
    const stored = await ideasRepository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");

    await repository.upsertHourlyBars("twelve_data", "EURUSD", [
      ...dayBars(MONDAY, ["1.0", "1.0", "1.0", "1.0"]),
      ...dayBars(TUESDAY, ["1.0", "1.0", "1.0", "1.1"]),
      ...dayBars(WEDNESDAY, ["1.1", "1.1005", "1.0995", "1.1"]),
    ]);

    const scored = await scoreDueForexIdeas(db, owner, {
      now: new Date(WEDNESDAY.close),
      secret: SECRET,
    });

    expect(scored[0]?.result.kind).toBe("open");
    expect(await ideasRepository.openIdeas()).toHaveLength(1);
    expect(await ideasRepository.record()).toEqual([]);
  });

  it("a signal bar not yet synced waits, then scores once the sync catches up", async () => {
    const db = getDb();
    const owner = await newUser("catch-up");
    const repository = new ForexRepository(db, owner);
    const ideasRepository = new ForexIdeasRepository(db, owner);
    await repository.saveKey("twelve_data", KEY, SECRET);
    const fixture = await buildFixtureIdea();
    const stored = await ideasRepository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");

    // Only Monday is cached yet: the sync hasn't reached Tuesday's signal bar.
    await repository.upsertHourlyBars("twelve_data", "EURUSD", [
      ...dayBars(MONDAY, ["1.0", "1.0", "1.0", "1.0"]),
    ]);
    const waiting = await scoreDueForexIdeas(db, owner, {
      now: new Date(MONDAY.close),
      secret: SECRET,
    });
    expect(waiting[0]?.result.kind).toBe("wait");
    expect(await ideasRepository.openIdeas()).toHaveLength(1);

    await repository.upsertHourlyBars("twelve_data", "EURUSD", [
      ...dayBars(TUESDAY, ["1.0", "1.0", "1.0", "1.1"]),
      ...dayBars(WEDNESDAY, ["1.1", "1.1005", "1.08", "1.085"]),
    ]);
    const caughtUp = await scoreDueForexIdeas(db, owner, {
      now: new Date(WEDNESDAY.close),
      secret: SECRET,
    });
    expect(caughtUp[0]?.result.kind).toBe("closed");
    expect(await ideasRepository.openIdeas()).toEqual([]);
  });

  it("a signal bar absent despite the cache already reaching past it is unscorable: signal_bar_missing", async () => {
    const db = getDb();
    const owner = await newUser("missing-bar");
    const repository = new ForexRepository(db, owner);
    const ideasRepository = new ForexIdeasRepository(db, owner);
    await repository.saveKey("twelve_data", KEY, SECRET);
    const fixture = await buildFixtureIdea();
    const stored = await ideasRepository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");

    // Tuesday (the signal bar) is skipped entirely, but Monday and Wednesday are both cached.
    await repository.upsertHourlyBars("twelve_data", "EURUSD", [
      ...dayBars(MONDAY, ["1.0", "1.0", "1.0", "1.0"]),
      ...dayBars(WEDNESDAY, ["1.1", "1.1005", "1.08", "1.085"]),
    ]);

    const scored = await scoreDueForexIdeas(db, owner, {
      now: new Date(WEDNESDAY.close),
      secret: SECRET,
    });

    expect(scored[0]?.result).toEqual({ kind: "unscorable", reason: "signal_bar_missing" });
    const [record] = await ideasRepository.record();
    expect(record).toMatchObject({ scored: 0, unscorable: 1 });
    expect(await ideasRepository.openIdeas()).toEqual([]);
  });

  it("a pair no longer on the user's list is unscorable: pair_removed", async () => {
    const db = getDb();
    const owner = await newUser("pair-removed");
    const repository = new ForexRepository(db, owner);
    const ideasRepository = new ForexIdeasRepository(db, owner);
    await repository.saveKey("twelve_data", KEY, SECRET);
    const fixture = await buildFixtureIdea();
    const stored = await ideasRepository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");
    await repository.setPairs(["USDJPY"]);

    const scored = await scoreDueForexIdeas(db, owner, { now: new Date(), secret: SECRET });

    expect(scored[0]?.result).toEqual({ kind: "unscorable", reason: "pair_removed" });
    expect(await ideasRepository.openIdeas()).toEqual([]);
  });

  it("switching the active source away from the idea's own is unscorable: source_changed", async () => {
    const db = getDb();
    const owner = await newUser("source-changed");
    const repository = new ForexRepository(db, owner);
    const ideasRepository = new ForexIdeasRepository(db, owner);
    await repository.saveKey("twelve_data", KEY, SECRET);
    const fixture = await buildFixtureIdea({ source: "twelve_data" });
    const stored = await ideasRepository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");

    await repository.saveKey("oanda", KEY, SECRET);

    const scored = await scoreDueForexIdeas(db, owner, { now: new Date(), secret: SECRET });

    expect(scored[0]?.result).toEqual({ kind: "unscorable", reason: "source_changed" });
    expect(await ideasRepository.openIdeas()).toEqual([]);
  });

  it("an idea older than the cache cap is unscorable: expired", async () => {
    const db = getDb();
    const owner = await newUser("expired");
    const repository = new ForexRepository(db, owner);
    const ideasRepository = new ForexIdeasRepository(db, owner);
    await repository.saveKey("twelve_data", KEY, SECRET);
    const fixture = await buildFixtureIdea({
      signalAt: "2020-01-06T22:00:00.000Z",
    });
    const stored = await ideasRepository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");

    const scored = await scoreDueForexIdeas(db, owner, { now: new Date(), secret: SECRET });

    expect(scored[0]?.result).toEqual({ kind: "unscorable", reason: "expired" });
    expect(await ideasRepository.openIdeas()).toEqual([]);
  });

  it("insufficient_data is retried before turning terminal", async () => {
    const db = getDb();
    const owner = await newUser("insufficient-data");
    const repository = new ForexRepository(db, owner);
    const ideasRepository = new ForexIdeasRepository(db, owner);
    await repository.saveKey("twelve_data", KEY, SECRET);
    // EURJPY against a USD account needs a conversion candle (JPYUSD/USDJPY); leaving only
    // EURJPY on the user's pair list means that conversion series is never loaded, so the
    // scoring run itself comes back `insufficient_data` (docs/adr/0090 section 9).
    await repository.setPairs(["EURJPY"]);
    // A third cached day (Wednesday) pushes the scoring period past the signal bar itself
    // (score-forex-idea.ts clamps its period to the newest cached session): a single-day period
    // never needs a conversion rate at all, since nothing is sized on a day nothing can fill.
    await repository.upsertHourlyBars("twelve_data", "EURJPY", [
      ...dayBars(MONDAY, ["150.0", "150.0", "150.0", "150.0"]),
      ...dayBars(TUESDAY, ["150.0", "150.0", "150.0", "151.0"]),
      ...dayBars(WEDNESDAY, ["151.0", "151.0", "151.0", "151.0"]),
    ]);

    const fixtureEntry = FIXTURE_DEFINITION.long?.entry;
    if (fixtureEntry === undefined) throw new Error("fixture definition has no long entry");
    const definition: ForexStrategyDefinition = {
      ...FIXTURE_DEFINITION,
      long: {
        entry: fixtureEntry,
        exit: [{ kind: "stop", level: { kind: "pips", pips: decimal("50") } }],
      },
    };
    const candles: Candle[] = [
      {
        ticker: "EURJPY",
        timeframe: "D1",
        session: MONDAY.session,
        asOf: MONDAY.close,
        open: decimal("150.0"),
        high: decimal("150.0"),
        low: decimal("150.0"),
        close: decimal("150.0"),
        tradedQuantity: 0,
      },
      {
        ticker: "EURJPY",
        timeframe: "D1",
        session: TUESDAY.session,
        asOf: TUESDAY.close,
        open: decimal("150.0"),
        high: decimal("150.0"),
        low: decimal("150.0"),
        close: decimal("151.0"),
        tradedQuantity: 0,
      },
      // Only the idea's own construction needs a conversion rate (`priceForexOperation` sizes the
      // risk fraction of USD capital in JPY units); the scoring run further below never sees this
      // pair at all, since the user's own pair list only carries EURJPY.
      {
        ticker: "USDJPY",
        timeframe: "D1",
        session: TUESDAY.session,
        asOf: TUESDAY.close,
        open: decimal("150.0"),
        high: decimal("150.0"),
        low: decimal("150.0"),
        close: decimal("150.0"),
        tradedQuantity: 0,
      },
    ];
    const view: MarketView = {
      candles,
      calendar: [],
      corporateActions: [],
      optionSeries: [],
      optionPrices: [],
      quotes: [],
      macro: [],
      dividendYields: [],
      impliedVolatilityIndex: [],
    };
    const run = await engine.runForexBacktest({
      view,
      config: {
        strategy: { id: "insufficient-data-fixture", definition },
        instrument: { pair: "EURJPY", spreadPips: decimal("1") },
        account: { currency: "USD" },
        period: { from: TUESDAY.session, to: TUESDAY.session },
        initialCapital: 1_000_000 as MinorUnits,
        slippagePips: decimal("0"),
        walkForward: null,
      },
    });
    if (!run.ok || run.value.signalAtEnd === null) {
      throw new Error("insufficient_data fixture: the engine produced no signal");
    }
    const signal = run.value.signalAtEnd;
    const priced = await engine.priceForexOperation({
      view,
      at: signal.at,
      account: { currency: "USD" },
      instrument: { pair: "EURJPY", spreadPips: decimal("1") },
      side: signal.side,
      size: { kind: "fixed_risk", fraction: decimal("0.02"), capital: 1_000_000 as MinorUnits },
      entry: decimal("151.0"),
      stop: decimal("150.5"),
    });
    if (!priced.ok) throw new Error("insufficient_data fixture: pricing failed");
    const idea: NewForexIdea = {
      strategyId: "fx-trend-sma-50-200",
      definition,
      definitionDigest: computeForexIdeaDefinitionDigest(definition),
      pair: "EURJPY",
      timeframe: "D1",
      side: signal.side,
      signalAt: signal.at,
      signalSession: signal.session,
      signalBar: {
        open: decimal("150.0"),
        high: decimal("150.0"),
        low: decimal("150.0"),
        close: decimal("151.0"),
      },
      source: "twelve_data",
      settings: {
        account: { currency: "USD" },
        instrument: { pair: "EURJPY", spreadPips: decimal("1") },
        capitalMinor: 1_000_000 as MinorUnits,
        fraction: decimal("0.02"),
        slippagePips: decimal("0"),
      },
      signal,
      pricing: priced.value,
      pricingBrl: { status: "not_needed" },
      timeLimit: { bars: 20, endSession: "2026-02-05", endAt: "2026-02-05T22:00:00.000Z" },
      engineVersion: engine.capabilities().engineVersion,
    };
    const stored = await ideasRepository.storeIfNew(idea);
    if (stored.status !== "stored") throw new Error("expected stored");

    const soon = await scoreDueForexIdeas(db, owner, {
      now: new Date(WEDNESDAY.close),
      secret: SECRET,
    });
    expect(soon[0]?.result.kind).toBe("insufficient_data");
    expect(await ideasRepository.openIdeas()).toHaveLength(1);

    // The retry clock counts from the idea's own (unclamped) time-limit end — the 20-bar
    // default from Tuesday's signal, around 2026-02-04 — not from the newest cached session
    // (Wednesday): 14 days past Wednesday is still short of that date, so the idea is still
    // retried, not yet terminal.
    const stillWithinTimeLimit = new Date(Date.parse(WEDNESDAY.close) + 14 * 86_400_000);
    const notYetTerminal = await scoreDueForexIdeas(db, owner, {
      now: stillWithinTimeLimit,
      secret: SECRET,
    });
    expect(notYetTerminal[0]?.result.kind).toBe("insufficient_data");
    expect(await ideasRepository.openIdeas()).toHaveLength(1);

    const wellPastTheRetryWindow = new Date(
      Date.parse("2026-02-04T22:00:00.000Z") + 14 * 86_400_000,
    );
    const later = await scoreDueForexIdeas(db, owner, {
      now: wellPastTheRetryWindow,
      secret: SECRET,
    });
    expect(later[0]?.result).toEqual({ kind: "unscorable", reason: "insufficient_data" });
    expect(await ideasRepository.openIdeas()).toEqual([]);
  });

  it("never touches another user's open ideas", async () => {
    const db = getDb();
    const ownerA = await newUser("isolation-a");
    const ownerB = await newUser("isolation-b");
    const repositoryB = new ForexRepository(db, ownerB);
    const ideasRepositoryB = new ForexIdeasRepository(db, ownerB);
    await repositoryB.saveKey("twelve_data", KEY, SECRET);
    const fixtureB = await buildFixtureIdea();
    const storedB = await ideasRepositoryB.storeIfNew(fixtureB);
    if (storedB.status !== "stored") throw new Error("expected stored");
    await repositoryB.upsertHourlyBars("twelve_data", "EURUSD", [
      ...dayBars(MONDAY, ["1.0", "1.0", "1.0", "1.0"]),
      ...dayBars(TUESDAY, ["1.0", "1.0", "1.0", "1.1"]),
      ...dayBars(WEDNESDAY, ["1.1", "1.1005", "1.08", "1.085"]),
    ]);

    const repositoryA = new ForexRepository(db, ownerA);
    await repositoryA.saveKey("twelve_data", KEY, SECRET);
    const scoredA = await scoreDueForexIdeas(db, ownerA, {
      now: new Date(WEDNESDAY.close),
      secret: SECRET,
    });

    expect(scoredA).toEqual([]);
    expect(await ideasRepositoryB.openIdeas()).toHaveLength(1);
  });
});
