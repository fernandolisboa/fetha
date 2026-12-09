import { readFileSync } from "node:fs";
import path from "node:path";

import { afterEach, describe, expect, it } from "vitest";

import { realPortfolio } from "@/db/test/portfolio";
import { getDb } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { user } from "@/modules/auth/schema";
import type { CurrentUser } from "@/modules/auth";

import { CashEntriesRepository } from "../cash-entries-repository";
import { parseMovementRows } from "./parse-movement";
import { readFirstSheet } from "./read-xlsx";

const createdEmails: string[] = [];

afterEach(async () => {
  for (const email of createdEmails.splice(0)) await deleteTestUser(getDb(), email);
});

async function newUser(label: string): Promise<CurrentUser> {
  const email = `fetha-movement-import-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Movement Import Test",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) throw new Error("failed to insert test user");
  return row;
}

describe("Movimentação import, end to end", () => {
  it("imports the fixture's three credited kinds once; re-importing inserts nothing", async () => {
    const db = getDb();
    const owner = await newUser("fixture");
    const fixture = new Uint8Array(
      readFileSync(path.join(import.meta.dirname, "fixtures", "movimentacao.xlsx")),
    );
    const sheet = readFirstSheet(fixture);
    if (!sheet.ok) throw new Error("fixture did not read as xlsx");
    const parsed = parseMovementRows(sheet.rows);
    if (!parsed.ok) throw new Error("fixture did not parse");

    const repository = new CashEntriesRepository(db, owner, await realPortfolio(db, owner));
    const first = await repository.insertMany(parsed.entries);
    expect(first.inserted).toBe(3);

    const second = await repository.insertMany(parsed.entries);
    expect(second.inserted).toBe(0);

    const stored = await repository.list();
    expect(stored.map((row) => row.kind).sort()).toEqual(["dividend", "income", "jcp"]);
  });
});
