import { readFileSync } from "node:fs";
import path from "node:path";

import { strToU8, zipSync } from "fflate";
import { afterEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";

import { getDb, type Database } from "@/db/client";
import { deleteTestUser } from "@/db/test/cleanup";
import { paperPortfolio, realLedger, realPortfolio } from "@/db/test/portfolio";
import type { UserScopedRepository } from "@/lib/user-scoped-repository";
import { accessLog } from "@/modules/audit/schema";
import type { CurrentUser } from "@/modules/auth";
import { user } from "@/modules/auth/schema";

import { PortfolioRepository, type NewFill } from "./portfolio-repository";
import { fillImportLinks } from "./schema";

let currentUser: CurrentUser | null = null;

vi.mock("@/modules/auth", async () => {
  const actual = await vi.importActual<typeof import("@/modules/auth")>("@/modules/auth");
  return {
    ...actual,
    forCurrentUser: <T extends UserScopedRepository>(
      db: Database,
      Repository: new (db: Database, user: CurrentUser) => T,
    ): Promise<T> => {
      if (!currentUser) {
        return Promise.reject(new actual.UnauthenticatedError());
      }
      return Promise.resolve(new Repository(db, currentUser));
    },
    requireUser: (): Promise<CurrentUser> => {
      if (!currentUser) {
        return Promise.reject(new actual.UnauthenticatedError());
      }
      return Promise.resolve(currentUser);
    },
  };
});

vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));

const { deleteFillAction, groupFillsAction, importFillsAction } =
  await import("./portfolio-actions");

const createdEmails: string[] = [];

afterEach(async () => {
  currentUser = null;
  for (const email of createdEmails.splice(0)) {
    await deleteTestUser(getDb(), email);
  }
});

async function signIn(label: string): Promise<CurrentUser> {
  const email = `fetha-import-repeats-${label}-${crypto.randomUUID()}@example.com`;
  createdEmails.push(email);
  const [row] = await getDb()
    .insert(user)
    .values({
      id: crypto.randomUUID(),
      name: "Test User",
      email,
      emailVerified: true,
      termsVersion: "2026-09-09",
      termsAcceptedAt: new Date(),
    })
    .returning();
  if (!row) {
    throw new Error("failed to insert test user");
  }
  currentUser = row;
  return row;
}

function fixture(): File {
  return new File(
    [readFileSync(path.join(import.meta.dirname, "b3-import", "fixtures", "negociacao.xlsx"))],
    "negociacao.xlsx",
  );
}

// Stock purchases of PETR4 on 15/09/2026, as B3's "Negociação" sheet lists them.
function sheetOfPurchases(...purchases: readonly [quantity: number, price: number][]): File {
  const header = [
    "Data do Negocio",
    "Tipo de Movimentacao",
    "Mercado",
    "Instituicao",
    "Codigo de Negociacao",
    "Quantidade",
    "Preco",
  ];
  const textCell = (value: string) => `<c t="inlineStr"><is><t>${value}</t></is></c>`;
  const rows = [
    header.map(textCell).join(""),
    ...purchases.map(
      ([quantity, price]) =>
        ["15/09/2026", "Compra", "Mercado a Vista", "XP", "PETR4"].map(textCell).join("") +
        `<c><v>${String(quantity)}</v></c><c><v>${String(price)}</v></c>`,
    ),
  ];
  const bytes = zipSync({
    "xl/workbook.xml": strToU8(
      '<workbook><sheets><sheet name="a" r:id="rId1"/></sheets></workbook>',
    ),
    "xl/_rels/workbook.xml.rels": strToU8(
      '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
    ),
    "xl/worksheets/sheet1.xml": strToU8(
      `<worksheet><sheetData>${rows.map((row) => `<row>${row}</row>`).join("")}</sheetData></worksheet>`,
    ),
  });
  return new File([new Uint8Array(bytes)], "negociacao.xlsx");
}

function purchase(quantity: number, overrides: Partial<NewFill> = {}): NewFill {
  return {
    ticker: tickerSchema.parse("PETR4"),
    assetClass: "stock",
    side: "buy",
    quantity,
    price: decimalStringSchema.parse("30.5"),
    session: sessionDateSchema.parse("2026-09-15"),
    costsCentavos: 490,
    expiry: null,
    source: "manual",
    importKey: null,
    ...overrides,
  };
}

async function type(owner: CurrentUser, ...typed: NewFill[]): Promise<string[]> {
  return (await (await realLedger(getDb(), owner)).insertFills(typed)).ids;
}

interface Answers {
  basis?: string;
  different?: readonly string[];
  restore?: readonly string[];
}

