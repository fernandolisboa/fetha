import { describe, expect, it } from "vitest";

import { waitForProductionMigrations } from "./migration-gate.mjs";

const NEWEST = 2000;
const DATABASE_URL = "postgresql://user:hunter2@db.example.com/fetha";
const production = { VERCEL_ENV: "production", DATABASE_URL };
const LIMIT_MS = 25 * 60 * 1000;

function run(results, env = production) {
  const lines = [];
  const signals = [];
  const calls = { queries: 0 };
  let time = 0;
  const exitCode = waitForProductionMigrations({
    env,
    newestMigration: NEWEST,
    queryLatestApplied: (url, signal) => {
      signals.push(signal);
      const result = results[Math.min(calls.queries, results.length - 1)];
      calls.queries += 1;
      return result instanceof Error ? Promise.reject(result) : Promise.resolve(result);
    },
    now: () => time,
    sleep: (ms) => {
      time += ms;
      return Promise.resolve();
    },
    log: (line) => lines.push(line),
  });
  return exitCode.then((code) => ({
    code,
    lines,
    signals,
    queries: calls.queries,
    elapsed: time,
  }));
}

describe("waitForProductionMigrations", () => {
  it("passes at once when the newest migration is already applied", async () => {
    const result = await run(["2000"]);

    expect(result).toMatchObject({ code: 0, queries: 1, elapsed: 0 });
    expect(result.signals[0]).toBeInstanceOf(AbortSignal);
  });

  it("waits until the migration is applied and reports the elapsed time", async () => {
    const result = await run(["1000", "1000", "2000"]);

    expect(result).toMatchObject({ code: 0, queries: 3, elapsed: 10_000 });
    expect(result.lines).toHaveLength(2);
    expect(result.lines.at(-1)).toContain("10 s");
  });

  it("passes when the database is ahead of this commit", async () => {
    expect(await run(["3000"])).toMatchObject({ code: 0, queries: 1 });
  });

  it("waits while the migrations table is empty", async () => {
    expect(await run([null, "2000"])).toMatchObject({ code: 0, queries: 2 });
  });

  it("keeps polling after query errors and logs each distinct message once", async () => {
    const down = new Error("connection refused");
    const result = await run([down, down, "2000"]);

    expect(result).toMatchObject({ code: 0, queries: 3 });
    expect(result.lines.filter((line) => line.includes("connection refused"))).toHaveLength(1);
  });

  it("fails after 25 minutes, logging about once a minute", async () => {
    const result = await run(["1000"]);

    expect(result).toMatchObject({ code: 1, elapsed: LIMIT_MS });
    expect(result.lines.length).toBeGreaterThanOrEqual(25);
    expect(result.lines.length).toBeLessThanOrEqual(27);
    expect(result.lines.at(-1)).toMatch(
      /previous version stays live.*migrate-production.*redeploy/,
    );
  });

  it.each(["preview", "development", undefined])(
    "does nothing when VERCEL_ENV is %s",
    async (vercelEnv) => {
      const result = await run(["1000"], { VERCEL_ENV: vercelEnv });

      expect(result).toMatchObject({ code: 0, queries: 0 });
      expect(result.lines).toHaveLength(1);
    },
  );

  it.each([undefined, "", "hunter2 is not a url"])(
    "fails without querying or leaking when DATABASE_URL is %j",
    async (url) => {
      const result = await run(["2000"], { VERCEL_ENV: "production", DATABASE_URL: url });

      expect(result).toMatchObject({ code: 1, queries: 0 });
      expect(result.lines.join("\n")).toContain("DATABASE_URL");
      expect(result.lines.join("\n")).not.toContain("hunter2");
    },
  );

  it("redacts a connection string echoed by a query error", async () => {
    const result = await run([new Error(`not a valid URL: ${DATABASE_URL}`), "2000"]);

    expect(result.lines.join("\n")).not.toContain("hunter2");
  });
});
