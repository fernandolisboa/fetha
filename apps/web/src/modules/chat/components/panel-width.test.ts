import { describe, expect, it } from "vitest";

import { defaultPanelWidth, fitPanelWidth, MIN_PANEL_WIDTH, widestPanel } from "./panel-width";

describe("the chat panel's width", () => {
  it.each([
    [768, 720],
    [1279, 960],
    [1280, 560],
    [1440, 720],
    [1680, 960],
    [2560, 960],
  ])("is at most, on a %i px window, %i", (viewport, widest) => {
    expect(widestPanel(viewport)).toBe(widest);
  });

  it("starts at 440, and at 480 from 1920", () => {
    expect([1280, 1919, 1920].map(defaultPanelWidth)).toEqual([440, 440, 480]);
  });

  it.each([
    [500.6, 1440, 501],
    [100, 1440, MIN_PANEL_WIDTH],
    [900, 1440, 720],
    [900, 1920, 900],
  ])("fits %d on a %i px window as %i", (width, viewport, fitted) => {
    expect(fitPanelWidth(width, viewport)).toBe(fitted);
  });
});