function importFile(file: File, { basis, different, restore }: Answers = {}) {
  const form = new FormData();
  form.set("file", file);
  if (basis) form.set("basis", basis);
  if (different) form.set("different", JSON.stringify(different));
  if (restore) form.set("restore", JSON.stringify(restore));
  return importFillsAction(form);
}

async function review(file: File, answers: Answers = {}) {
  const result = await importFile(file, answers);
  if (result.status !== "review") throw new Error(`expected a review, got ${result.status}`);
  return result;
}

async function imported(file: File, answers: Answers = {}) {
  const result = await importFile(file, answers);
  if (result.status !== "ok") throw new Error(`expected an import, got ${result.status}`);
  return result;
}

async function petr4(owner: CurrentUser) {
  const all = await (await realLedger(getDb(), owner)).listFills();
  return all.filter((fill) => fill.ticker === "PETR4" && fill.session === "2026-09-15");
}

async function removeFill(owner: CurrentUser, id: string) {
  const portfolioId = (await realPortfolio(getDb(), owner)).id;
  return deleteFillAction({ portfolioId, id });
}

function portfolioReads(owner: CurrentUser) {
  return getDb()
    .select({ id: accessLog.id })
    .from(accessLog)
    .where(and(eq(accessLog.userId, owner.id), eq(accessLog.event, "portfolio_read")));
}

function links(owner: CurrentUser) {
  return getDb().select().from(fillImportLinks).where(eq(fillImportLinks.userId, owner.id));
}

describe("importing a trade already typed by hand", () => {
  it("asks first, keeps the typed fill once confirmed and asks nothing the next time", async () => {
    const owner = await signIn("same");
    const [typedId] = await type(owner, purchase(100));

    const asked = await review(fixture());
    expect(asked.changed).toBe(false);
    expect(asked.repeats).toMatchObject([
      {
        fills: [{ quantity: 100, price: "30.500000", costsCentavos: 490, date: "2026-09-15" }],
        rows: [{ quantity: 100, price: "30.5" }],
      },
    ]);
    expect(await petr4(owner)).toHaveLength(1);
    expect(await (await realLedger(getDb(), owner)).listFills()).toHaveLength(1);

    expect(await imported(fixture(), { basis: asked.basis })).toMatchObject({
      inserted: 5,
      matched: 1,
      alreadyImported: 0,
      deleted: [],
    });
    expect(await petr4(owner)).toMatchObject([
      { id: typedId, source: "manual", costsCentavos: 490, price: "30.500000" },
    ]);

    expect(await imported(fixture())).toMatchObject({
      inserted: 0,
      matched: 0,
      alreadyImported: 6,
    });
  });

  it("keeps both when the user says they are two trades, and asks nothing the next time", async () => {
    const owner = await signIn("different");
    await type(owner, purchase(100));
    const asked = await review(fixture());

    expect(
      await imported(fixture(), {
        basis: asked.basis,
        different: asked.repeats.map((repeat) => repeat.id),
      }),
    ).toMatchObject({ inserted: 6, matched: 0 });
    expect(await petr4(owner)).toHaveLength(2);
    expect(await imported(fixture())).toMatchObject({ inserted: 0, alreadyImported: 6 });
  });

  it("flags one typed fill the broker split into rows", async () => {
    const owner = await signIn("split-rows");
    await type(owner, purchase(100));
    const file = sheetOfPurchases([60, 30.5], [40, 30.52]);

    const asked = await review(file);
    expect(asked.repeats[0]?.rows).toHaveLength(2);
    expect(await imported(file, { basis: asked.basis })).toMatchObject({
      inserted: 0,
      matched: 2,
    });
    expect(await petr4(owner)).toHaveLength(1);
    expect(await imported(file)).toMatchObject({ inserted: 0, alreadyImported: 2 });
  });

  it("flags fills typed in parts that B3 consolidated into one row", async () => {
    const owner = await signIn("split-fills");
    await type(owner, purchase(60), purchase(40));
    const file = sheetOfPurchases([100, 30.5]);

    const asked = await review(file);
    expect(asked.repeats[0]?.fills).toHaveLength(2);
    expect(await imported(file, { basis: asked.basis })).toMatchObject({
      inserted: 0,
      matched: 1,
    });
    expect(await petr4(owner)).toHaveLength(2);
    expect(await links(owner)).toHaveLength(2);
  });

  it("links a typed fill that already belongs to an operation", async () => {
    const owner = await signIn("grouped");
    const ids = await type(owner, purchase(100));
    const portfolioId = (await realPortfolio(getDb(), owner)).id;
    expect(await groupFillsAction({ portfolioId, fillIds: ids, operationId: null })).toEqual({
      status: "ok",
    });

    const asked = await review(fixture());
    expect(await imported(fixture(), { basis: asked.basis })).toMatchObject({ matched: 1 });
    expect(await petr4(owner)).toMatchObject([
      { id: ids[0], operationId: expect.any(String) as unknown },
    ]);
  });

  it("asks again, saying the list changed, when the portfolio changed meanwhile", async () => {
    const owner = await signIn("stale");
    await type(owner, purchase(100));
    const first = await review(fixture());
    const [second] = await type(
      owner,
      purchase(100, { costsCentavos: 0, price: decimalStringSchema.parse("30.49") }),
    );
    await removeFill(owner, (await petr4(owner)).find((fill) => fill.id !== second)?.id ?? "");

    const again = await review(fixture(), { basis: first.basis });
    expect(again.changed).toBe(true);
    expect(again.basis).not.toBe(first.basis);
    expect(await petr4(owner)).toHaveLength(1);
  });

  it("imports when the fill the review was about is gone", async () => {
    const owner = await signIn("stale-gone");
    const [typedId = ""] = await type(owner, purchase(100));
    const asked = await review(fixture());
    await removeFill(owner, typedId);

    expect(
      await imported(fixture(), {
        basis: asked.basis,
        different: asked.repeats.map((repeat) => repeat.id),
      }),
    ).toMatchObject({ inserted: 6 });
  });

  it("refuses malformed answers and answers about repeats that do not exist", async () => {
    const owner = await signIn("malformed");
    await type(owner, purchase(100));
    const asked = await review(fixture());
    const unknown = "0".repeat(64);

    const form = new FormData();
    form.set("file", fixture());
    form.set("different", "not json");
    expect(await importFillsAction(form)).toEqual({ status: "error", error: "invalid_input" });
    expect(await importFile(fixture(), { basis: "short" })).toEqual({
      status: "error",
      error: "invalid_input",
    });
    expect(await importFile(fixture(), { basis: asked.basis, different: [unknown] })).toEqual({
      status: "error",
      error: "invalid_input",
    });
    expect(await petr4(owner)).toHaveLength(1);
  });

  it("never takes a settlement or a paper fill for the same trade", async () => {
    const owner = await signIn("not-candidates");
    await type(owner, purchase(100, { source: "settlement" }));
    const paper = await paperPortfolio(getDb(), owner);
    await new PortfolioRepository(getDb(), owner, paper).insertFills([
      purchase(100, { source: "paper" }),
      purchase(100),
    ]);

    expect(await imported(fixture())).toMatchObject({ inserted: 6, matched: 0 });
    expect(await links(owner)).toEqual([]);
  });
});

