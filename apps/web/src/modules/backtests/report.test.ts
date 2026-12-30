import { describe, expect, it } from "vitest";
import type { BacktestRun, SimulatedOperation } from "@fetha/engine";

import {
  cdiText,
  formatDrawdown,
  markedAtPeriodEnd,
  profitFactorText,
  totalReturnText,
  winRateText,
} from "./report";

function closed(kind: string, pnl = 100): SimulatedOperation {
  return { status: "closed", closeReason: { kind }, pnl } as unknown as SimulatedOperation;
}

function expired(residualSettledBy: string | null): SimulatedOperation {
  return { status: "expired", residualSettledBy, pnl: 100 } as unknown as SimulatedOperation;
}

function run(
  operations: SimulatedOperation[],
  winRate: string | null,
  profitFactor: string | null = null,
): BacktestRun {
  return { operations, metrics: { winRate, profitFactor } } as unknown as BacktestRun;
}

describe("markedAtPeriodEnd", () => {
  it.each([
    [closed("period_end"), true],
    [closed("stop"), false],
    [expired("period_end"), true],
    [expired("trade"), false],
    [expired(null), false],
  ])("%o is %s", (operation, expected) => {
    expect(markedAtPeriodEnd(operation)).toBe(expected);
  });
});

describe("formatDrawdown", () => {
  it("shows the magnitude as a loss", () => {
    expect(formatDrawdown("0.136500" as never)).toBe("−13,65%");
  });

  it("shows no sign for no fall", () => {
    expect(formatDrawdown("0.000000" as never)).toBe("0,00%");
  });
});

describe("winRateText", () => {
  it("says there was no operation at all", () => {
    expect(winRateText(run([], null))).toContain("Nenhuma operação");
  });

  it("says the single operation was still open", () => {
    expect(winRateText(run([closed("period_end")], null))).toBe(
      "A única operação ainda estava aberta no fim do período, então não há acerto nem erro para contar.",
    );
  });

  it("says how many operations were still open", () => {
    expect(winRateText(run([closed("period_end"), expired("period_end")], null))).toBe(
      "As 2 operações ainda estavam abertas no fim do período, então não há acerto nem erro para contar.",
    );
  });

  it("counts the winners among the closed operations only", () => {
    const operations = [closed("stop", 10), closed("target", -5), closed("period_end", 99)];
    expect(winRateText(run(operations, "0.5"))).toContain("1 de 2 operações fechadas deu lucro");
  });
});

describe("profitFactorText", () => {
  it("says no operation was closed", () => {
    expect(profitFactorText(run([closed("period_end")], null))).toContain("foi fechada");
  });

  it("says there was no loss to divide by", () => {
    expect(profitFactorText(run([closed("stop", 10)], "1"))).toContain("prejuízo");
    expect(profitFactorText(run([closed("stop", 10)], "1"))).toContain(
      "não dá para calcular o fator de lucro",
    );
  });

  it("reads the factor as reais won per real lost", () => {
    expect(profitFactorText(run([closed("stop")], "0.5", "1.8"))).toContain("R$\u00a01,80");
  });
});

describe("totalReturnText", () => {
  const open = "As operações ainda abertas entram pelo valor do último dia";

  it("mentions open operations only when some are marked at the end", () => {
    expect(totalReturnText(run([closed("period_end")], null))).toContain(open);
    expect(totalReturnText(run([closed("stop")], "1"))).not.toContain(open);
    expect(totalReturnText(run([], null))).not.toContain(open);
  });
});

describe("cdiText", () => {
  const withNotes = (codes: string[]): BacktestRun =>
    ({ notes: codes.map((code) => ({ code })) }) as unknown as BacktestRun;

  it("says idle money earns nothing in the run", () => {
    expect(cdiText(withNotes([]), "2%")).toBe(
      "O CDI rendeu cerca de 2% no mesmo período. Nesta simulação, o dinheiro parado não rende nada.",
    );
  });

  it("warns that the warm-up sessions are in the number", () => {
    expect(cdiText(withNotes(["warm_up_sessions_excluded"]), "2%")).toContain(
      "inclui os primeiros pregões",
    );
  });
});
