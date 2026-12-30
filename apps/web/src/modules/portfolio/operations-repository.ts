import { and, desc, eq, isNull, sql } from "drizzle-orm";
import {
  centavosSchema,
  contemplatedLegSchema,
  type Centavos,
  type ContemplatedLeg,
} from "@fetha/contracts";

import { contemplatedOperations } from "./schema";
import type { Executor } from "@/db/client";
import { UserScopedRepository } from "@/lib/user-scoped-repository";

export interface SaveContemplatedOperationInput {
  structureId: string;
  underlying: string;
  legs: ContemplatedLeg[];
  session: string;
  netPremiumCentavos: Centavos;
  maxLossCentavos: Centavos | null;
  maxGainCentavos: Centavos | null;
  breachedLimits: string[];
}

export interface ContemplatedOperation extends SaveContemplatedOperationInput {
  id: string;
  createdAt: Date;
}

export class ContemplatedOperationNotFoundError extends Error {
  constructor() {
    super("Contemplated operation not found");
    this.name = "ContemplatedOperationNotFoundError";
  }
}

export class OperationsRepository extends UserScopedRepository {
  // `executor` defaults to this repository's own `db`, but a caller saving a plan
  // (ADR-0079) passes the `tx` its own `db.transaction` opened, so the contemplated
  // operation, its plan rules and its decision commit or roll back together.
  async save(
    input: SaveContemplatedOperationInput,
    executor: Executor = this.db,
  ): Promise<{ id: string }> {
    const [row] = await executor
      .insert(contemplatedOperations)
      .values({
        userId: this.userId,
        structureId: input.structureId,
        underlying: input.underlying,
        legs: input.legs,
        session: input.session,
        netPremiumCentavos: input.netPremiumCentavos,
        maxLossCentavos: input.maxLossCentavos,
        maxGainCentavos: input.maxGainCentavos,
        breachedLimits: input.breachedLimits,
      })
      .returning({ id: contemplatedOperations.id });

    if (!row) {
      throw new Error("failed to save contemplated operation");
    }
    return { id: row.id };
  }

  // A foreign or missing operation id is a typed error, not a leak
  // (decisions module isolation test): scoped by this user's own id the
  // same way `listMine` is, so another user's operation id resolves to
  // nothing here.
  async findMine(id: string): Promise<ContemplatedOperation> {
    const [row] = await this.db
      .select()
      .from(contemplatedOperations)
      .where(
        and(eq(contemplatedOperations.id, id), eq(contemplatedOperations.userId, this.userId)),
      );

    if (!row) {
      throw new ContemplatedOperationNotFoundError();
    }

    return {
      id: row.id,
      structureId: row.structureId,
      underlying: row.underlying,
      legs: row.legs.map((leg) => contemplatedLegSchema.parse(leg)),
      session: row.session,
      netPremiumCentavos: centavosSchema.parse(row.netPremiumCentavos),
      maxLossCentavos:
        row.maxLossCentavos === null ? null : centavosSchema.parse(row.maxLossCentavos),
      maxGainCentavos:
        row.maxGainCentavos === null ? null : centavosSchema.parse(row.maxGainCentavos),
      breachedLimits: row.breachedLimits,
      createdAt: row.createdAt,
    };
  }

  async hide(id: string): Promise<boolean> {
    const hidden = await this.db
      .update(contemplatedOperations)
      .set({ hiddenAt: sql`coalesce(${contemplatedOperations.hiddenAt}, now())` })
      .where(and(eq(contemplatedOperations.id, id), eq(contemplatedOperations.userId, this.userId)))
      .returning({ id: contemplatedOperations.id });
    return hidden.length === 1;
  }

  async listMine(): Promise<ContemplatedOperation[]> {
    const rows = await this.db
      .select()
      .from(contemplatedOperations)
      .where(
        and(
          eq(contemplatedOperations.userId, this.userId),
          isNull(contemplatedOperations.hiddenAt),
        ),
      )
      .orderBy(desc(contemplatedOperations.createdAt));

    return rows.map((row) => ({
      id: row.id,
      structureId: row.structureId,
      underlying: row.underlying,
      legs: row.legs.map((leg) => contemplatedLegSchema.parse(leg)),
      session: row.session,
      netPremiumCentavos: centavosSchema.parse(row.netPremiumCentavos),
      maxLossCentavos:
        row.maxLossCentavos === null ? null : centavosSchema.parse(row.maxLossCentavos),
      maxGainCentavos:
        row.maxGainCentavos === null ? null : centavosSchema.parse(row.maxGainCentavos),
      breachedLimits: row.breachedLimits,
      createdAt: row.createdAt,
    }));
  }
}
