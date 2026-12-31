import Decimal from "decimal.js";
import {
  centavosSchema,
  decimalStringSchema,
  quantitySchema,
  type Instant,
  type SessionDate,
  type Ticker,
} from "@fetha/contracts";
import type {
  CorporateActionFactor,
  Fill,
  Operation,
  OperationLeg,
  OptionRight,
  Side,
} from "@fetha/engine";

import {
  chronological,
  holdingKey,
  legsOfHoldings,
  type Holding,
  type LedgerFill,
  type RightOf,
} from "./bookkeeping";
import {
  hasExDateBetween,
  rebaseByFactor,
  rollHoldings,
  splitFactorProduct,
} from "./corporate-action-basis";

const ENTRY_PRICE_SCALE = 6;
const REBASED_PRICE_SCALE = 8;

export interface OperationFill extends LedgerFill {
  id: string;
}

export interface RealizedOperationInput {
  id: string;
  underlying: Ticker;
  expiry: SessionDate | null;
  openedAt: SessionDate;
  fills: readonly OperationFill[];
  heldFillIds: ReadonlySet<string>;
  decidedAt: Instant;
  decisionDate: SessionDate;
  horizonClose: Instant;
  horizonDate: SessionDate;
  closeOf: (session: SessionDate) => Instant | null;
  rightOf: (ticker: Ticker, expiry: SessionDate | null) => OptionRight | null;
  corporateActions: readonly CorporateActionFactor[];
}

export type RealizedOperationRefusal =
  | "no_position_at_decision"
  | "unknown_series"
  | "unresolvable_fill_session"
  | "corporate_action_normalization_skipped";

export type RealizedOperationResult =
  | { ok: true; operation: Operation; realizedFills: Fill[]; settlementPending: boolean }
  | { ok: false; reason: RealizedOperationRefusal };

interface LegState {
  role: OperationLeg["role"];
  side: Side;
  ticker: Ticker;
  quantity: number;
  cost: Decimal;
}

function legKey(ticker: string, side: Side): string {
  return `${ticker}|${side}`;
}

interface LaterFill {
  fill: OperationFill;
  at: Instant;
}

interface Basis {
  session: SessionDate;
  heldLegs: OperationLeg[];
  later: LaterFill[];
}

// A fill counted on the basis at `basis`: back across the events between it and a later fill,
// forward across those between an earlier fill and it. An option takes none after its expiry.
function onBasis(
  { fill, at }: LaterFill,
  basis: SessionDate,
  factors: readonly CorporateActionFactor[],
): LaterFill | null {
  const earlier = fill.session < basis;
  const [from, to] = earlier ? [fill.session, basis] : [basis, fill.session];
  const through = fill.expiry && fill.expiry < to ? fill.expiry : to;
  if (!hasExDateBetween(factors, from, through)) return { fill, at };
  const factor = splitFactorProduct(factors, from, through);
  if (!factor.ok) return null;
  const rebased = rebaseByFactor(fill.quantity, factor, earlier ? "forward" : "backward");
  const quantity = quantitySchema.safeParse(rebased.quantity.toNumber());
  if (!rebased.quantity.isInteger() || !quantity.success) return null;
  return {
    at,
    fill: {
      ...fill,
      quantity: quantity.data,
      price: decimalStringSchema.parse(rebased.price(fill.price).toFixed(REBASED_PRICE_SCALE)),
    },
  };
}

type BasisResult = { ok: true; basis: Basis } | { ok: false; reason: RealizedOperationRefusal };

function netByHolding(
  entries: readonly { ticker: Ticker; expiry: SessionDate | null; signed: number }[],
): Map<string, number> {
  const net = new Map<string, number>();
  for (const { ticker, expiry, signed } of entries) {
    const key = holdingKey(ticker, expiry);
    net.set(key, (net.get(key) ?? 0) + signed);
  }
  return net;
}

