import { answerSignedInRead } from "@/modules/auth";
import { openChatConversation } from "@/modules/chat";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
): Promise<Response> {
  return answerSignedInRead(request, async (user) => {
    const result = await openChatConversation(user, (await params).id);
    return result.status === "ok" ? { body: result.conversation } : { status: 404, body: result };
  });
}
