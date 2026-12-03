import { describe, expect, it } from "vitest";

import { destinations, isActiveDestination, navigationDestinations } from "./destinations";

describe("navigationDestinations", () => {
  it("is the seven destinations without a forex key", () => {
    expect(navigationDestinations({ forex: false }).map((entry) => entry.href)).toEqual(
      destinations().map((entry) => entry.href),
    );
    expect(navigationDestinations({ forex: false })).toHaveLength(7);
  });

  it("adds Forex right after Estratégias with a saved key", () => {
    const entries = navigationDestinations({ forex: true });
    expect(entries).toHaveLength(8);
    expect(entries.map((entry) => entry.href)).toEqual([
      "/",
      "/sinais",
      "/estrategias",
      "/forex",
      "/carteira",
      "/diario",
      "/aprender",
      "/configuracoes",
    ]);
    expect(entries[3]?.label).toBe("Forex");
  });

  it("leaves destinations() at seven, for the tab bar and the guide", () => {
    expect(destinations()).toHaveLength(7);
    expect(destinations().map((entry) => entry.href)).not.toContain("/forex");
  });

  it("lights the Forex entry on /forex and below", () => {
    expect(isActiveDestination("/forex", "/forex")).toBe(true);
    expect(isActiveDestination("/forex/estrategias/fx-donchian-20-10", "/forex")).toBe(true);
    expect(isActiveDestination("/forexx", "/forex")).toBe(false);
  });
});
