import { NextResponse } from "next/server";
import { engine } from "@fetha/engine";

import { isProductionDeployment, readE2ESecret } from "@/modules/auth";
import { isForexBenchmarkCaseId, runForexBenchmarkCase } from "@/modules/forex";

import { timingSafeEqualStrings } from "../verification-link/timing-safe-equal-strings";

// docs/adr/0090 section 5, "The benchmark": times one `runForexBacktest` per case so
// `/api/forex/summaries`'s real `maxDuration` can be measured on Vercel before it is narrowed
// from 300. Raised the same way the route it measures is.
export const maxDuration = 300;

// E2E-only, same guard as `/api/e2e/seed-radar`: 404 on a production deployment, without
// `E2E_SECRET`, or on a wrong `x-e2e-secret` (section 5, "Who can run it" — not an agent alone;
// every preview also sits behind Vercel Deployment Protection).
export async function GET(request: Request): Promise<Response> {
  const configuredSecret = readE2ESecret();
  if (isProductionDeployment() || !configuredSecret) {
    return new NextResponse(null, { status: 404 });
  }

  const providedSecret = request.headers.get("x-e2e-secret") ?? "";
  if (!timingSafeEqualStrings(providedSecret, configuredSecret)) {
    return new NextResponse(null, { status: 404 });
  }

  const caseParam = new URL(request.url).searchParams.get("case") ?? "";
  if (!isForexBenchmarkCaseId(caseParam)) {
    return NextResponse.json({ error: "unknown_case" }, { status: 400 });
  }

  const result = await runForexBenchmarkCase(caseParam);
  return NextResponse.json({
    case: caseParam,
    bars: result.bars,
    ms: result.ms,
    engineVersion: engine.capabilities().engineVersion,
    region: process.env.VERCEL_REGION ?? null,
    memoryMb: process.env.AWS_LAMBDA_FUNCTION_MEMORY_SIZE ?? null,
    ok: result.ok,
  });
}
