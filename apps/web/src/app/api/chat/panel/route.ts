import { answerSignedInRead } from "@/modules/auth";
import { loadChatPanel } from "@/modules/chat";

export async function GET(request: Request): Promise<Response> {
  return answerSignedInRead(request, async (user) => ({ body: await loadChatPanel(user) }));
}
