import { getDb } from "@/db/client";
import { listChatModelsForCurrentUser } from "@/modules/ai-models";
import { recordAccess } from "@/modules/audit";
import { readE2EChatReplay, type CurrentUser } from "@/modules/auth";

import { ChatRepository, type StoredConversation } from "./chat-repository";
import { E2E_CHAT_MODEL_OPTION } from "./e2e-replay-client";
import { chatIdSchema } from "./request-schema";
import type {
  ChatConversation,
  ChatPanelData,
  ChatSubject,
  OpenChatConversationResult,
} from "./types";

async function offeredModels(): ReturnType<typeof listChatModelsForCurrentUser> {
  if (readE2EChatReplay()) {
    return {
      status: "ready",
      models: [{ ...E2E_CHAT_MODEL_OPTION }],
      defaultModelId: E2E_CHAT_MODEL_OPTION.id,
    };
  }
  return listChatModelsForCurrentUser();
}

// Every conversation of the user, whatever is on screen: the panel orders them itself.
export async function loadChatPanel(user: CurrentUser): Promise<ChatPanelData> {
  const repository = new ChatRepository(getDb(), user);
  const [conversations, quota, models] = await Promise.all([
    repository.listConversations(),
    repository.quota(new Date()),
    offeredModels(),
  ]);
  return { conversations, quota, ...models };
}

function toConversation(
  stored: StoredConversation,
  offered: readonly { id: string }[],
): ChatConversation {
  const { summary, exchanges, cost, lastModelOptionId } = stored;
  return {
    ...summary,
    exchanges,
    cost,
    modelOptionId: offered.some((model) => model.id === lastModelOptionId)
      ? lastModelOptionId
      : null,
  };
}

function isAboutOwnOperation(kind: ChatSubject["kind"]): boolean {
  switch (kind) {
    case "held_operation":
    case "contemplated_operation":
    case "draft_operation":
      return true;
    case "asset":
    case "option":
    case "exchange_rate":
    case "suggestion":
      return false;
  }
}

export async function openChatConversation(
  user: CurrentUser,
  id: string,
): Promise<OpenChatConversationResult> {
  const parsed = chatIdSchema.safeParse(id);
  if (!parsed.success) return { status: "not_found" };
  const repository = new ChatRepository(getDb(), user);
  const stored = await repository.getConversation(parsed.data, new Date());
  if (!stored) return { status: "not_found" };
  if (isAboutOwnOperation(stored.summary.subject.kind)) await recordAccess("portfolio_read");
  const models = await offeredModels();
  return {
    status: "ok",
    conversation: toConversation(stored, models.status === "ready" ? models.models : []),
  };
}
