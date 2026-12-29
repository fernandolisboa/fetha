import { describe, expect, it } from "vitest";

import {
  AXIS_TITLES_FROM_PX,
  axisTag,
  axisTitleRoom,
  formatAxisPrice,
  formatAxisRate,
  formatAxisVolume,
  openingRange,
  withOpacity,
} from "./chart-formats";

describe("the candle chart's formats", () => {
  it("writes prices in pt-BR with two decimals", () => {
    expect(formatAxisPrice(1234.5)).toBe("1.234,50");
    expect(formatAxisPrice(9.9)).toBe("9,90");
  });

  it("writes an exchange rate in pt-BR with four decimals", () => {
    expect(formatAxisRate(5.1)).toBe("5,1000");
    expect(formatAxisRate(1234.56789)).toBe("1.234,5679");
  });

  it("writes volume compactly in pt-BR", () => {
    expect(formatAxisVolume(3_400_000).replace(/\s/g, " ")).toBe("3,4 mi");
    expect(formatAxisVolume(1_200).replace(/\s/g, " ")).toBe("1,2 mil");
  });
});

describe("openingRange", () => {
  it.each([
    [500, 1200, { from: 370, to: 499 }],
    [500, 360, { from: 440, to: 499 }],
    [100, 1200, null],
    [500, 0, null],
  ])("opens %i candles on a %i px chart", (count, width, range) => {
    expect(openingRange(count, width)).toEqual(range);
  });

  it.each([
    [500, 1200, { from: 390, to: 519 }],
    [500, 340, { from: 458, to: 513 }],
    [120, 1200, { from: 10, to: 139 }],
    [100, 1200, { from: 0, to: 119 }],
    [500, 0, null],
  ])(
    "opens %i candles at %i px with 20 sessions ahead, at most a quarter of what shows",
    (count, width, range) => {
      expect(openingRange(count, width, 20)).toEqual(range);
    },
  );
});

describe("axisTitleRoom", () => {
  it.each([
    [130, 780, 15],
    [250, 1200, 19],
    [93, 559, 0],
  ])("leaves room for the names beside %i bars on a %i px chart", (shown, width, room) => {
    expect(axisTitleRoom(shown, width)).toBe(room);
  });
});

describe("withOpacity", () => {
  it("turns a hex token into the rgba() a canvas can draw", () => {
    expect(withOpacity("#3fb8c8", 0.12)).toBe("rgba(63, 184, 200, 0.12)");
    expect(withOpacity("#FFFFFF", 1)).toBe("rgba(255, 255, 255, 1)");
    expect(withOpacity("#000000", 0)).toBe("rgba(0, 0, 0, 0)");
  });
});

describe("axisTag", () => {
  it("tags no drawing and no volume below the width that fits them", () => {
    expect(axisTag(AXIS_TITLES_FROM_PX - 1, "Suporte")).toEqual({
      title: "",
      lastValueVisible: false,
    });
  });

  it("names a titled line and leaves an untitled one without a tag when wide", () => {
    expect(axisTag(AXIS_TITLES_FROM_PX, "Suporte")).toEqual({
      title: "Suporte",
      lastValueVisible: true,
    });
    expect(axisTag(1200, null)).toEqual({ title: "", lastValueVisible: false });
  });
});
