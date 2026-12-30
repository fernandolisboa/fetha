import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { riskUsedText, StatBlock } from "./plan-parts";

describe("riskUsedText", () => {
  it("says the limit is exceeded without bound, in the risk color", () => {
    const unbounded = { text: "Acima de qualquer limite", color: "var(--danger)" };
    expect(riskUsedText("unbounded", 100000)).toEqual(unbounded);
    expect(riskUsedText("unbounded", 0)).toEqual(unbounded);
  });

  it("keeps the dash for a bounded loss with no risk limit", () => {
    expect(riskUsedText(5000, 0)).toEqual({ text: "—" });
  });

  it("prints the share of the limit a bounded loss uses", () => {
    expect(riskUsedText(50000, 100000)).toEqual({ text: "50%" });
  });
});

describe("StatBlock", () => {
  it("colors its value when asked", () => {
    const html = renderToStaticMarkup(
      createElement(StatBlock, { label: "L", value: "V", valueColor: "var(--danger)" }),
    );
    expect(html).toContain('style="color:var(--danger)">V<');
  });
});
