import { NextResponse } from "next/server";

import { requireUser, UnauthenticatedError } from "@/modules/auth";
import { forexNow, handleForexSummaryRequest } from "@/modules/forex";

// One `runForexBacktest` per request (docs/adr/0090 section 5, "The benchmark"), the worst
// catalog case measured at about 10 s on the development machine: 300 is the most a function
// may run on the team's plan and stays until `/api/e2e/forex-benchmark` measures the real figure
// on Vercel and a follow-up commit narrows it (section 5, "Who can run it").
export const maxDuration = 300;

const MAX_BODY_BYTES = 1024;

// Measured on the bytes actually read from the stream, never on the `Content-Length` header
// alone: a client can send any header it likes, or none, over a chunked body.
async function readCappedBody(
  request: Request,
): Promise<{ status: "ok"; text: string } | { status: "too_large" }> {
  const reader = request.body?.getReader();
  if (!reader) return { status: "ok", text: "" };

  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    received += value.byteLength;
    if (received > MAX_BODY_BYTES) {
      await reader.cancel();
      return { status: "too_large" };
    }
    chunks.push(value);
  }

  const buffer = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    buffer.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { status: "ok", text: new TextDecoder().decode(buffer) };
}

export async function POST(request: Request): Promise<Response> {
  let user;
  try {
    user = await requireUser();
  } catch (error) {
    if (error instanceof UnauthenticatedError) {
      return NextResponse.json({ status: "unauthenticated" }, { status: 401 });
    }
    throw error;
  }

  const body = await readCappedBody(request);
  if (body.status === "too_large") {
    return NextResponse.json({ status: "too_large" }, { status: 413 });
  }

  let parsedBody: unknown;
  try {
    parsedBody = body.text.length === 0 ? {} : JSON.parse(body.text);
  } catch {
    return NextResponse.json({ status: "invalid_json" }, { status: 400 });
  }

  const result = await handleForexSummaryRequest(user, parsedBody, await forexNow());
  return NextResponse.json(result.body, { status: result.httpStatus });
}
