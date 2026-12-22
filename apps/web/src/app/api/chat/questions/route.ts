import { after } from "next/server";

import { handleChatQuestion } from "@/modules/chat";

// One question may run for its whole deadline (240 s, docs/adr/0094) before it is settled.
export const maxDuration = 300;

export function POST(request: Request): Promise<Response> {
  return handleChatQuestion(request, after);
}
