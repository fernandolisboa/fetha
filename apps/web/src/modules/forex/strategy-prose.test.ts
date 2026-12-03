import { describe, expect, it } from "vitest";

import {
  forexCatalogEntry,
  forexCatalogIds,
  forexStrategyCatalog,
  isForexCatalogId,
} from "./strategy-catalog";
import { forexStrings } from "./strings";

describe("forex catalog ids", () => {
  it("are exactly the catalog's ids, in its order", () => {
    expect(forexStrategyCatalog.map((entry) => entry.id)).toEqual([...forexCatalogIds]);
  });

  it("recognise a catalog id and nothing else", () => {
    expect(isForexCatalogId("fx-donchian-20-10")).toBe(true);
    expect(isForexCatalogId("fx-unknown")).toBe(false);
    expect(isForexCatalogId("toString")).toBe(false);
  });
});

describe("strategy prose", () => {
  it("has a summary and the departures for every catalog id, in both locales", () => {
    for (const locale of [forexStrings.en, forexStrings.ptBR]) {
      expect(Object.keys(locale.strategyProse).sort()).toEqual([...forexCatalogIds].sort());
      for (const id of forexCatalogIds) {
        expect(locale.strategyProse[id].summary.length).toBeGreaterThan(0);
        expect(locale.strategyProse[id].departures.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("forexCatalogEntry", () => {
  it("resolves a catalog id to its entry", () => {
    expect(forexCatalogEntry("fx-trend-sma-50-200")?.entry.id).toBe("fx-trend-sma-50-200");
  });

  it("is null for anything else, the strategy page's 404", () => {
    for (const id of ["fx-unknown", "", "__proto__", "constructor", "FX-TREND-SMA-50-200"]) {
      expect(forexCatalogEntry(id)).toBeNull();
    }
  });
});
