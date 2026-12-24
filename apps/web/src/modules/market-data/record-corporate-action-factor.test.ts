import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Transaction } from "@/db/client";

import { recordCorporateActionFactor } from "./record-corporate-action-factor";
import { upsertCorporateActionFactor } from "./repositories/corporate-action-repository";
import { markIvIndexPointsStale } from "./repositories/iv-index-repository";
import { boundOptionStrikeEpochs, hasStrikeEpochBefore } from "./repositories/option-repository";

vi.mock("./repositories/corporate-action-repository");
vi.mock("./repositories/iv-index-repository");
vi.mock("./repositories/option-repository");

const tx = {} as unknown as Transaction;
const record = {
  ticker: tickerSchema.parse("BBAS3"),
  session: {
    date: sessionDateSchema.parse("2024-04-16"),
    open: new Date("2024-04-16T13:00:00.000Z"),
  },
  factor: decimalStringSchema.parse("0.50000000"),
};

describe("recordCorporateActionFactor", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(upsertCorporateActionFactor).mockResolvedValue(true);
    vi.mocked(boundOptionStrikeEpochs).mockResolvedValue(0);
  });

  it("does not look for strike bounds when every stored strike was listed after the ex-date", async () => {
    vi.mocked(hasStrikeEpochBefore).mockResolvedValue(false);

    expect(await recordCorporateActionFactor(tx, record)).toEqual({ ivIndexMarkedStale: false });

    expect(upsertCorporateActionFactor).toHaveBeenCalledOnce();
    expect(boundOptionStrikeEpochs).not.toHaveBeenCalled();
    expect(markIvIndexPointsStale).not.toHaveBeenCalled();
  });

  it("bounds the strikes and marks the IV index when one was listed before the ex-date", async () => {
    vi.mocked(hasStrikeEpochBefore).mockResolvedValue(true);

    expect(await recordCorporateActionFactor(tx, record)).toEqual({ ivIndexMarkedStale: true });

    expect(boundOptionStrikeEpochs).toHaveBeenCalledWith(tx, "BBAS3");
    expect(markIvIndexPointsStale).toHaveBeenCalledWith(tx, "BBAS3");
  });
});
