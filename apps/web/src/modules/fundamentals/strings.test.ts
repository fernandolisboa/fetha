import {
  companyFundamentalsFlags,
  companyFundamentalsStatuses,
  companyRankingExclusions,
  statementForms,
} from "@fetha/engine";
import { describe, expect, it } from "vitest";

import { liquidityFloors, rankingOrders, rankingTops } from "./ranking-settings";
import { fundamentalsStrings } from "./strings";

const locales = [fundamentalsStrings.en, fundamentalsStrings.ptBR];

describe("fundamentals strings", () => {
  it("label and explain every exclusion reason in both locales", () => {
    for (const locale of locales) {
      for (const reason of companyRankingExclusions) {
        expect(locale.excluded.reasons[reason].label).toBeTruthy();
        expect(locale.excluded.reasons[reason].sentence).toBeTruthy();
      }
    }
  });

  it("explain every status but computed, every flag and every form in both locales", () => {
    for (const locale of locales) {
      for (const status of companyFundamentalsStatuses) {
        if (status !== "computed") expect(locale.panel.status[status]).toBeTruthy();
      }
      for (const flag of companyFundamentalsFlags) expect(locale.flags[flag]).toBeTruthy();
      for (const form of statementForms) expect(locale.form[form]).toBeTruthy();
    }
  });

  it("name every control option in both locales", () => {
    for (const locale of locales) {
      for (const order of rankingOrders) {
        expect(locale.ranking.controls.orders[order]).toBeTruthy();
        expect(locale.ranking.orderHint[order]).toBeTruthy();
      }
      for (const top of rankingTops) expect(locale.ranking.controls.tops[top]).toBeTruthy();
      for (const floor of liquidityFloors) {
        expect(locale.ranking.controls.liquidities[floor]).toBeTruthy();
      }
    }
  });

  it("writes the snapshot's session and the ranked count in Portuguese", () => {
    expect(fundamentalsStrings.ptBR.ranking.session("02/12/2026")).toBe(
      "Retrato do fechamento de 02/12/2026",
    );
    expect(fundamentalsStrings.ptBR.ranking.rankedCount(1)).toBe("1 empresa no ranking");
    expect(fundamentalsStrings.ptBR.ranking.rankedCount(126)).toBe("126 empresas no ranking");
  });
});
