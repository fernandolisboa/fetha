import { describe, expect, it } from "vitest";

import { watchlistTabHref, watchlistTabOf } from "./tab-links";

describe("watchlistTabHref", () => {
  it("links the watchlist tab to the plain page", () => {
    expect(watchlistTabHref("watchlist")).toBe("/");
  });

  it("links radar and fundamentals through the aba param", () => {
    expect(watchlistTabHref("radar")).toBe("/?aba=radar");
    expect(watchlistTabHref("fundamentals")).toBe("/?aba=fundamentos");
  });

  it("links relative strength through its own slug", () => {
    expect(watchlistTabHref("relativeStrength")).toBe("/?aba=forca-relativa");
    expect(watchlistTabOf("forca-relativa")).toBe("relativeStrength");
  });
});

describe("watchlistTabOf", () => {
  it("reads each tab's own aba value", () => {
    expect(watchlistTabOf("radar")).toBe("radar");
    expect(watchlistTabOf("fundamentos")).toBe("fundamentals");
  });

  it("falls back to the watchlist tab for anything else", () => {
    expect(watchlistTabOf(undefined)).toBe("watchlist");
    expect(watchlistTabOf("anything")).toBe("watchlist");
    expect(watchlistTabOf(["radar", "fundamentos"])).toBe("watchlist");
  });
});
