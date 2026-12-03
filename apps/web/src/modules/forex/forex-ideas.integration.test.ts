import { eq } from "drizzle-orm";
import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";

import { ForexDataExport } from "./data-export";
import { buildFixtureIdea } from "./forex-idea-test-support";
import { ForexIdeasRepository, type ForexIdeaSide } from "./forex-ideas-repository";
import { forexIdeaScores, forexIdeas } from "./schema";

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-forex-ideas-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Forex Ideas Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

describe("ForexIdeasRepository", () => {
  it("stores a new idea and reports it as open", async () => {
    const db = getDb();
    const owner = await newUser("store");
    const repository = new ForexIdeasRepository(db, owner);
    const fixture = await buildFixtureIdea();

    const result = await repository.storeIfNew(fixture);

    expect(result.status).toBe("stored");
    const open = await repository.openIdeas();
    expect(open.map((idea) => idea.id)).toEqual([result.idea.id]);
  });

  it("two clicks on the same signal bar store exactly one idea", async () => {
    const db = getDb();
    const owner = await newUser("double-click");
    const repository = new ForexIdeasRepository(db, owner);
    const fixture = await buildFixtureIdea();

    const first = await repository.storeIfNew(fixture);
    const second = await repository.storeIfNew(fixture);

    expect(first.status).toBe("stored");
    expect(second.status).toBe("already_open");
    expect(second.idea.id).toBe(first.idea.id);
    expect(await repository.openIdeas()).toHaveLength(1);
  });

  it("a same-side signal while one is already open stores no row and returns the open idea", async () => {
    const db = getDb();
    const owner = await newUser("open-side");
    const repository = new ForexIdeasRepository(db, owner);
    const first = await buildFixtureIdea();
    const later = await buildFixtureIdea();
    const nextSignalAt = new Date(Date.parse(later.signalAt) + 86_400_000).toISOString();

    const stored = await repository.storeIfNew(first);
    const attempt = await repository.storeIfNew({ ...later, signalAt: nextSignalAt });

    expect(stored.status).toBe("stored");
    expect(attempt.status).toBe("already_open");
    expect(attempt.idea.id).toBe(stored.idea.id);
    expect(await repository.openIdeas()).toHaveLength(1);
  });

  it("once scored, a strategy/pair/side can open a new idea again", async () => {
    const db = getDb();
    const owner = await newUser("reopen");
    const repository = new ForexIdeasRepository(db, owner);
    const fixture = await buildFixtureIdea();
    const stored = await repository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");

    await repository.writeScore(
      stored.idea.id,
      { kind: "not_filled", reason: "conflicting_sides" },
      "test-engine",
    );

    const nextSignalAt = new Date(Date.parse(fixture.signalAt) + 86_400_000).toISOString();
    const reopened = await repository.storeIfNew({ ...fixture, signalAt: nextSignalAt });

    expect(reopened.status).toBe("stored");
    expect(reopened.idea.id).not.toBe(stored.idea.id);
  });

  it("keeps unscorable ideas out of the scored, pnl and not-filled figures", async () => {
    const db = getDb();
    const owner = await newUser("record-exclusion");
    const repository = new ForexIdeasRepository(db, owner);
    const fixture = await buildFixtureIdea();
    const stored = await repository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");

    await repository.writeScore(
      stored.idea.id,
      { kind: "unscorable", reason: "expired" },
      "test-engine",
    );

    const [record] = await repository.record();
    expect(record).toMatchObject({
      strategyId: fixture.strategyId,
      scored: 0,
      notFilled: 0,
      unscorable: 1,
      pnlMinorSum: 0,
      pnlMinorAverage: null,
    });
  });

  it("the export includes every idea and every score", async () => {
    const db = getDb();
    const owner = await newUser("export");
    const repository = new ForexIdeasRepository(db, owner);
    const fixture = await buildFixtureIdea();
    const stored = await repository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");
    await repository.writeScore(
      stored.idea.id,
      { kind: "not_filled", reason: "conflicting_sides" },
      "test-engine",
    );

    const document = await new ForexDataExport(db, owner).tables();
    expect(document.forex_ideas).toHaveLength(1);
    expect(document.forex_idea_scores).toEqual([
      expect.objectContaining({
        ideaId: stored.idea.id,
        outcome: "not_filled",
        missedReason: "conflicting_sides",
      }),
    ]);
  });

  it("neither table can be updated at the database level, only inserted and deleted", async () => {
    const db = getDb();
    const owner = await newUser("immutable");
    const repository = new ForexIdeasRepository(db, owner);
    const fixture = await buildFixtureIdea();
    const stored = await repository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");
    await repository.writeScore(
      stored.idea.id,
      { kind: "not_filled", reason: "conflicting_sides" },
      "test-engine",
    );
    const immutable: unknown = expect.stringMatching(/immutable/);

    await expect(
      db
        .update(forexIdeas)
        .set({ side: "sell" satisfies ForexIdeaSide })
        .where(eq(forexIdeas.id, stored.idea.id)),
    ).rejects.toMatchObject({ cause: { message: immutable } });
    await expect(
      db
        .update(forexIdeaScores)
        .set({ engineVersion: "other" })
        .where(eq(forexIdeaScores.ideaId, stored.idea.id)),
    ).rejects.toMatchObject({ cause: { message: immutable } });
  });

  it("deleting the account cascades to its ideas and scores", async () => {
    const db = getDb();
    const owner = await newUser("cascade");
    const repository = new ForexIdeasRepository(db, owner);
    const fixture = await buildFixtureIdea();
    const stored = await repository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");
    await repository.writeScore(
      stored.idea.id,
      { kind: "not_filled", reason: "conflicting_sides" },
      "test-engine",
    );

    await deleteTestUser(db, owner.email);

    expect(await db.select().from(forexIdeas).where(eq(forexIdeas.userId, owner.id))).toEqual([]);
    expect(
      await db.select().from(forexIdeaScores).where(eq(forexIdeaScores.userId, owner.id)),
    ).toEqual([]);
  });

  it("user A cannot read, store into or score user B's ideas", async () => {
    const db = getDb();
    const ownerA = await newUser("isolation-a");
    const ownerB = await newUser("isolation-b");
    const repoA = new ForexIdeasRepository(db, ownerA);
    const repoB = new ForexIdeasRepository(db, ownerB);
    const fixtureB = await buildFixtureIdea();
    const storedB = await repoB.storeIfNew(fixtureB);
    if (storedB.status !== "stored") throw new Error("expected stored");

    expect(await repoA.openIdeas()).toEqual([]);
    expect(await repoA.newest(10)).toEqual([]);
    expect(await repoA.record()).toEqual([]);

    const fixtureA = await buildFixtureIdea();
    const storedA = await repoA.storeIfNew(fixtureA);
    expect(storedA.status).toBe("stored");
    expect(await repoB.openIdeas()).toHaveLength(1);
    expect((await repoB.openIdeas())[0]?.id).toBe(storedB.idea.id);

    // The composite foreign key on `(idea_id, user_id)` binds a score to its idea's own owner at
    // the database level: scoring user B's idea under user A's session cannot attach at all,
    // rather than silently attaching a mismatched row.
    await expect(
      repoA.writeScore(
        storedB.idea.id,
        { kind: "not_filled", reason: "conflicting_sides" },
        "test-engine",
      ),
    ).rejects.toBeTruthy();
    expect(await repoB.openIdeas()).toHaveLength(1);
  });
});
