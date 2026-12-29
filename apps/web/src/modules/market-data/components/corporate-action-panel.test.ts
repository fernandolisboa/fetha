import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { CorporateActionPanel } from "./corporate-action-panel";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => undefined }) }));

describe("CorporateActionPanel", () => {
  it("takes the share counts as text, so 1.000 is not read as 1", () => {
    const html = renderToStaticMarkup(createElement(CorporateActionPanel, { factors: [] }));
    expect(html).not.toContain('type="number"');
    expect(html.match(/inputMode="numeric"/g)).toHaveLength(2);
  });
});
