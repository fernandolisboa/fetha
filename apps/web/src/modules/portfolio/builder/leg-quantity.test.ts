import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { quantitySchema, tickerSchema } from "@fetha/contracts";

import { t } from "../strings";
import { readyToPrice, withQuantityDraft } from "./leg-quantity";
import { LegsTable } from "./legs-table";
import type { BuilderLeg } from "./types";

const legs: BuilderLeg[] = [
  {
    template: { role: "stock", side: "buy", ratio: 1 },
    leg: {
      role: "stock",
      side: "buy",
      ticker: tickerSchema.parse("PETR4"),
      quantity: quantitySchema.parse(100),
    },
    valuation: null,
  },
];

function type(raw: string): BuilderLeg[] {
  return withQuantityDraft(legs, 0, raw);
}

function markup(shown: BuilderLeg[]): string {
  return renderToStaticMarkup(
    createElement(LegsTable, {
      underlying: "PETR4",
      legs: shown,
      chain: [],
      spot: null,
      onChangeTicker: () => undefined,
      onChangeQuantity: () => undefined,
    }),
  );
}

describe("the builder's typed quantity", () => {
  it("reads a thousand written with its dot", () => {
    expect(readyToPrice(type("1.000"))?.[0]?.quantity).toBe(1000);
  });

  it.each(["1.", "1.00", "1,5", "", "0"])("cannot be priced or saved while it is %j", (raw) => {
    expect(readyToPrice(type(raw))).toBeNull();
  });

  it("shows what was typed and marks the field while it does not parse", () => {
    const html = markup(type("1."));
    expect(html).toContain('value="1."');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain(t.builder.invalidQuantity);
  });

  it("shows the leg's plain number when nothing was typed", () => {
    const html = markup(legs);
    expect(html).toContain('value="100"');
    expect(html).not.toContain(t.builder.invalidQuantity);
  });
});
