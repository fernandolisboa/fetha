import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Database } from "@/db/client";

import { seedE2ERelativeStrength } from "./e2e-seed";

const latestCandle = vi.hoisted(() => vi.fn());
const replaceRanking = vi.hoisted(() => vi.fn());

vi.mock("@/modules/market-data", () => ({ latestCandle }));
vi.mock("./repository", () => ({ replaceRanking }));

const db = null as unknown as Database;
const PRODUCTION_HOST = "ep-production.example.test";

describe("seedE2ERelativeStrength", () => {
  beforeEach(() => {
    vi.stubEnv("E2E_SECRET", "secret");
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("DATABASE_PRODUCTION_HOST", PRODUCTION_HOST);
    vi.stubEnv("DATABASE_URL", "postgres://user:pass@ep-preview.example.test/db");
    latestCandle.mockReset().mockResolvedValue(null);
    replaceRanking.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("is available against a database that is not production's", async () => {
    expect(await seedE2ERelativeStrength(db, "PETR4")).toEqual({
      ok: false,
      reason: "no_market_data",
    });
  });

  it.each([
    ["a production deployment", "VERCEL_ENV", "production"],
    ["the production database", "DATABASE_URL", `postgres://user:pass@${PRODUCTION_HOST}/db`],
    ["a missing secret", "E2E_SECRET", ""],
  ])("never writes on %s", async (_case, key, value) => {
    vi.stubEnv(key, value);

    expect(await seedE2ERelativeStrength(db, "PETR4")).toEqual({
      ok: false,
      reason: "e2e_not_available",
    });
    expect(latestCandle).not.toHaveBeenCalled();
    expect(replaceRanking).not.toHaveBeenCalled();
  });
});
