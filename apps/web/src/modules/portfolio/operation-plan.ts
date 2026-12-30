import type { SessionDate, Ticker } from "@fetha/contracts";
import type { CorporateActionFactor, Operation, OperationLeg } from "@fetha/engine";

import type { OptionSeriesFacts } from "@/modules/market-data";

import {
  holdingKey,
  legsOfHoldings,
  operationLegs,
  type Holding,
  type LedgerFill,
} from "./bookkeeping";
import { netsToZeroOnEachBasis, rollHoldings } from "./corporate-action-basis";
import type { OperationStatus } from "./schema";

export type SeriesFacts = OptionSeriesFacts;

// Keyed by `holdingKey(ticker, expiry)`: the facts of every option series
// the fills being grouped traded.
export type SeriesByHolding = ReadonlyMap<string, SeriesFacts>;

export type GroupRefusal = "empty" | "unknown_series" | "mixed_underlyings" | "mixed_expiries";

export interface OperationState {
  underlying: Ticker;
  expiry: SessionDate | null;
  openedAt: SessionDate;
  // The session the legs are counted on: `openedAt` while no split or bonus reached them, else
  // the last one rolled in, which is the `openedAt` the engine is given (ADR-0014 Q51).
  basisAt: SessionDate;
  status: Exclude<OperationStatus, "expired">;
  closedAt: SessionDate | null;
  legs: OperationLeg[];
  // An event could not be applied, so the legs are the fills netted as recorded.
  corporateActionNormalizationSkipped?: boolean;
}

export type OperationPlan =
  { ok: true; state: OperationState } | { ok: false; reason: GroupRefusal };

// The latest ex-date in `(openedAt, through]`: a session, which `through` need not be, and the
// engine refuses an operation opened after the session it is valued at.
function basisOf(
  factors: readonly CorporateActionFactor[],
  openedAt: SessionDate,
  through: SessionDate,
): SessionDate {
  return factors.reduce(
    (basis, { exDate }) => (exDate > basis && exDate <= through ? exDate : basis),
    openedAt,
  );
}

// ADR-0021 item 4: one underlying, one shared expiry (ADR-0014 Q43), every
// option series known; closed only when no leg is left and the fills prove it (#529).
export function planOperation(
  fills: readonly LedgerFill[],
  series: SeriesByHolding,
  corporateActionsByUnderlying: ReadonlyMap<string, readonly CorporateActionFactor[]> = new Map(),
  // The date the legs are read at; without one, the last fill's session.
  asOf?: SessionDate,
): OperationPlan {
  if (fills.length === 0) {
    return { ok: false, reason: "empty" };
  }
  const underlyings = new Set<Ticker>();
  const expiries = new Set<SessionDate>();
  for (const fill of fills) {
    if (fill.assetClass === "stock") {
      underlyings.add(fill.ticker);
      continue;
    }
    const facts = fill.expiry ? series.get(holdingKey(fill.ticker, fill.expiry)) : undefined;
    if (!facts) {
      return { ok: false, reason: "unknown_series" };
    }
    underlyings.add(facts.underlying);
    expiries.add(facts.expiry);
  }
  if (underlyings.size !== 1) {
    return { ok: false, reason: "mixed_underlyings" };
  }
  if (expiries.size > 1) {
    return { ok: false, reason: "mixed_expiries" };
  }

  const [underlying] = underlyings;
  const [expiry = null] = expiries;
  const sessions = fills.map((fill) => fill.session).sort();
  const [openedAt] = sessions;
  const lastSession = sessions.at(-1);
  if (!underlying || !openedAt || !lastSession) {
    return { ok: false, reason: "empty" };
  }

  const factors = corporateActionsByUnderlying.get(underlying) ?? [];
  const through = asOf && asOf > lastSession ? asOf : lastSession;
  // Whether the fills closed the operation is decided at the last of them: an event after it may
  // dissolve what is left, never close it.
  const atLastFill = rollHoldings(fills, lastSession, () => factors);
  const held = atLastFill.holdings.length > 0;
  const rolled =
    held && through > lastSession ? rollHoldings(fills, through, () => factors) : atLastFill;
  const skipped = rolled.refused.size > 0;
  const rightOf = (holding: Holding) =>
    holding.expiry ? (series.get(holdingKey(holding.ticker, holding.expiry))?.right ?? null) : null;
  const legs =
    (skipped
      ? operationLegs(fills, rightOf)
      : legsOfHoldings(held ? rolled.holdings : [], rightOf)) ?? [];
  const open = skipped ? legs.length > 0 || !netsToZeroOnEachBasis(fills, openedAt, factors) : held;
  // Option legs take no event after their expiry, so without stock neither does the basis.
  const basisThrough =
    expiry && expiry < through && fills.every((fill) => fill.assetClass === "option")
      ? expiry
      : through;
  return {
    ok: true,
    state: {
      underlying,
      expiry,
      openedAt,
      basisAt: skipped ? openedAt : basisOf(factors, openedAt, basisThrough),
      status: open ? "open" : "closed",
      closedAt: open ? null : lastSession,
      legs,
      corporateActionNormalizationSkipped: skipped,
    },
  };
}

// The shared expiry only while an option leg is still open: a stock leg left
// after its options closed keeps the options' expiry in the plan (and in
// `operations.expiry`), but a stock-only operation carries none (ADR-0013
// "Operations, positions and strategy versions", ADR-0022).
export function heldExpiry(state: OperationState): SessionDate | null {
  return state.legs.some((leg) => leg.role !== "stock") ? state.expiry : null;
}

// The engine's `Operation` for an open operation: its non-zero legs and its
// `heldExpiry`. `rolledFromOperationId` is the app's own column (#382); it maps straight onto
// the engine's `rolledFrom`, the one seam `Operation` already carried for this (packages/engine
// `Operation.rolledFrom`) but that every caller here used to pass as a hardcoded null.
export function toEngineOperation(
  id: string,
  state: OperationState,
  rolledFromOperationId: string | null = null,
): Operation {
  return {
    id,
    underlying: state.underlying,
    legs: state.legs,
    expiry: heldExpiry(state),
    openedAt: state.basisAt,
    strategyVersionId: null,
    rolledFrom: rolledFromOperationId,
  };
}
