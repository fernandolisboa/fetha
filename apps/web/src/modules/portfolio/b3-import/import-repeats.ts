import { Decimal } from "decimal.js";
import type { DecimalString, SessionDate, Ticker } from "@fetha/contracts";

import type { FillSide } from "../schema";

interface Trade {
  session: SessionDate;
  ticker: Ticker;
  side: FillSide;
  quantity: number;
  price: DecimalString;
}

export interface RepeatRow extends Trade {
  importKey: string;
}

export interface RepeatTypedFill extends Trade {
  id: string;
}

// Rows of the file and hand-typed fills that look like the same trade: one of the two lists
// always holds a single entry, and both add up to the same quantity.
export interface Repeat {
  id: string;
  fillIds: string[];
  rowKeys: string[];
}

interface Entry {
  key: string;
  order: number;
  quantity: number;
  price: Decimal;
}

interface Group {
  rows: Entry[];
  fills: Entry[];
}

interface Budget {
  left: number;
}

interface Match {
  rows: Entry[];
  fills: Entry[];
}

// Elementary steps the whole import may spend looking for matches, counted rather than timed so
// the same input always answers the same: a sheet may hold 20,000 rows, and finding a set with a
// given sum grows with rows times quantity.
const WORK_BUDGET = 5_000_000;

function sortCost(length: number): number {
  return length * Math.ceil(Math.log2(length + 1));
}

function closestTo(price: Decimal, entries: readonly Entry[]): Entry[] {
  return entries
    .map((entry) => ({ entry, distance: entry.price.minus(price).abs() }))
    .sort((a, b) => a.distance.cmp(b.distance) || a.entry.order - b.entry.order)
    .map(({ entry }) => entry);
}

function byPrice(entries: readonly Entry[]): Entry[] {
  return [...entries].sort((a, b) => a.price.cmp(b.price) || a.order - b.order);
}

function byQuantity(entries: readonly Entry[]): Map<number, Entry[]> {
  const buckets = new Map<number, Entry[]>();
  for (const entry of entries) {
    const bucket = buckets.get(entry.quantity);
    if (bucket) bucket.push(entry);
    else buckets.set(entry.quantity, [entry]);
  }
  return buckets;
}

function pairSamePrice(group: Group): [Entry, Entry][] {
  const key = (entry: Entry) => `${String(entry.quantity)}@${entry.price.toString()}`;
  const fills = new Map<string, Entry[]>();
  for (const fill of group.fills) {
    const bucket = fills.get(key(fill));
    if (bucket) bucket.push(fill);
    else fills.set(key(fill), [fill]);
  }
  const taken = new Map<string, number>();
  return group.rows.flatMap((row): [Entry, Entry][] => {
    const index = taken.get(key(row)) ?? 0;
    const fill = fills.get(key(row))?.[index];
    if (!fill) return [];
    taken.set(key(row), index + 1);
    return [[row, fill]];
  });
}

function pairEqualQuantities(group: Group, budget: Budget): [Entry, Entry][] {
  const pairs: [Entry, Entry][] = [];
  const fillsOf = byQuantity(group.fills);
  for (const [quantity, rows] of byQuantity(group.rows)) {
    const fills = fillsOf.get(quantity);
    if (!fills) continue;
    const cost = sortCost(rows.length * fills.length);
    if (cost > budget.left) {
      const sortedFills = byPrice(fills);
      byPrice(rows).forEach((row, index) => {
        const fill = sortedFills[index];
        if (fill) pairs.push([row, fill]);
      });
      continue;
    }
    budget.left -= cost;
    const used = new Set<Entry>();
    rows
      .flatMap((row) =>
        fills.map((fill) => ({ row, fill, distance: row.price.minus(fill.price).abs() })),
      )
      .sort(
        (a, b) =>
          a.distance.cmp(b.distance) || a.row.order - b.row.order || a.fill.order - b.fill.order,
      )
      .forEach(({ row, fill }) => {
        if (used.has(row) || used.has(fill)) return;
        used.add(row).add(fill);
        pairs.push([row, fill]);
      });
  }
  return pairs;
}

// Reachable sums up to the target, the first path to a sum winning; each path only ever extends
// one built from earlier items, so no item is used twice.
function subsetWithSum(items: readonly Entry[], target: number, budget: Budget): Entry[] | null {
  const reached = new Map<number, { item: Entry; previous: number } | null>([[0, null]]);
  const sums = [0];
  for (const item of items) {
    const known = sums.length;
    for (let index = 0; index < known; index += 1) {
      if (budget.left <= 0) return null;
      budget.left -= 1;
      const previous = sums[index] ?? 0;
      const sum = previous + item.quantity;
      if (sum > target || reached.has(sum)) continue;
      reached.set(sum, { item, previous });
      sums.push(sum);
      if (sum === target) {
        const chosen: Entry[] = [];
        for (let step = reached.get(sum); step; step = reached.get(step.previous)) {
          chosen.push(step.item);
        }
        return chosen;
      }
    }
  }
  return null;
}

interface Pool {
  unused: Set<Entry>;
  total: number;
}

function poolOf(entries: readonly Entry[]): Pool {
  const total = entries.reduce((sum, entry) => sum + entry.quantity, 0);
  return { unused: new Set(entries), total };
}

