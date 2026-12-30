import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("../actions", () => ({ triggerNightlyJobAction: vi.fn() }));

import { nightlyStrings, t } from "../strings";
import { NightlyTriggerPanel, RunningHint } from "./nightly-trigger-panel";

const hint = (pending: boolean) => renderToStaticMarkup(createElement(RunningHint, { pending }));

describe("the manual run's waiting line", () => {
  it("says how long it takes while the run is pending", () => {
    expect(hint(true)).toContain(t.panel.runningHint);
    expect(nightlyStrings.en.panel.runningHint).toBe(
      "This can take about 5 minutes. The result shows up here when it ends.",
    );
    expect(t.panel.runningHint).toBe(
      "Pode levar cerca de 5 minutos. O resultado aparece aqui quando terminar.",
    );
  });

  it("keeps an empty, hidden status region mounted before anything runs", () => {
    const html = renderToStaticMarkup(createElement(NightlyTriggerPanel));

    expect(html).toMatch(/<p role="status" class="[^"]*empty:hidden[^"]*"><\/p>/);
    expect(hint(false)).toMatch(/<p role="status"[^>]*><\/p>/);
  });
});
