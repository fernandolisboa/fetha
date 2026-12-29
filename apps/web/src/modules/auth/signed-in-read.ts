import { NextResponse } from "next/server";

import { isCrossSite } from "@/lib/cross-site";

import { requireUser, UnauthenticatedError, type CurrentUser } from "./session";

// The GET behind a read the client fetches, so it does not wait in the page's Server Action queue.
export async function answerSignedInRead(
  request: Request,
  read: (user: CurrentUser) => Promise<{ status?: number; body: unknown }>,
): Promise<Response> {
  const headers = { "cache-control": "no-store" };
  if (isCrossSite(request)) {
    return NextResponse.json({ status: "cross_site" }, { status: 403, headers });
  }
  let user: CurrentUser;
  try {
    user = await requireUser();
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      return NextResponse.json({ status: "unauthenticated" }, { status: 401, headers });
    }
    throw error;
  }
  const { status = 200, body } = await read(user);
  return NextResponse.json(body, { status, headers });
}
