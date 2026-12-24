import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";

import { getDb, type Database } from "@/db/client";
import { postgresErrorOf } from "@/db/pg-error";

import { withSourceLock } from "./advisory-lock";

async function lockTimeoutOf(db: Database): Promise<string> {
  const { rows } = await db.execute<{ lock_timeout: string }>(sql`show lock_timeout`);
  return rows[0]?.lock_timeout ?? "";
}

describe("withSourceLock", () => {
  it("stops waiting for a held lock after the limit, with SQLSTATE 55P03 (#500)", async () => {
    const db = getDb();
    let ran = false;

    const error = await withSourceLock(db, "iv_index", () =>
      withSourceLock(
        db,
        "iv_index",
        () => {
          ran = true;
          return Promise.resolve();
        },
        100,
      ).then(
        () => null,
        (failure: unknown) => failure,
      ),
    );

    expect(postgresErrorOf(error)?.code).toBe("55P03");
    expect(ran).toBe(false);
  }, 10_000);

  it("does not let the limit govern the statements run under the lock (#500)", async () => {
    const db = getDb();
    const unlimited = await lockTimeoutOf(db);

    const inside = await withSourceLock(db, "iv_index", lockTimeoutOf, 1_234);

    expect(inside).toBe(unlimited);
  });
});