describe("the access log of an import", () => {
  it("records the review, which shows stored fills, and not the import itself", async () => {
    const owner = await signIn("access-log");
    await type(owner, purchase(100));
    expect(await portfolioReads(owner)).toHaveLength(0);

    const asked = await review(fixture());
    expect(await portfolioReads(owner)).toHaveLength(1);

    await imported(fixture(), { basis: asked.basis });
    expect(await portfolioReads(owner)).toHaveLength(1);
  });
});

describe("importing after deleting a fill", () => {
  it("leaves a deleted imported fill out, lists it and brings it back once when asked", async () => {
    const owner = await signIn("deleted");
    await imported(fixture());
    const [fill] = await petr4(owner);
    expect(await removeFill(owner, fill?.id ?? "")).toEqual({ status: "ok" });

    const again = await imported(fixture());
    expect(again).toMatchObject({ inserted: 0, alreadyImported: 5 });
    expect(again.deleted).toMatchObject([
      { date: "2026-09-15", side: "buy", ticker: "PETR4", quantity: 100, price: "30.5" },
    ]);
    expect(await petr4(owner)).toEqual([]);

    const restore = again.deleted.map((row) => row.importKey);
    expect(await imported(fixture(), { restore })).toMatchObject({ inserted: 1, deleted: [] });
    expect(await imported(fixture(), { restore })).toMatchObject({ inserted: 0, deleted: [] });
    expect(await petr4(owner)).toHaveLength(1);
    expect(await links(owner)).toEqual([]);
  });

  it("leaves the rows of a deleted linked typed fill as deleted", async () => {
    const owner = await signIn("deleted-linked");
    const [typedId = ""] = await type(owner, purchase(100));
    const file = sheetOfPurchases([60, 30.5], [40, 30.52]);
    await imported(file, { basis: (await review(file)).basis });

    expect(await removeFill(owner, typedId)).toEqual({ status: "ok" });
    const again = await imported(file);
    expect(again).toMatchObject({ inserted: 0 });
    expect(again.deleted).toHaveLength(2);
    expect((await links(owner)).map((link) => link.fillId)).toEqual([null, null]);
  });

  it("asks about a restored row that looks like a fill typed since", async () => {
    const owner = await signIn("restore-repeat");
    await imported(fixture());
    const [fill] = await petr4(owner);
    await removeFill(owner, fill?.id ?? "");
    const restore = (await imported(fixture())).deleted.map((row) => row.importKey);
    await type(owner, purchase(100));

    const asked = await review(fixture(), { restore });
    expect(await imported(fixture(), { restore, basis: asked.basis })).toMatchObject({
      inserted: 0,
      matched: 1,
      deleted: [],
    });
    expect(await petr4(owner)).toHaveLength(1);
  });

  it("keeps a row linked while another typed fill still stands for it", async () => {
    const owner = await signIn("partly-deleted");
    const [first = ""] = await type(owner, purchase(60), purchase(40));
    const file = sheetOfPurchases([100, 30.5]);
    await imported(file, { basis: (await review(file)).basis });

    await removeFill(owner, first);
    expect(await imported(file)).toMatchObject({ inserted: 0, alreadyImported: 1, deleted: [] });
  });

  it("leaves nothing behind for a typed fill no row stands for", async () => {
    const owner = await signIn("plain-delete");
    const [typedId = ""] = await type(owner, purchase(100));
    expect(await removeFill(owner, typedId)).toEqual({ status: "ok" });
    expect(await links(owner)).toEqual([]);
  });
});

