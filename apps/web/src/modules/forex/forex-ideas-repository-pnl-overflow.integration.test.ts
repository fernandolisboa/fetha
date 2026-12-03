import { afterEach, describe, expect, it } from "vitest";
import type { ForexSimulatedOperation } from "@fetha/engine";

import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";

import { buildFixtureIdea } from "./forex-idea-test-support";
import { ForexIdeasRepository } from "./forex-ideas-repository";
import { forexIdeaScores } from "./schema";

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-idea-record-pnl-overflow-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Pnl Overflow Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

// A pnl above the 32-bit int range (docs/adr/0090 section 9): `record()`'s SQL aggregates must
// hold it, not overflow `::int`.
describe("ForexIdeasRepository.record with a pnl beyond int32 range", () => {
  it("sums and averages a pnl_minor of 3e9 without overflow", async () => {
    const db = getDb();
    const owner = await newUser("overflow");
    const ideasRepository = new ForexIdeasRepository(db, owner);

    const fixture = await buildFixtureIdea();
    const stored = await ideasRepository.storeIfNew(fixture);
    if (stored.status !== "stored") throw new Error("expected stored");

    const bigPnl = 3_000_000_000;
    await db.insert(forexIdeaScores).values({
      ideaId: stored.idea.id,
      userId: owner.id,
      engineVersion: "test-engine",
      outcome: "closed",
      closeReason: "stop",
      operation: {
        id: "fixture-operation",
        side: "buy",
        units: 1,
        lots: "0.00001",
        signalAt: fixture.signalAt,
        openedAt: fixture.signalAt,
        entryReference: "1.0",
        entry: "1.0",
        stop: "0.99",
        target: null,
        risk: { currency: "USD", minorUnits: bigPnl },
        limitedBy: "risk",
        closedAt: fixture.signalAt,
        exitReference: "0.99",
        exit: "0.99",
        closeReason: "stop",
        pricePnl: { currency: "USD", minorUnits: bigPnl },
        swap: null,
        spread: { currency: "USD", minorUnits: 0 },
        slippage: { currency: "USD", minorUnits: 0 },
        pnl: { currency: "USD", minorUnits: bigPnl },
      } as unknown as ForexSimulatedOperation,
      pnlMinor: bigPnl,
      riskMinor: bigPnl,
      currency: "USD",
    });

    const [record] = await ideasRepository.record();
    expect(record?.pnlMinorSum).toBe(bigPnl);
    expect(record?.pnlMinorAverage).toBe(bigPnl);
  });
});
