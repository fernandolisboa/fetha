import { describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));

import { setForexStudySettingsAction } from "./actions";

describe("setForexStudySettingsAction", () => {
  it("answers 'invalid' for a malformed decimal, before any session or rate limit", async () => {
    await expect(setForexStudySettingsAction({ spreadPips: "x" })).resolves.toEqual({
      status: "error",
      error: "invalid",
    });
    await expect(
      setForexStudySettingsAction({ pairOverrides: { EURUSD: { spreadPips: "" } } }),
    ).resolves.toEqual({ status: "error", error: "invalid" });
  });
});
