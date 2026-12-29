import { NextResponse } from "next/server";

import { isCrossSite } from "@/lib/cross-site";
import { requireUser, UnauthenticatedError } from "@/modules/auth";
import { handlePaperEquityCurveRequest } from "@/modules/portfolio";

// docs/adr/0092 "Performance budget": 500 sessions of a 4-leg operation build in under 8 s; the
// curve has its own route so the Carteira page never waits on it.
export const maxDuration = 60;

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  if (isCrossSite(request)) {
    return NextResponse.json({ status: "cross_site" }, { status: 403 });
  }
  let user;
  try {
    user = await requireUser();
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      return NextResponse.json({ status: "unauthenticated" }, { status: 401 });
    }
    throw error;
  }
  const { id } = await params;
  const result = await handlePaperEquityCurveRequest(user, id, new Date());
  return NextResponse.json(result.body, {
    status: result.httpStatus,
    headers: { "cache-control": "no-store" },
  });
}