// Converting fill by fill skips the floor at each event, so a basis holds only if the held count
// with the earlier fills converted to it is what the whole ledger really left there.
function countsWhatWasLeft(
  held: readonly OperationFill[],
  heldAtBasis: readonly Holding[],
  later: readonly LaterFill[],
  counted: readonly LaterFill[],
  basis: SessionDate,
  factors: readonly CorporateActionFactor[],
): boolean {
  const before = later.filter(({ fill }) => fill.session < basis).map(({ fill }) => fill);
  const left = rollHoldings([...held, ...before], basis, () => factors);
  if (left.refused.size > 0) return false;
  const signed = ({ ticker, expiry, side, quantity }: OperationFill) => ({
    ticker,
    expiry,
    signed: side === "buy" ? quantity : -quantity,
  });
  const positions = (holdings: readonly Holding[]) =>
    holdings.map(({ ticker, expiry, position }) => ({
      ticker,
      expiry,
      signed: position.quantity,
    }));
  const expected = netByHolding([
    ...positions(heldAtBasis),
    ...counted.filter(({ fill }) => fill.session < basis).map(({ fill }) => signed(fill)),
  ]);
  const actual = netByHolding(positions(left.holdings));
  return [...new Set([...expected.keys(), ...actual.keys()])].every(
    (key) => (expected.get(key) ?? 0) === (actual.get(key) ?? 0),
  );
}

// ADR-0022 item 4 (#564): the legs and the realized quantities share one basis, the decision
// date's, or the first later ex-date's on which every later fill is a whole count.
function sharedBasis(
  input: RealizedOperationInput,
  held: readonly OperationFill[],
  later: readonly LaterFill[],
): BasisResult {
  const rightOf: RightOf = (holding) =>
    holding.assetClass === "option" ? input.rightOf(holding.ticker, holding.expiry) : null;
  const hasOption = [...held, ...later.map(({ fill }) => fill)].some(
    (fill) => fill.assetClass === "option",
  );
  const last =
    hasOption && input.expiry && input.expiry < input.horizonDate
      ? input.expiry
      : input.horizonDate;
  const exDates = input.corporateActions
    .map(({ exDate }) => exDate)
    .filter((exDate) => exDate > input.decisionDate && exDate <= last);
  for (const session of [input.decisionDate, ...[...new Set(exDates)].sort()]) {
    const rolled = rollHoldings(held, session, () => input.corporateActions);
    if (rolled.refused.size > 0) break;
    const heldLegs = legsOfHoldings(rolled.holdings, rightOf);
    if (heldLegs === null) return { ok: false, reason: "unknown_series" };
    if (heldLegs.length === 0) {
      if (session === input.decisionDate) return { ok: false, reason: "no_position_at_decision" };
      continue;
    }
    const counted = later.map((entry) => onBasis(entry, session, input.corporateActions));
    if (
      counted.every((entry) => entry !== null) &&
      countsWhatWasLeft(held, rolled.holdings, later, counted, session, input.corporateActions)
    ) {
      return { ok: true, basis: { session, heldLegs, later: counted } };
    }
  }
  return { ok: false, reason: "corporate_action_normalization_skipped" };
}