describe("tenant isolation of the import", () => {
  it("never reads or removes another user's fills, keys or links", async () => {
    const userA = await signIn("a");
    await imported(fixture());
    const ledger = await (await realLedger(getDb(), userA)).listFills();
    const [aFill] = await petr4(userA);
    await removeFill(userA, aFill?.id ?? "");
    const aKey = (await links(userA))[0]?.importKey ?? "";
    expect(ledger).toHaveLength(6);

    const userB = await signIn("b");
    const [typedB = ""] = await type(userB, purchase(100));
    await type(userB, purchase(100, { source: "b3_import", importKey: aKey }));
    await getDb()
      .insert(fillImportLinks)
      .values([
        { userId: userB.id, importKey: aKey, fillId: typedB },
        { userId: userB.id, importKey: "b".repeat(64), fillId: null },
      ]);
    const beforeB = await links(userB);

    currentUser = userA;
    const restored = await imported(fixture(), { restore: [aKey] });
    expect(restored).toMatchObject({ inserted: 1, matched: 0, deleted: [] });
    const portfolioId = (await realPortfolio(getDb(), userA)).id;
    expect(await deleteFillAction({ portfolioId, id: typedB })).toEqual({
      status: "error",
      error: "not_found",
    });
    expect(await links(userB)).toEqual(beforeB);
    expect(await petr4(userB)).toHaveLength(2);
  });

  it("imports for user A every row user B already imported", async () => {
    await signIn("first-importer");
    expect(await imported(fixture())).toMatchObject({ inserted: 6 });

    await signIn("second-importer");
    expect(await imported(fixture())).toMatchObject({ inserted: 6, alreadyImported: 0 });
  });

  it("remembers user A's deleted row although user B holds a link for its key", async () => {
    const userB = await signIn("holder");
    await type(userB, purchase(100));
    await imported(fixture(), { basis: (await review(fixture())).basis });
    const [bLink] = await links(userB);

    const userA = await signIn("deleter");
    await imported(fixture());
    const [aFill] = await petr4(userA);
    expect(await removeFill(userA, aFill?.id ?? "")).toEqual({ status: "ok" });

    const again = await imported(fixture());
    expect(again).toMatchObject({ inserted: 0 });
    expect(again.deleted.map((row) => row.importKey)).toEqual([bLink?.importKey]);
  });

  it("does not let user B's typed fill or keys affect user A's import", async () => {
    const userB = await signIn("other");
    const [typedB = ""] = await type(userB, purchase(100));
    const file = sheetOfPurchases([100, 30.5]);
    await imported(file, { basis: (await review(file)).basis });
    await removeFill(userB, typedB);

    const userA = await signIn("mine");
    expect(await imported(file)).toMatchObject({ inserted: 1, matched: 0, deleted: [] });
    expect(await petr4(userA)).toHaveLength(1);
  });
});
