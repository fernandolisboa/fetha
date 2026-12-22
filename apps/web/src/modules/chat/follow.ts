import type { OpenChatConversationResult } from "./actions";
import type { ChatConversation } from "./types";

const DELAYS_MS = [3_000, 6_000];
const STEADY_DELAY_MS = 12_000;
const MAX_FAILURES_IN_A_ROW = 3;

export interface FollowDeps {
  open: (conversationId: string) => Promise<OpenChatConversationResult>;
  wait: (ms: number) => Promise<void>;
  alive: () => boolean;
}

export type FollowResult =
  | { kind: "settled"; conversation: ChatConversation }
  | { kind: "lost" }
  | { kind: "gone" }
  | { kind: "stopped" };

// The route keeps working after a dropped connection and stores what it settled, so the answer is
// read back from the conversation. Only the server says a question is over: it turns a dead one
// into `interrupted` by itself.
export async function followExchange(
  {
    conversationId,
    exchangeId,
    immediately = false,
  }: { conversationId: string; exchangeId: string; immediately?: boolean },
  { open, wait, alive }: FollowDeps,
): Promise<FollowResult> {
  let failures = 0;
  for (let attempt = 0; failures < MAX_FAILURES_IN_A_ROW; attempt += 1) {
    await wait(immediately && attempt === 0 ? 0 : (DELAYS_MS[attempt] ?? STEADY_DELAY_MS));
    if (!alive()) return { kind: "stopped" };
    try {
      const result = await open(conversationId);
      failures = 0;
      if (result.status !== "ok") return { kind: "gone" };
      const exchange = result.conversation.exchanges.find((item) => item.id === exchangeId);
      if (!exchange) return { kind: "gone" };
      if (exchange.state.status !== "pending") {
        return { kind: "settled", conversation: result.conversation };
      }
    } catch {
      failures += 1;
    }
  }
  return { kind: "lost" };
}
