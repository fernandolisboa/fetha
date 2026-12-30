import { describe, expect, it } from "vitest";
import { centavosSchema } from "@fetha/contracts";

import { formatBRL } from "@/lib/format/brl";

import { maxLossFigure } from "./max-loss";

describe("maxLossFigure", () => {
  it("names an unlimited loss in the risk color", () => {
    expect(maxLossFigure("unbounded")).toEqual({ text: "Ilimitada", color: "var(--danger)" });
  });

  it("formats a bounded loss, uncolored", () => {
    const value = centavosSchema.parse(300000);
    expect(maxLossFigure(value)).toEqual({ text: formatBRL(value) });
  });
});
