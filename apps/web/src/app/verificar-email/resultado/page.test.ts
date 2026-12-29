import { describe, expect, it, vi } from "vitest";

vi.mock("@/db/client", () => ({ getDb: () => ({}) }));
vi.mock("@/modules/auth", async () => ({
  t: (await vi.importActual<typeof import("@/modules/auth/strings")>("@/modules/auth/strings")).t,
}));

import { generateMetadata } from "./page";

describe("the title of the verification result", () => {
  it.each([
    [{}, "Fetha · E-mail confirmado"],
    [{ error: "INVALID_TOKEN" }, "Fetha · Não foi possível confirmar seu e-mail"],
  ])("for %j is %s", async (searchParams, title) => {
    await expect(
      generateMetadata({ searchParams: Promise.resolve(searchParams) }),
    ).resolves.toEqual({ title });
  });
});
