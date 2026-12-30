import fc from "fast-check";
import { describe, expect, it } from "vitest";
import type { DecimalString } from "@fetha/contracts";

import { findRepeats, type RepeatRow, type RepeatTypedFill } from "./import-repeats";

interface Trade {
  quantity: number;
  price?: string;
  ticker?: string;
  side?: "buy" | "sell";
  session?: string;
}

function trade({ quantity, price = "30", ticker = "PETR4", side = "buy", session }: Trade) {
  return {
    quantity,
    price: price as DecimalString,
    ticker,
    side,
    session: session ?? "2026-09-15",
  };
}

const row = (importKey: string, spec: Trade): RepeatRow => ({ importKey, ...trade(spec) });
const typed = (id: string, spec: Trade): RepeatTypedFill => ({ id, ...trade(spec) });

describe("findRepeats", () => {
  it("pairs a row with the typed fill of the same session, ticker, side and quantity", () => {
    expect(findRepeats([row("k1", { quantity: 100 })], [typed("f1", { quantity: 100 })])).toEqual([
      { id: "k1", fillIds: ["f1"], rowKeys: ["k1"] },
    ]);
  });

  it("finds nothing when the session, ticker or side differ", () => {
    const rows = [row("k1", { quantity: 100 })];
    for (const other of [
      { session: "2026-09-16" },
      { ticker: "VALE3" },
      { side: "sell" as const },
    ]) {
      expect(findRepeats(rows, [typed("f1", { quantity: 100, ...other })])).toEqual([]);
    }
  });

  it("treats a different price as a repeat, taking the closest one first", () => {
    const rows = [
      row("far", { quantity: 100, price: "31.00" }),
      row("near", { quantity: 100, price: "30.51" }),
    ];
    expect(findRepeats(rows, [typed("f1", { quantity: 100, price: "30.50" })])).toEqual([
      { id: "near", fillIds: ["f1"], rowKeys: ["near"] },
    ]);
  });

  it("uses each row and each fill once", () => {
    const rows = [row("k1", { quantity: 100 }), row("k2", { quantity: 100 })];
    expect(findRepeats(rows, [typed("f1", { quantity: 100 })])).toEqual([
      { id: "k1", fillIds: ["f1"], rowKeys: ["k1"] },
    ]);
  });

  it("flags a typed fill the broker split into several rows", () => {
    const rows = [
      row("a", { quantity: 60, price: "30.50" }),
      row("b", { quantity: 40, price: "30.52" }),
    ];
    expect(findRepeats(rows, [typed("f1", { quantity: 100 })])).toEqual([
      { id: "a", fillIds: ["f1"], rowKeys: ["a", "b"] },
    ]);
  });

  it("flags fills typed in parts that B3 consolidated into one row", () => {
    const fills = [typed("f1", { quantity: 60 }), typed("f2", { quantity: 40 })];
    expect(findRepeats([row("k", { quantity: 100 })], fills)).toEqual([
      { id: "k", fillIds: ["f1", "f2"], rowKeys: ["k"] },
    ]);
  });

  it("prefers the rows closest in price among several sets with the same sum", () => {
    const rows = [
      row("a", { quantity: 50, price: "35" }),
      row("b", { quantity: 50, price: "30" }),
      row("c", { quantity: 50, price: "30.01" }),
    ];
    expect(findRepeats(rows, [typed("f1", { quantity: 100, price: "30" })])).toEqual([
      { id: "b", fillIds: ["f1"], rowKeys: ["b", "c"] },
    ]);
  });

  it("matches whole quantities before looking for sets", () => {
    const rows = [
      row("a", { quantity: 60 }),
      row("b", { quantity: 40 }),
      row("c", { quantity: 100 }),
    ];
    expect(findRepeats(rows, [typed("f1", { quantity: 100 })])).toEqual([
      { id: "c", fillIds: ["f1"], rowKeys: ["c"] },
    ]);
  });

  it("flags the split at the typed price over a whole row priced far from it", () => {
    const rows = [
      row("a", { quantity: 60, price: "30.50" }),
      row("b", { quantity: 40, price: "30.50" }),
      row("c", { quantity: 100, price: "35.00" }),
    ];
    expect(findRepeats(rows, [typed("f1", { quantity: 100, price: "30.50" })])).toEqual([
      { id: "a", fillIds: ["f1"], rowKeys: ["a", "b"] },
    ]);
  });

  it("keeps the whole row when its amount is closer than the set's", () => {
    const rows = [
      row("a", { quantity: 100, price: "30.52" }),
      row("b", { quantity: 60, price: "28" }),
      row("c", { quantity: 40, price: "29" }),
    ];
    expect(findRepeats(rows, [typed("f1", { quantity: 100, price: "30.50" })])).toEqual([
      { id: "a", fillIds: ["f1"], rowKeys: ["a"] },
    ]);
  });

  it("gives a tie to the whole row", () => {
    const rows = [
      row("a", { quantity: 60, price: "31" }),
      row("b", { quantity: 40, price: "31" }),
      row("c", { quantity: 100, price: "29" }),
    ];
    expect(findRepeats(rows, [typed("f1", { quantity: 100, price: "30" })])).toEqual([
      { id: "c", fillIds: ["f1"], rowKeys: ["c"] },
    ]);
  });

  it("flags fills typed in parts over a single fill priced far from the row", () => {
    const fills = [
      typed("f1", { quantity: 100, price: "35" }),
      typed("f2", { quantity: 60, price: "30.50" }),
      typed("f3", { quantity: 40, price: "30.50" }),
    ];
    expect(findRepeats([row("k", { quantity: 100, price: "30.50" })], fills)).toEqual([
      { id: "k", fillIds: ["f2", "f3"], rowKeys: ["k"] },
    ]);
  });

  it("still pairs the whole row a split displaced with another typed fill", () => {
    const rows = [
      row("k1", { quantity: 60, price: "30.50" }),
      row("k2", { quantity: 40, price: "30.50" }),
      row("k3", { quantity: 100, price: "30.55" }),
    ];
    const fills = [
      typed("f1", { quantity: 100, price: "30.51" }),
      typed("f2", { quantity: 100, price: "30.60" }),
    ];
    expect(findRepeats(rows, fills)).toEqual([
      { id: "k1", fillIds: ["f1"], rowKeys: ["k1", "k2"] },
      { id: "k3", fillIds: ["f2"], rowKeys: ["k3"] },
    ]);
  });

  it("still pairs the typed fill a set of typed parts displaced with another row", () => {
    const rows = [
      row("k1", { quantity: 100, price: "30.51" }),
      row("k2", { quantity: 100, price: "30.60" }),
    ];
    const fills = [
      typed("f1", { quantity: 60, price: "30.50" }),
      typed("f2", { quantity: 40, price: "30.50" }),
      typed("f3", { quantity: 100, price: "30.55" }),
    ];
    expect(findRepeats(rows, fills)).toEqual([
      { id: "k1", fillIds: ["f1", "f2"], rowKeys: ["k1"] },
      { id: "k2", fillIds: ["f3"], rowKeys: ["k2"] },
    ]);
  });

  it("finds nothing when no set of rows adds up", () => {
    const rows = [row("a", { quantity: 60 }), row("b", { quantity: 30 })];
    expect(findRepeats(rows, [typed("f1", { quantity: 100 })])).toEqual([]);
  });

  it("finishes on a file of 20,000 rows and still sees a fill that all of them add up to", () => {
    const rows = Array.from({ length: 20_000 }, (_, index) =>
      row(`k${String(index)}`, { quantity: 1_000 }),
    );
    const fills = [
      ...Array.from({ length: 200 }, (_, index) =>
        typed(`n${String(index)}`, { quantity: 1_000_001 }),
      ),
      typed("all", { quantity: 20_000_000 }),
    ];
    const started = performance.now();
    const repeats = findRepeats(rows, fills);
    expect(performance.now() - started).toBeLessThan(5_000);
    expect(repeats).toHaveLength(1);
    expect(repeats[0]?.fillIds).toEqual(["all"]);
    expect(repeats[0]?.rowKeys).toHaveLength(20_000);
  });

  it("finishes on 20,000 rows against thousands of typed fills of the same quantity", () => {
    const rows = Array.from({ length: 20_000 }, (_, index) =>
      row(`k${String(index)}`, { quantity: 100 }),
    );
    const fills = Array.from({ length: 5_000 }, (_, index) =>
      typed(`f${String(index)}`, { quantity: 100 }),
    );
    const started = performance.now();
    expect(findRepeats(rows, fills)).toHaveLength(5_000);
    expect(performance.now() - started).toBeLessThan(5_000);
  });
});