function release(pool: Pool, entry: Entry): void {
  pool.unused.add(entry);
  pool.total += entry.quantity;
}

function take(pool: Pool, entries: readonly Entry[]): void {
  for (const entry of entries) {
    pool.unused.delete(entry);
    pool.total -= entry.quantity;
  }
}

// A set of two or more entries of the pool adding up to the whole's quantity.
function findSet(whole: Entry, pool: Pool, budget: Budget): Entry[] | null {
  if (pool.unused.size < 2 || whole.quantity > pool.total) return null;
  let found: Entry[] | null = null;
  if (budget.left > 0) {
    budget.left -= pool.unused.size;
    const smaller = [...pool.unused].filter((part) => part.quantity < whole.quantity);
    if (sortCost(smaller.length) <= budget.left) {
      budget.left -= sortCost(smaller.length);
      found = subsetWithSum(closestTo(whole.price, smaller), whole.quantity, budget);
    }
  }
  if (!found && pool.total === whole.quantity) found = [...pool.unused];
  return found && found.sort((a, b) => a.order - b.order);
}

function amountGap(whole: Entry, parts: readonly Entry[]): Decimal {
  return parts
    .reduce((sum, part) => sum.plus(part.price.times(part.quantity)), new Decimal(0))
    .minus(whole.price.times(whole.quantity))
    .abs();
}

function matchSets(wholes: Pool, parts: Pool, budget: Budget): { whole: Entry; parts: Entry[] }[] {
  const matches: { whole: Entry; parts: Entry[] }[] = [];
  for (const whole of wholes.unused) {
    const found = findSet(whole, parts, budget);
    if (!found) continue;
    take(parts, found);
    take(wholes, [whole]);
    matches.push({ whole, parts: found });
  }
  return matches;
}

function matchGroup(group: Group, budget: Budget): Match[] {
  const exact = pairSamePrice(group);
  const paired = new Set(exact.flat());
  const rest = {
    rows: group.rows.filter((row) => !paired.has(row)),
    fills: group.fills.filter((fill) => !paired.has(fill)),
  };
  const closest = pairEqualQuantities(rest, budget);
  const pairedByPrice = new Set(closest.flat());
  const rows = poolOf(rest.rows.filter((row) => !pairedByPrice.has(row)));
  const fills = poolOf(rest.fills.filter((fill) => !pairedByPrice.has(fill)));

  const matches: Match[] = exact.map(([row, fill]) => ({ rows: [row], fills: [fill] }));
  // A pair at another price gives way to a set whose amount is closer: a whole row or fill of the
  // same quantity must not hide a split.
  for (const [row, fill] of closest) {
    const gap = amountGap(fill, [row]);
    const rowSet = findSet(fill, rows, budget);
    if (rowSet && amountGap(fill, rowSet).lt(gap)) {
      take(rows, rowSet);
      release(rows, row);
      matches.push({ rows: rowSet, fills: [fill] });
      continue;
    }
    const fillSet = findSet(row, fills, budget);
    if (fillSet && amountGap(row, fillSet).lt(gap)) {
      take(fills, fillSet);
      release(fills, fill);
      matches.push({ rows: [row], fills: fillSet });
      continue;
    }
    matches.push({ rows: [row], fills: [fill] });
  }

  // A released row or fill may be the whole of another one still left.
  for (const [row, fill] of pairEqualQuantities(
    { rows: [...rows.unused], fills: [...fills.unused] },
    budget,
  )) {
    take(rows, [row]);
    take(fills, [fill]);
    matches.push({ rows: [row], fills: [fill] });
  }

  for (const match of matchSets(fills, rows, budget)) {
    matches.push({ rows: match.parts, fills: [match.whole] });
  }
  for (const match of matchSets(rows, fills, budget)) {
    matches.push({ rows: [match.whole], fills: match.parts });
  }
  return matches;
}

function toEntry(key: string, order: number, trade: Trade): Entry {
  return { key, order, quantity: trade.quantity, price: new Decimal(trade.price) };
}

function groupKey(trade: Trade): string {
  return JSON.stringify([trade.session, trade.ticker, trade.side]);
}

export function findRepeats(
  rows: readonly RepeatRow[],
  typedFills: readonly RepeatTypedFill[],
): Repeat[] {
  const groups = new Map<string, Group>();
  rows.forEach((row, order) => {
    const key = groupKey(row);
    const group = groups.get(key) ?? { rows: [], fills: [] };
    group.rows.push(toEntry(row.importKey, order, row));
    groups.set(key, group);
  });
  typedFills.forEach((fill, order) => {
    groups.get(groupKey(fill))?.fills.push(toEntry(fill.id, order, fill));
  });

  const budget = { left: WORK_BUDGET };
  return [...groups.values()]
    .flatMap((group) => (group.fills.length > 0 ? matchGroup(group, budget) : []))
    .sort((a, b) => (a.rows[0]?.order ?? 0) - (b.rows[0]?.order ?? 0))
    .map((match) => {
      const rowKeys = match.rows.map((row) => row.key);
      return { id: rowKeys[0] ?? "", fillIds: match.fills.map((fill) => fill.key), rowKeys };
    });
}
