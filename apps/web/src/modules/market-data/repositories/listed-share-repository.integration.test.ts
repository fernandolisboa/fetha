import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import { getDb } from "@/db/client";
import { listedShares } from "../schema";

import {
  allListedShares,
  hasListedShares,
  newestListedShareSession,
  upsertListedShares,
} from "./listed-share-repository";

async function cleanup(): Promise<void> {
  await getDb().delete(listedShares);
}

beforeEach(cleanup);
afterEach(cleanup);

describe("newestListedShareSession", () => {
  it("is the newest session any count carries, or null on an empty table", async () => {
    const db = getDb();
    expect(await newestListedShareSession(db)).toBeNull();
    await upsertListedShares(db, [
      { ticker: "ZZZA3", shareClass: "on", shares: "1000", session: "2026-11-12" },
      { ticker: "ZZZB3", shareClass: "on", shares: "1000", session: "2026-12-03" },
    ]);
    expect(await newestListedShareSession(db)).toBe("2026-12-03");
  });
});

describe("upsertListedShares", () => {
  it("replaces a count only from the same or a newer session, and keeps tickers a newer file omits", async () => {
    const db = getDb();
    expect(await hasListedShares(db)).toBe(false);
    await upsertListedShares(db, [
      { ticker: "ZZZA3", shareClass: "on", shares: "1000", session: "2026-11-12" },
      { ticker: "ZZZA4", shareClass: "pn", shares: "500", session: "2026-11-12" },
    ]);
    expect(await hasListedShares(db)).toBe(true);

    const older = await upsertListedShares(db, [
      { ticker: "ZZZA3", shareClass: "on", shares: "1", session: "2026-11-11" },
    ]);
    const sameSession = await upsertListedShares(db, [
      { ticker: "ZZZA4", shareClass: "pn", shares: "600", session: "2026-11-12" },
    ]);
    const newer = await upsertListedShares(db, [
      { ticker: "ZZZA3", shareClass: "on", shares: "2000", session: "2026-12-03" },
      { ticker: "ZZZB11", shareClass: "unit", shares: "300", session: "2026-12-03" },
    ]);

    expect([older, sameSession, newer]).toEqual([0, 1, 2]);
    expect(await allListedShares(db)).toEqual([
      { ticker: "ZZZA3", shareClass: "on", shares: "2000", session: "2026-12-03" },
      { ticker: "ZZZA4", shareClass: "pn", shares: "600", session: "2026-11-12" },
      { ticker: "ZZZB11", shareClass: "unit", shares: "300", session: "2026-12-03" },
    ]);
  });

  it("keeps the last row of a ticker a file lists twice", async () => {
    const db = getDb();

    const written = await upsertListedShares(db, [
      { ticker: "ZZZA3", shareClass: "on", shares: "1", session: "2026-11-12" },
      { ticker: "ZZZA3", shareClass: "on", shares: "2", session: "2026-11-12" },
    ]);

    expect(written).toBe(1);
    expect((await allListedShares(db)).map((row) => row.shares)).toEqual(["2"]);
  });

  it("refuses a share class or count the table does not allow", async () => {
    const db = getDb();
    await expect(
      db.insert(listedShares).values({
        ticker: "ZZZA3",
        shareClass: "on",
        shares: "0",
        session: "2026-11-12",
      }),
    ).rejects.toThrow();
    await expect(
      db.execute(
        sql`insert into listed_shares (ticker, share_class, shares, session) values ('ZZZA3', 'pna', 1, '2026-11-12')`,
      ),
    ).rejects.toThrow();
  });
});
