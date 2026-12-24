import { describe, expect, it } from "vitest";
import { indicatorKinds, techniqueState } from "@fetha/contracts";
import { chartReadingKinds } from "@fetha/engine";

import { dollarRecord } from "@/modules/market-data";
import { relativeStrengthRecord } from "@/modules/relative-strength";

import { getLesson } from "./catalog";
import { techniqueCount, techniqueGroups } from "./techniques";

const groups = techniqueGroups();
const techniques = groups.flatMap((group) => group.techniques);
const owners = (kind: string, of: (technique: (typeof techniques)[number]) => readonly string[]) =>
  techniques.filter((technique) => of(technique).includes(kind)).map((technique) => technique.id);

describe("the technique list", () => {
  it("returns the groups in file order", () => {
    expect(groups.map((group) => group.id)).toEqual([
      "trend",
      "reversion",
      "levels",
      "volatility",
      "context",
    ]);
  });

  it("keeps every technique of the list the owner asked for", () => {
    expect(techniques.map((technique) => technique.id)).toEqual([
      "moving-averages",
      "adx",
      "relative-strength-momentum",
      "macd",
      "ichimoku",
      "rsi",
      "bollinger-bands",
      "stochastic",
      "pairs-trading",
      "support-and-resistance",
      "breakout",
      "fibonacci",
      "reversal-figures",
      "candle-patterns",
      "volume-profile",
      "atr",
      "implied-volatility",
      "greeks-and-probability",
      "expected-range",
      "fundamental-analysis",
      "real-exchange-rate",
      "news-and-sentiment",
    ]);
  });

  it("counts the computed techniques out of all of them", () => {
    expect(techniqueCount()).toEqual({
      total: techniques.length,
      computed: techniques.filter((technique) => techniqueState(technique) === "computed").length,
    });
  });

  it.each(indicatorKinds)("lists the indicator %s under exactly one technique", (kind) => {
    expect(owners(kind, (technique) => technique.indicators)).toHaveLength(1);
  });

  it.each(chartReadingKinds)("lists the chart reading %s under exactly one technique", (kind) => {
    expect(owners(kind, (technique) => technique.chartReadings)).toHaveLength(1);
  });

  it("names no chart reading the engine does not know", () => {
    const known: readonly string[] = chartReadingKinds;
    const named = techniques.flatMap((technique) => technique.chartReadings);
    expect(named.filter((kind) => !known.includes(kind))).toEqual([]);
  });

  it("links only lessons that exist", () => {
    const ids = techniques.flatMap((technique) => technique.lessonId ?? []);
    expect(ids.length).toBeGreaterThan(0);
    expect(ids.filter((id) => getLesson(id) === null)).toEqual([]);
  });

  it("writes every text in both locales", () => {
    const texts = [
      ...groups.map((group) => group.title),
      ...techniques.flatMap((technique) => [
        technique.name,
        technique.howItWorks,
        technique.evidence,
        ...(technique.where ? [technique.where] : []),
      ]),
    ];
    for (const text of texts) {
      expect(text.en.trim()).not.toBe("");
      expect(text.pt.trim()).not.toBe("");
    }
  });
});

describe("the relative strength technique", () => {
  it.each(["en", "pt"] as const)("quotes the same record as the screens, in %s", (locale) => {
    const text = techniques.find((technique) => technique.id === "relative-strength-momentum")
      ?.evidence[locale];
    const { strongestEdgePoints, strongestBeatShare, fromYear, toYear, failureYears } =
      relativeStrengthRecord;
    const edge = locale === "en" ? strongestEdgePoints.replace(",", ".") : strongestEdgePoints;

    for (const figure of [edge, strongestBeatShare, fromYear, toYear, ...failureYears]) {
      expect(text).toContain(String(figure));
    }
  });
});

describe("the real exchange rate technique", () => {
  const technique = techniques.find(({ id }) => id === "real-exchange-rate");

  it("is computed, on the dollar page and in the chat", () => {
    expect(technique && techniqueState(technique)).toBe("computed");
    expect(technique?.where?.pt).toBe("Página do dólar e chat");
  });

  it.each(["en", "pt"] as const)("quotes the same record as the screens, in %s", (locale) => {
    const { fromYear, toYear, higherAfter } = dollarRecord.followed;

    for (const figure of [fromYear, toYear, ...Object.values(higherAfter)]) {
      expect(technique?.evidence[locale]).toContain(String(figure));
    }
  });
});
