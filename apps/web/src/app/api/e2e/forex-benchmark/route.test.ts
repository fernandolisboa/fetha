import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("GET /api/e2e/forex-benchmark", () => {
  const originalSecret = process.env.E2E_SECRET;
  const originalVercelEnv = process.env.VERCEL_ENV;

  beforeEach(() => {
    delete process.env.VERCEL_ENV;
    process.env.E2E_SECRET = "test-e2e-secret";
  });

  afterEach(() => {
    if (originalSecret === undefined) delete process.env.E2E_SECRET;
    else process.env.E2E_SECRET = originalSecret;
    if (originalVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = originalVercelEnv;
  });

  it("answers 404 on a production deployment, secret and all", async () => {
    process.env.VERCEL_ENV = "production";
    const { GET } = await import("./route");

    const response = await GET(
      new Request("http://localhost/api/e2e/forex-benchmark?case=trend-full", {
        headers: { "x-e2e-secret": "test-e2e-secret" },
      }),
    );

    expect(response.status).toBe(404);
  });

  it("answers 404 when no E2E_SECRET is configured", async () => {
    delete process.env.E2E_SECRET;
    const { GET } = await import("./route");

    const response = await GET(
      new Request("http://localhost/api/e2e/forex-benchmark?case=trend-full", {
        headers: { "x-e2e-secret": "anything" },
      }),
    );

    expect(response.status).toBe(404);
  });

  it("answers 404 on a wrong x-e2e-secret", async () => {
    const { GET } = await import("./route");

    const response = await GET(
      new Request("http://localhost/api/e2e/forex-benchmark?case=trend-full", {
        headers: { "x-e2e-secret": "wrong" },
      }),
    );

    expect(response.status).toBe(404);
  });

  it("answers 404 with no x-e2e-secret header at all", async () => {
    const { GET } = await import("./route");

    const response = await GET(
      new Request("http://localhost/api/e2e/forex-benchmark?case=trend-full"),
    );

    expect(response.status).toBe(404);
  });

  it("answers 400 for an unknown case", async () => {
    const { GET } = await import("./route");

    const response = await GET(
      new Request("http://localhost/api/e2e/forex-benchmark?case=not-a-real-case", {
        headers: { "x-e2e-secret": "test-e2e-secret" },
      }),
    );

    expect(response.status).toBe(400);
    const body: unknown = await response.json();
    expect(body).toEqual({ error: "unknown_case" });
  });

  it("answers 400 with no case at all", async () => {
    const { GET } = await import("./route");

    const response = await GET(
      new Request("http://localhost/api/e2e/forex-benchmark", {
        headers: { "x-e2e-secret": "test-e2e-secret" },
      }),
    );

    expect(response.status).toBe(400);
  });
});
