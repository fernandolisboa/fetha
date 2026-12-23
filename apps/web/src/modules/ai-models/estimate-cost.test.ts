import { describe, expect, it } from "vitest";

import { estimateCostUsd, webSearchFeeUsd } from "./estimate-cost";

const million = {
  uncachedInputTokens: 1_000_000,
  cachedInputTokens: 1_000_000,
  cacheWriteTokens: 1_000_000,
  cacheWrite1hTokens: 0,
  outputTokens: 1_000_000,
};

describe("estimateCostUsd", () => {
  it.each([
    ["claude-opus-5-5", "29.2"],
    ["claude-opus-5-6", "29.2"],
    ["claude-sonnet-5-5", "14.6"],
    ["claude-sonnet-5-6-20261101", "14.6"],
  ])("prices %s by family and version", (model, expected) => {
    expect(estimateCostUsd(model, million)).toBe(expected);
  });

  it.each([
    ["claude-opus-5-6", "8"],
    ["claude-sonnet-5-6", "4"],
    ["claude-haiku-5-5", "1"],
  ])("prices a 1-hour cache write of %s at twice the input price", (model, expected) => {
    const written = {
      uncachedInputTokens: 0,
      cachedInputTokens: 0,
      cacheWriteTokens: 1_000_000,
      cacheWrite1hTokens: 1_000_000,
      outputTokens: 0,
    };
    expect(estimateCostUsd(model, written)).toBe(expected);
  });

  it("prices a short Haiku prompt's 1-hour write, and splits a mixed write", () => {
    const mixed = {
      uncachedInputTokens: 0,
      cachedInputTokens: 0,
      cacheWriteTokens: 50_000,
      cacheWrite1hTokens: 40_000,
      outputTokens: 0,
    };
    expect(estimateCostUsd("claude-haiku-5-5", mixed)).toBe("0.00925");
  });

  it("prices Haiku 5.5 by the size of the whole prompt, cached tokens included", () => {
    const atLimit = {
      uncachedInputTokens: 50_000,
      cachedInputTokens: 30_000,
      cacheWriteTokens: 20_000,
      cacheWrite1hTokens: 0,
      outputTokens: 0,
    };
    expect(estimateCostUsd("claude-haiku-5-5", atLimit)).toBe("0.0078");
    expect(estimateCostUsd("claude-haiku-5-5", { ...atLimit, uncachedInputTokens: 50_001 })).toBe(
      "0.0390005",
    );
  });

  it.each(["claude-opus-6", "claude-opus-4-8", "claude-haiku-4-5", "claude-fable-5-2", "other"])(
    "has no price for %s",
    (model) => {
      expect(estimateCostUsd(model, million)).toBeNull();
    },
  );
});

describe("webSearchFeeUsd", () => {
  it("is one cent a search", () => {
    expect(webSearchFeeUsd(0)).toBe("0");
    expect(webSearchFeeUsd(3)).toBe("0.03");
  });
});