// ADR-0022 item 4: the position a held-operation decision was taken on, and
// every fill of that operation between the decision and the horizon close.
// A fill the user saw in the operation when deciding is part of the
// position; a fill recorded later belongs to the position when its session
// closed at or before the decision, and is a response to the decision
// otherwise. A later fill closes the open side of its ticker first (a
// realized fill for the engine, its costs pro rata) and any excess opens or
// adds to that side, merged into one leg per ticker and side at the
// weighted average price, which leaves the P&L unchanged because the P&L
// of a leg is linear in its fills.
export function realizedOperation(input: RealizedOperationInput): RealizedOperationResult {
  const recordedPriceById = new Map(input.fills.map((fill) => [fill.id, fill.price]));

  const held: OperationFill[] = [];
  const after: LaterFill[] = [];
  for (const fill of [...input.fills].sort(chronological)) {
    if (input.heldFillIds.has(fill.id) || fill.session < input.decisionDate) {
      held.push(fill);
      continue;
    }
    const closesAt = input.closeOf(fill.session);
    if (closesAt === null) {
      return { ok: false, reason: "unresolvable_fill_session" };
    }
    if (new Date(closesAt) <= new Date(input.decidedAt)) {
      held.push(fill);
    } else if (new Date(closesAt) <= new Date(input.horizonClose)) {
      after.push({ fill, at: closesAt });
    }
  }

  const shared = sharedBasis(input, held, after);
  if (!shared.ok) return shared;
  const { session: basis, heldLegs, later } = shared.basis;

  const legs = new Map<string, LegState>();
  const net = new Map<string, number>();
  for (const leg of heldLegs) {
    legs.set(legKey(leg.ticker, leg.side), {
      role: leg.role,
      side: leg.side,
      ticker: leg.ticker,
      quantity: leg.quantity,
      cost: new Decimal(leg.entryPrice).times(leg.quantity),
    });
    const quantity: number = leg.quantity;
    net.set(leg.ticker, leg.side === "buy" ? quantity : -quantity);
  }

  const realizedFills: Fill[] = [];
  for (const { fill, at } of later) {
    const role = fill.assetClass === "stock" ? "stock" : input.rightOf(fill.ticker, fill.expiry);
    if (role === null) {
      return { ok: false, reason: "unknown_series" };
    }
    const position = net.get(fill.ticker) ?? 0;
    const delta = fill.side === "buy" ? fill.quantity : -fill.quantity;
    const closing =
      position !== 0 && Math.sign(position) !== Math.sign(delta)
        ? Math.min(Math.abs(position), fill.quantity)
        : 0;
    if (closing > 0) {
      // The engine's score computes fill.price − entryPrice×F, F over (openedAt, fill.session]:
      // for a fill on or after the basis the recorded price is the one to give it, and rebasing
      // it too would count the factor twice. A fill before the basis has no F to carry it
      // there, so its price is rebased here.
      realizedFills.push({
        ticker: fill.ticker,
        side: fill.side,
        quantity: quantitySchema.parse(closing),
        price: fill.session < basis ? fill.price : (recordedPriceById.get(fill.id) ?? fill.price),
        session: fill.session,
        at,
        costs: centavosSchema.parse(
          new Decimal(fill.costsCentavos)
            .times(closing)
            .dividedBy(fill.quantity)
            .round()
            .toNumber(),
        ),
      });
    }
    const opening = fill.quantity - closing;
    if (opening > 0) {
      const key = legKey(fill.ticker, fill.side);
      const leg = legs.get(key) ?? {
        role,
        side: fill.side,
        ticker: fill.ticker,
        quantity: 0,
        cost: new Decimal(0),
      };
      leg.quantity += opening;
      leg.cost = leg.cost.plus(new Decimal(fill.price).times(opening));
      legs.set(key, leg);
    }
    net.set(fill.ticker, position + delta);
  }

  const operationLegsOut: OperationLeg[] = [...legs.values()].map((leg) => ({
    role: leg.role,
    side: leg.side,
    ticker: leg.ticker,
    quantity: quantitySchema.parse(leg.quantity),
    entryPrice: decimalStringSchema.parse(
      leg.cost
        .dividedBy(leg.quantity)
        .toDecimalPlaces(ENTRY_PRICE_SCALE)
        .toFixed(ENTRY_PRICE_SCALE),
    ),
  }));

  const hasOptionLeg = operationLegsOut.some((leg) => leg.role !== "stock");
  if (hasOptionLeg && input.expiry === null) {
    return { ok: false, reason: "unknown_series" };
  }
  // An option still open once its expiry is inside the horizon means the
  // user has not confirmed the settlement yet (ADR-0022 item 4).
  const optionOpen = operationLegsOut.some(
    (leg) => leg.role !== "stock" && (net.get(leg.ticker) ?? 0) !== 0,
  );
  const settlementPending =
    optionOpen && input.expiry !== null && input.expiry <= input.horizonDate;
  return {
    ok: true,
    operation: {
      id: input.id,
      underlying: input.underlying,
      legs: operationLegsOut,
      expiry: hasOptionLeg ? input.expiry : null,
      openedAt: hasExDateBetween(input.corporateActions, input.openedAt, basis)
        ? basis
        : input.openedAt,
      strategyVersionId: null,
      rolledFrom: null,
    },
    realizedFills,
    settlementPending,
  };
}
