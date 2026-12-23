import { describe, expect, it } from "vitest";

import { techniqueCatalogSchema, techniqueState, type Technique } from "./technique-catalog";

const text = { en: "Text", pt: "Texto" };

const technique: Technique = {
  id: "moving-averages",
  group: "trend",
  name: text,
  howItWorks: text,
  coverage: ["stocks"],
  planned: false,
  where: text,
  evidence: text,
  sources: [{ label: "Hull (2018)", url: "https://example.com/paper" }],
  indicators: ["sma"],
  chartReadings: [],
};

const notComputed: Technique = {
  ...technique,
  coverage: [],
  where: undefined,
  indicators: [],
};

const catalog = (...techniques: unknown[]) => ({
  groups: [{ id: "trend", title: text }],
  techniques,
});

const accepts = (value: unknown) => techniqueCatalogSchema.safeParse(value).success;

describe("techniqueCatalogSchema", () => {
  it("accepts a computed, a planned and a not-computed technique", () => {
    const planned = { ...notComputed, id: "planned-one", planned: true };
    const other = { ...notComputed, id: "other-one" };
    expect(accepts(catalog(technique, planned, other))).toBe(true);
  });

  it("rejects a planned technique with coverage", () => {
    expect(accepts(catalog({ ...technique, planned: true }))).toBe(false);
  });

  it("rejects coverage without saying where", () => {
    expect(accepts(catalog({ ...technique, where: undefined }))).toBe(false);
  });

  it("rejects a where without coverage", () => {
    expect(accepts(catalog({ ...notComputed, where: text }))).toBe(false);
  });

  it("rejects an indicator claimed without coverage", () => {
    expect(accepts(catalog({ ...notComputed, indicators: ["sma"] }))).toBe(false);
  });

  it("rejects a chart reading claimed without coverage", () => {
    expect(accepts(catalog({ ...notComputed, chartReadings: ["support_test"] }))).toBe(false);
  });

  it("rejects a repeated technique id", () => {
    expect(accepts(catalog(technique, technique))).toBe(false);
  });

  it("rejects a repeated group id", () => {
    const value = catalog(technique);
    expect(accepts({ ...value, groups: [...value.groups, ...value.groups] })).toBe(false);
  });

  it("rejects a technique whose group the file does not list", () => {
    expect(accepts(catalog(technique, { ...technique, id: "x", group: "levels" }))).toBe(false);
  });

  it("rejects a group with no technique", () => {
    const value = catalog(technique);
    const groups = [...value.groups, { id: "levels", title: text }];
    expect(accepts({ ...value, groups })).toBe(false);
  });

  it("rejects a source that is not https", () => {
    const sources = [{ label: "Hull", url: "http://example.com" }];
    expect(accepts(catalog({ ...technique, sources }))).toBe(false);
  });
});

describe("techniqueState", () => {
  it("derives the state from coverage and planned", () => {
    expect(techniqueState(technique)).toBe("computed");
    expect(techniqueState({ ...notComputed, planned: true })).toBe("planned");
    expect(techniqueState(notComputed)).toBe("not_computed");
  });
});
