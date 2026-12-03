import { describe, expect, it } from "vitest";

import { forexSummaryErrorMessage } from "./forex-summary-error";
import { t } from "./strings";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status });
}

describe("forexSummaryErrorMessage", () => {
  it("shows the summaries-limit copy on 429", async () => {
    expect(await forexSummaryErrorMessage(jsonResponse(429, { status: "rate_limited" }))).toBe(
      t.summaries.rateLimited,
    );
  });

  it("shows the session-expired copy on 401, never the computation-failed one", async () => {
    expect(await forexSummaryErrorMessage(jsonResponse(401, { status: "unauthenticated" }))).toBe(
      t.summaries.sessionExpired,
    );
  });

  it("shows the route's own fixed message when present", async () => {
    expect(
      await forexSummaryErrorMessage(
        jsonResponse(409, { status: "not_ready", message: t.summaries.notReady }),
      ),
    ).toBe(t.summaries.notReady);
  });

  it("falls back to the generic copy when the body carries no message", async () => {
    expect(await forexSummaryErrorMessage(jsonResponse(400, { status: "unknown_strategy" }))).toBe(
      t.summaries.failed,
    );
  });

  it("falls back to the generic copy when the body is not JSON", async () => {
    expect(await forexSummaryErrorMessage(new Response("not json", { status: 500 }))).toBe(
      t.summaries.failed,
    );
  });
});
