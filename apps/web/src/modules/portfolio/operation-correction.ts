import { createHash } from "node:crypto";

import { Decimal } from "decimal.js";
import type { DecimalString } from "@fetha/contracts";
import type { CorporateActionFactor } from "@fetha/engine";

import {
  planOperation,
  type GroupRefusal,
  type OperationState,
  type SeriesByHolding,
} from "./operation-plan";
import type { FillRecord, OperationRecord } from "./portfolio-repository";

export interface FillEdit {
  fillId: string;
  price?: DecimalString;
  quantity?: number;
  costsCentavos?: number;
  remove?: boolean;
}

export type CorrectionRefusal = "invalid_input" | "no_changes" | "roll_source_open" | GroupRefusal;

export type Correction =
  | {
      ok: true;
      state: OperationState;
      // What stays in the operation, with the edits applied.
      fills: FillRecord[];
      edited: FillRecord[];
      undoneIds: string[];
      removedIds: string[];
    }
  | { ok: false; reason: CorrectionRefusal };

export interface CorrectionInput {
  operation: OperationRecord;
  fills: readonly FillRecord[];
  edits: readonly FillEdit[];
  isRollSource: boolean;
  series: SeriesByHolding;
  corporateActions: ReadonlyMap<string, readonly CorporateActionFactor[]>;
}

function acceptsEdit(fill: FillRecord, edit: FillEdit): boolean {
  if (fill.source === "settlement") return false;
  // docs/adr/0092: the user never types a price of a study; it may only be taken out.
  if (fill.source === "paper_backdated") {
    return (
      edit.price === undefined && edit.quantity === undefined && edit.costsCentavos === undefined
    );
  }
  return true;
}

function applyEdit(fill: FillRecord, edit: FillEdit): FillRecord | null {
  const price = edit.price ?? fill.price;
  const quantity = edit.quantity ?? fill.quantity;
  const costsCentavos = edit.costsCentavos ?? fill.costsCentavos;
  const same =
    new Decimal(price).equals(fill.price) &&
    quantity === fill.quantity &&
    costsCentavos === fill.costsCentavos;
  return same ? null : { ...fill, price, quantity, costsCentavos };
}

export function planCorrection({
  operation,
  fills,
  edits,
  isRollSource,
  series,
  corporateActions,
}: CorrectionInput): Correction {
  const byId = new Map(fills.map((fill) => [fill.id, fill]));
  const editById = new Map<string, FillEdit>();
  for (const edit of edits) {
    const fill = byId.get(edit.fillId);
    if (!fill || editById.has(edit.fillId) || !acceptsEdit(fill, edit)) {
      return { ok: false, reason: "invalid_input" };
    }
    editById.set(edit.fillId, edit);
  }

  const remaining: FillRecord[] = [];
  const edited: FillRecord[] = [];
  const undoneIds: string[] = [];
  const removedIds: string[] = [];
  for (const fill of fills) {
    const edit = editById.get(fill.id);
    if (fill.source === "settlement") {
      undoneIds.push(fill.id);
    } else if (edit?.remove) {
      removedIds.push(fill.id);
    } else {
      const changed = edit ? applyEdit(fill, edit) : null;
      if (changed) edited.push(changed);
      remaining.push(changed ?? fill);
    }
  }

  const plan = planOperation(remaining, series, corporateActions);
  if (!plan.ok) return plan;
  // docs/adr/0080: a covered call's stock fills left with the roll, so the fills that stayed no
  // longer say when the source operation was opened.
  const state = isRollSource ? { ...plan.state, openedAt: operation.openedAt } : plan.state;
  if (isRollSource && state.status !== "closed") {
    return { ok: false, reason: "roll_source_open" };
  }
  const changesNothing =
    edited.length === 0 &&
    removedIds.length === 0 &&
    undoneIds.length === 0 &&
    state.status === operation.status;
  if (changesNothing) {
    return { ok: false, reason: "no_changes" };
  }
  return { ok: true, state, fills: remaining, edited, undoneIds, removedIds };
}

// What the preview was computed from: a confirmation against anything else is refused.
export function correctionBasis(
  operation: Pick<OperationRecord, "status" | "closedAt">,
  fills: readonly FillRecord[],
): string {
  const rows = fills
    .map((fill) => [fill.id, fill.quantity, fill.price, fill.costsCentavos, fill.session])
    .sort(([a], [b]) => String(a).localeCompare(String(b)));
  return createHash("sha256")
    .update(JSON.stringify([operation.status, operation.closedAt, rows]))
    .digest("hex");
}
