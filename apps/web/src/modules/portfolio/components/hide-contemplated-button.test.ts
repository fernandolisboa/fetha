import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { t } from "../strings";

vi.mock("../operations-actions", () => ({ hideOperationAction: vi.fn() }));
vi.mock("next/navigation", () => ({ unstable_rethrow: vi.fn() }));

const { HideContemplatedButton } = await import("./hide-contemplated-button");

describe("HideContemplatedButton (#555)", () => {
  it("offers to take the operation out of the list", () => {
    const html = renderToStaticMarkup(
      createElement(HideContemplatedButton, { id: "c1", underlying: "PETR4", headingId: "h" }),
    );
    expect(html).toContain(`>${t.list.hide}</button>`);
    expect(html).toContain(`aria-label="${t.list.hideNamed("PETR4")}"`);
  });
});
