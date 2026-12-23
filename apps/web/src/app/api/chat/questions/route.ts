import { after } from "next/server";

import { handleChatQuestion } from "@/modules/chat";

// One question may run for its whole deadline (480 s at high effort, docs/adr/0095) before it is
// settled. Stays under `PENDING_TTL_MS`, past which a pending question reads as interrupted.
export const maxDuration = 540;

export function POST(request: Request): Promise<Response> {
  return handleChatQuestion(request, after);
}
