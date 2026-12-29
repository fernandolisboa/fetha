import { describe, expect, it } from "vitest";

import { currentSection } from "./section";

const ids = ["grafico", "expectativa", "leitura"];

describe("currentSection", () => {
  it("takes the first section on screen, in page order", () => {
    expect(currentSection(ids, new Set(["leitura", "expectativa"]), "grafico")).toBe("expectativa");
  });

  it("keeps the last one between two sections", () => {
    expect(currentSection(ids, new Set(), "expectativa")).toBe("expectativa");
  });
});
