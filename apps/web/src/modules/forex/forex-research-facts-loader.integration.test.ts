import { afterEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";

import { buildFixtureIdea } from "./forex-idea-test-support";
import { ForexIdeasRepository } from "./forex-ideas-repository";
import { loadForexResearchFacts } from "./forex-research-facts-loader";
import type { AnalysisFacts } from "@fetha/contracts";

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-forex-research-facts-loader-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Forex Research Facts Loader Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

type IdeaFact = { pair: string };

function ideasOf(facts: AnalysisFacts): IdeaFact[] {
  return facts.ideas as IdeaFact[];
}

describe("loadForexResearchFacts", () => {
  it("reads only the session user's own idea among the given ids, dropping an unknown or foreign one", async () => {
    const owner = await newUser("owner");
    const other = await newUser("other");
    const ownerRepository = new ForexIdeasRepository(getDb(), owner);
    const otherRepository = new ForexIdeasRepository(getDb(), other);

    const ownerFixture = await buildFixtureIdea();
    const otherFixture = await buildFixtureIdea();
    const ownerStored = await ownerRepository.storeIfNew(ownerFixture);
    const otherStored = await otherRepository.storeIfNew(otherFixture);
    if (ownerStored.status !== "stored" || otherStored.status !== "stored") {
      throw new Error("test setup: expected both ideas to be stored");
    }

    const loaded = await loadForexResearchFacts(owner, [
      ownerStored.idea.id,
      otherStored.idea.id,
      "00000000-0000-0000-0000-000000000000",
    ]);

    expect(ideasOf(loaded.facts)).toHaveLength(1);
    expect(ideasOf(loaded.facts)[0]?.pair).toBe("EUR/USD");
    expect(loaded.ideaIds).toEqual([ownerStored.idea.id]);
  });

  it("returns an empty list of ideas when none of the given ids belong to the user", async () => {
    const owner = await newUser("empty");
    const loaded = await loadForexResearchFacts(owner, ["00000000-0000-0000-0000-000000000000"]);
    expect(ideasOf(loaded.facts)).toEqual([]);
    expect(loaded.ideaIds).toEqual([]);
  });

  it("drops an idea that already has a score row (docs/adr/0090 section 14)", async () => {
    const owner = await newUser("already-scored");
    const repository = new ForexIdeasRepository(getDb(), owner);

    const stored = await repository.storeIfNew(await buildFixtureIdea());
    if (stored.status !== "stored") throw new Error("test setup: expected stored");
    await repository.writeScore(
      stored.idea.id,
      { kind: "unscorable", reason: "expired" },
      "test-engine",
    );

    const loaded = await loadForexResearchFacts(owner, [stored.idea.id]);
    expect(ideasOf(loaded.facts)).toEqual([]);
    expect(loaded.ideaIds).toEqual([]);
  });
});
