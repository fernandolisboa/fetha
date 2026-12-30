import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { centavosSchema } from "@fetha/contracts";

import { StatBlocks } from "./stat-blocks";

const money = centavosSchema.parse(10000);

describe("StatBlocks", () => {
  it("names an unlimited loss in the risk color and leaves an unlimited gain uncolored", () => {
    const html = renderToStaticMarkup(
      createElement(StatBlocks, {
        netPremium: money,
        maxLoss: "unbounded",
        maxGain: "unbounded",
        breakEvens: [],
      }),
    );
    expect(html).toMatch(/style="color:var\(--danger\)">Ilimitada</);
    expect(html).toContain(">Ilimitado<");
    expect(html.match(/var\(--danger\)/g)).toHaveLength(1);
  });
});
