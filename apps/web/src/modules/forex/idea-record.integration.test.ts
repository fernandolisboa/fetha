import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";

import { buildFixtureIdea, fixtureD1Slot, fixtureDayBars } from "./forex-idea-test-support";
import { ForexIdeasRepository } from "./forex-ideas-repository";
import { ForexRepository } from "./forex-repository";
import { scoreDueForexIdeas } from "./score-due-forex-ideas";

const SECRET = process.env.BETTER_AUTH_SECRET ?? "";
const KEY = "aaaaaaaaaaaaaaaaaaaaaaaaaaaa1111";

const MONDAY = fixtureD1Slot("2026-01-05");
const TUESDAY = fixtureD1Slot("2026-01-06");
const WEDNESDAY = fixtureD1Slot("2026-01-07");

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-idea-record-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Idea Record Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

// A real `stop` close, through the full sync-and-score path (docs/adr/0090 section 9): Wednesday
// gaps down through the 50-pip stop below Tuesday's close.
async function closeWithStop(
  repository: ForexRepository,
  ideasRepository: ForexIdeasRepository,
  owner: CurrentUser,
): Promise<void> {
  const fixture = await buildFixtureIdea();
  const stored = await ideasRepository.storeIfNew(fixture);
  if (stored.status !== "stored") throw new Error("expected stored");
  await repository.upsertHourlyBars("twelve_data", "EURUSD", [
    ...fixtureDayBars(MONDAY, ["1.0", "1.0", "1.0", "1.0"]),
    ...fixtureDayBars(TUESDAY, ["1.0", "1.0", "1.0", "1.1"]),
    ...fixtureDayBars(WEDNESDAY, ["1.1", "1.1005", "1.08", "1.085"]),
  ]);
  const scored = await scoreDueForexIdeas(getDb(), owner, {
    now: new Date(WEDNESDAY.close),
    secret: SECRET,
  });
  if (scored[0]?.result.kind !== "closed") throw new Error("expected a closed score");
}

describe("ForexIdeasRepository.record", () => {
  it("counts a not-filled and an unscorable idea without letting either dilute the pnl figures", async () => {
    const db = getDb();
    const owner = await newUser("exclusions");
    const repository = new ForexRepository(db, owner);
    const ideasRepository = new ForexIdeasRepository(db, owner);
    await repository.saveKey("twelve_data", KEY, SECRET);

    await closeWithStop(repository, ideasRepository, owner);

    const notFilled = await ideasRepository.storeIfNew(
      await buildFixtureIdea({ signalAt: "2026-02-06T22:00:00.000Z" }),
    );
    if (notFilled.status !== "stored") throw new Error("expected stored");
    await ideasRepository.writeScore(
      notFilled.idea.id,
      { kind: "not_filled", reason: "conflicting_sides" },
      "test-engine",
    );

    const unscorable = await ideasRepository.storeIfNew(
      await buildFixtureIdea({ signalAt: "2026-03-06T22:00:00.000Z" }),
    );
    if (unscorable.status !== "stored") throw new Error("expected stored");
    await ideasRepository.writeScore(
      unscorable.idea.id,
      { kind: "unscorable", reason: "expired" },
      "test-engine",
    );

    const [record] = await ideasRepository.record();
    expect(record).toMatchObject({
      strategyId: "fx-trend-sma-50-200",
      currency: "USD",
      scored: 2,
      notFilled: 1,
      unscorable: 1,
      closedByReason: { stop: 1, target: 0 },
    });
    // `scoringDefinition` rewrites every `opposite_signal` exit into a `condition` one before
    // the engine ever runs (scoring-definition.ts): a scored close never carries the
    // `opposite_signal` reason, so the record keeps no dead bucket for it.
    expect(record?.closedByReason).not.toHaveProperty("opposite_signal");
    expect(record?.pnlMinorSum).toBeLessThan(0);
    expect(record?.pnlMinorAverage).toBe(record?.pnlMinorSum);
  });

  it("sums and averages pnl across more than one closed idea in the same currency", async () => {
    const db = getDb();
    const owner = await newUser("averages");
    const repository = new ForexRepository(db, owner);
    const ideasRepository = new ForexIdeasRepository(db, owner);
    await repository.saveKey("twelve_data", KEY, SECRET);

    await closeWithStop(repository, ideasRepository, owner);
    const second = await ideasRepository.storeIfNew(
      await buildFixtureIdea({ signalAt: "2026-02-05T22:00:00.000Z" }),
    );
    if (second.status !== "stored") throw new Error("expected stored");
    await repository.upsertHourlyBars("twelve_data", "EURUSD", [
      ...fixtureDayBars(fixtureD1Slot("2026-02-04"), ["1.0", "1.0", "1.0", "1.0"]),
      ...fixtureDayBars(fixtureD1Slot("2026-02-05"), ["1.0", "1.0", "1.0", "1.1"]),
      ...fixtureDayBars(fixtureD1Slot("2026-02-06"), ["1.1", "1.1005", "1.08", "1.085"]),
    ]);
    const scoredSecond = await scoreDueForexIdeas(db, owner, {
      now: new Date(fixtureD1Slot("2026-02-06").close),
      secret: SECRET,
    });
    if (scoredSecond[0]?.result.kind !== "closed") throw new Error("expected a closed score");

    const [record] = await ideasRepository.record();
    expect(record?.scored).toBe(2);
    expect(record?.closedByReason.stop).toBe(2);
    expect(record?.pnlMinorSum).toBe((record?.pnlMinorAverage ?? 0) * 2);
  });

  it("never reads another user's scores", async () => {
    const db = getDb();
    const ownerA = await newUser("isolation-a");
    const ownerB = await newUser("isolation-b");
    const repositoryA = new ForexRepository(db, ownerA);
    const ideasRepositoryA = new ForexIdeasRepository(db, ownerA);
    const ideasRepositoryB = new ForexIdeasRepository(db, ownerB);
    await repositoryA.saveKey("twelve_data", KEY, SECRET);

    await closeWithStop(repositoryA, ideasRepositoryA, ownerA);

    expect(await ideasRepositoryB.record()).toEqual([]);
  });
});
