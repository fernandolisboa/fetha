import { inArray } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { ingestionRuns, tradingSessions } from "./schema";

import { allGaps, freshness, gaps, latestIngestedSession, latestSession } from "./freshness";

const SESSION = "2026-03-10";
const OTHER_SESSION = "2026-03-09";
// After anything another file leaves behind, so the newest ingested session is this file's.
const [OLDER, INGESTED, CLOSED_TODAY] = ["2099-12-28", "2099-12-29", "2099-12-30"] as const;
const SESSIONS = [SESSION, OTHER_SESSION, OLDER, INGESTED, CLOSED_TODAY];
const SOURCE = "cotahist" as const;

async function cleanup(): Promise<void> {
  const db = getDb();
  await db.delete(ingestionRuns).where(inArray(ingestionRuns.session, SESSIONS));
  await db.delete(tradingSessions).where(inArray(tradingSessions.date, SESSIONS));
}

beforeEach(cleanup);
afterEach(cleanup);

describe("freshness", () => {
  it("reports the last successful run recorded for a source", async () => {
    const db = getDb();
    const finishedAt = new Date("2026-03-10T23:00:00.000Z");
    await db.insert(ingestionRuns).values({
      source: SOURCE,
      session: SESSION,
      status: "succeeded",
      startedAt: new Date("2026-03-10T22:59:00.000Z"),
      finishedAt,
      rowCount: 42,
    });

    const report = await freshness(db);
    const cotahist = report.find((entry) => entry.source === SOURCE);
    expect(cotahist).toMatchObject({ session: SESSION, status: "succeeded" });
    expect(cotahist?.finishedAt?.toISOString()).toBe(finishedAt.toISOString());
  });

  it("only reports the most recent run when several exist for the same source", async () => {
    const db = getDb();
    await db.insert(ingestionRuns).values([
      {
        source: SOURCE,
        session: OTHER_SESSION,
        status: "succeeded",
        startedAt: new Date("2026-03-09T22:00:00.000Z"),
        finishedAt: new Date("2026-03-09T22:05:00.000Z"),
        rowCount: 10,
      },
      {
        source: SOURCE,
        session: SESSION,
        status: "succeeded",
        startedAt: new Date("2026-03-10T22:00:00.000Z"),
        finishedAt: new Date("2026-03-10T22:05:00.000Z"),
        rowCount: 20,
      },
    ]);

    const report = await freshness(db);
    const cotahist = report.filter((entry) => entry.source === SOURCE);
    expect(cotahist).toHaveLength(1);
    expect(cotahist[0]?.session).toBe(SESSION);
  });
});

describe("latestSession", () => {
  it("returns the most recent trading session on or before the given instant", async () => {
    const db = getDb();
    await db.insert(tradingSessions).values({
      date: SESSION,
      open: new Date("2026-03-10T13:00:00.000Z"),
      close: new Date("2026-03-10T20:00:00.000Z"),
    });

    const session = await latestSession(db, new Date("2026-03-10T21:00:00.000Z"));
    expect(session).toBe(SESSION);

    const beforeOpen = await latestSession(db, new Date("2026-03-10T10:00:00.000Z"));
    expect(beforeOpen).not.toBe(SESSION);
  });
});

describe("latestIngestedSession", () => {
  const run = (session: string, status: "succeeded" | "failed", startedAt: string) => ({
    source: SOURCE,
    session,
    status,
    startedAt: new Date(startedAt),
  });

  it("stays on the last succeeded session while a closed one waits for its run", async () => {
    const db = getDb();
    await db.insert(tradingSessions).values(
      [INGESTED, CLOSED_TODAY].map((date) => ({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: new Date(`${date}T20:00:00.000Z`),
      })),
    );
    await db
      .insert(ingestionRuns)
      .values([
        run(INGESTED, "succeeded", "2099-12-29T23:00:00.000Z"),
        run(CLOSED_TODAY, "failed", "2099-12-30T21:00:00.000Z"),
      ]);

    const evening = new Date(`${CLOSED_TODAY}T21:30:00.000Z`);
    await expect(latestSession(db, evening)).resolves.toBe(CLOSED_TODAY);
    await expect(latestIngestedSession(db)).resolves.toBe(INGESTED);
  });

  it("is not lowered by a later run of an older session", async () => {
    const db = getDb();
    await db
      .insert(ingestionRuns)
      .values([
        run(INGESTED, "succeeded", "2099-12-29T23:00:00.000Z"),
        run(OLDER, "succeeded", "2099-12-30T23:00:00.000Z"),
      ]);
    await expect(latestIngestedSession(db)).resolves.toBe(INGESTED);
  });
});

describe("gaps", () => {
  const WINDOW_SESSIONS = Array.from(
    { length: 25 },
    (_, index) => `2098-03-${String(index + 1).padStart(2, "0")}`,
  );
  const at = new Date("2098-03-25T21:00:00.000Z");

  afterEach(async () => {
    await getDb().delete(tradingSessions).where(inArray(tradingSessions.date, WINDOW_SESSIONS));
  });

  it("looks back 20 closed sessions for instruments and 10 for the other sources, in allGaps too", async () => {
    const db = getDb();
    await db.insert(tradingSessions).values(
      WINDOW_SESSIONS.map((date) => ({
        date,
        open: new Date(`${date}T13:00:00.000Z`),
        close: new Date(`${date}T20:00:00.000Z`),
      })),
    );

    await expect(gaps(db, "instruments", at)).resolves.toEqual(WINDOW_SESSIONS.slice(-20));
    await expect(gaps(db, "cotahist", at)).resolves.toEqual(WINDOW_SESSIONS.slice(-10));
    const all = await allGaps(db, at);
    expect(all.instruments).toEqual(WINDOW_SESSIONS.slice(-20));
    expect(all.cotahist).toEqual(WINDOW_SESSIONS.slice(-10));
    expect(all.sgs).toEqual(WINDOW_SESSIONS.slice(-10));
  });
});