const tradeArbitrary = fc.record({
  quantity: fc.integer({ min: 1, max: 8 }),
  price: fc.constantFrom("29.5", "30", "30.5"),
  ticker: fc.constantFrom("PETR4", "VALE3"),
  side: fc.constantFrom("buy" as const, "sell" as const),
  session: fc.constantFrom("2026-09-15", "2026-09-16"),
});

const rowsArbitrary = fc
  .array(tradeArbitrary, { maxLength: 14 })
  .map((specs) => specs.map((spec, index) => row(`k${String(index)}`, spec)));
const fillsArbitrary = fc
  .array(tradeArbitrary, { maxLength: 14 })
  .map((specs) => specs.map((spec, index) => typed(`f${String(index)}`, spec)));

describe("findRepeats properties", () => {
  it("never uses a row or a fill twice, and both sides of a repeat are the same trade", () => {
    fc.assert(
      fc.property(rowsArbitrary, fillsArbitrary, (rows, fills) => {
        const repeats = findRepeats(rows, fills);
        const rowKeys = repeats.flatMap((repeat) => repeat.rowKeys);
        const fillIds = repeats.flatMap((repeat) => repeat.fillIds);
        expect(new Set(rowKeys).size).toBe(rowKeys.length);
        expect(new Set(fillIds).size).toBe(fillIds.length);
        for (const repeat of repeats) {
          const inFile = rows.filter((entry) => repeat.rowKeys.includes(entry.importKey));
          const inPortfolio = fills.filter((entry) => repeat.fillIds.includes(entry.id));
          const sum = (entries: { quantity: number }[]) =>
            entries.reduce((total, entry) => total + entry.quantity, 0);
          expect(sum(inFile)).toBe(sum(inPortfolio));
          const identities = [...inFile, ...inPortfolio].map((entry) =>
            [entry.session, entry.ticker, entry.side].join(),
          );
          expect(new Set(identities).size).toBe(1);
          expect(Math.min(inFile.length, inPortfolio.length)).toBe(1);
        }
      }),
    );
  });

  it("never leaves out a row and a fill of the same trade and quantity", () => {
    fc.assert(
      fc.property(rowsArbitrary, fillsArbitrary, (rows, fills) => {
        const repeats = findRepeats(rows, fills);
        const rowKeys = new Set(repeats.flatMap((repeat) => repeat.rowKeys));
        const fillIds = new Set(repeats.flatMap((repeat) => repeat.fillIds));
        const identity = (entry: RepeatRow | RepeatTypedFill) =>
          [entry.session, entry.ticker, entry.side, entry.quantity].join();
        const rowsLeft = new Set(
          rows.filter((entry) => !rowKeys.has(entry.importKey)).map(identity),
        );
        for (const fill of fills.filter((entry) => !fillIds.has(entry.id))) {
          expect(rowsLeft).not.toContain(identity(fill));
        }
      }),
      { numRuns: 1_000 },
    );
  });

  it("is not changed by where unrelated rows sit in the file", () => {
    const unrelated = fc
      .array(tradeArbitrary, { maxLength: 6 })
      .map((specs) =>
        specs.map((spec, index) => row(`u${String(index)}`, { ...spec, ticker: "ITUB4" })),
      );
    fc.assert(
      fc.property(
        rowsArbitrary,
        fillsArbitrary,
        unrelated,
        fc.array(fc.nat(20), { maxLength: 6 }),
        (rows, fills, others, positions) => {
          const mixed = [...rows];
          others.forEach((other, index) => {
            mixed.splice((positions[index] ?? 0) % (mixed.length + 1), 0, other);
          });
          const byId = (repeats: ReturnType<typeof findRepeats>) =>
            [...repeats].sort((a, b) => a.id.localeCompare(b.id));
          expect(byId(findRepeats(mixed, fills))).toEqual(byId(findRepeats(rows, fills)));
        },
      ),
    );
  });
});
