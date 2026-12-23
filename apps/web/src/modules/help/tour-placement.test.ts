import { describe, expect, it } from "vitest";

import { hasRoomBeside } from "./tour-placement";

const card = { width: 320, height: 230 };
const insets = { top: 56, bottom: 64 };

describe("hasRoomBeside", () => {
  it.each([
    ["above", { top: 320, bottom: 780, left: 0, right: 390 }, true],
    ["below", { top: 60, bottom: 400, left: 0, right: 390 }, true],
    ["neither, on a phone", { top: 162, bottom: 736, left: 20, right: 370 }, false],
  ])("finds room %s the target", (_, target, expected) => {
    expect(hasRoomBeside(target, card, { width: 390, height: 844 }, insets)).toBe(expected);
  });

  it("finds room beside a tall target on a wide screen", () => {
    const panel = { top: 60, bottom: 880, left: 1100, right: 1420 };

    expect(hasRoomBeside(panel, card, { width: 1440, height: 900 }, insets)).toBe(true);
  });

  it.each([
    [349, true],
    [348, false],
  ])("needs the card, its offset and its margin beside the target: %i px", (left, expected) => {
    const panel = { top: 60, bottom: 880, left, right: 1420 };

    expect(hasRoomBeside(panel, card, { width: 1440, height: 900 }, insets)).toBe(expected);
  });
});
