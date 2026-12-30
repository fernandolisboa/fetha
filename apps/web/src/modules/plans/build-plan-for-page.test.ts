import { redirect } from "next/navigation";
import { afterEach, describe, expect, it, vi } from "vitest";

const buildPlanAction = vi.hoisted(() => vi.fn());
vi.mock("./actions", () => ({ buildPlanAction }));

import { buildPlanForPage } from "./build-plan-for-page";

const input = { kind: "suggestion", suggestionId: "s1" } as const;

afterEach(() => {
  vi.restoreAllMocks();
});

describe("buildPlanForPage", () => {
  it("answers an outcome when the build throws, so the page never loses the plan on screen", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    buildPlanAction.mockRejectedValueOnce(new Error("connection terminated"));

    await expect(buildPlanForPage(input)).resolves.toEqual({
      status: "error",
      error: "unavailable",
    });
  });

  it("lets a redirect to the sign-in page through", async () => {
    buildPlanAction.mockImplementationOnce(() => redirect("/entrar"));

    await expect(buildPlanForPage(input)).rejects.toThrow("NEXT_REDIRECT");
  });
});
