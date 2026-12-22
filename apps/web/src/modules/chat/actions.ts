"use server";

import { getDb } from "@/db/client";
import { listChatModelsForCurrentUser } from "@/modules/ai-models";
import { forCurrentUser, readE2EChatReplay, withAuthenticatedAction } from "@/modules/auth";

import { ChatRepository, type StoredConversation } from "./chat-repository";
import { E2E_CHAT_MODEL_OPTION } from "./e2e-replay-client";
import { askChatBodySchema, chatIdSchema, chatTitleSchema } from "./request-schema";
import type { ChatConversation, ChatPanelData, ChatSubject } from "./types";

export type OpenChatConversationResult =
  { status: "ok"; conversation: ChatConversation } | { status: "not_found" };
export type RenameChatConversationResult =
  { status: "ok"; title: string } | { status: "invalid" | "not_found" };
export type DeleteChatConversationResult = { status: "ok" } | { status: "not_found" };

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

// Every conversation of the user, whatever is on screen: the panel orders them by `subject`.
export async function loadChatPanelAction(subject: ChatSubject): Promise<ChatPanelData> {
  askChatBodySchema.shape.subject.parse(subject);
  return withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), ChatRepository);
    const [conversations, quota, models] = await Promise.all([
      repository.listConversations(),
      repository.quota(new Date()),
      offeredModels(),
    ]);
    return { conversations, quota, ...models };
  });
}

function toConversation(
  stored: StoredConversation,
  offered: readonly { id: string }[],
): ChatConversation {
  const { summary, exchanges, estimatedCostUsd, lastModelOptionId } = stored;
  return {
    ...summary,
    exchanges,
    estimatedCostUsd,
    modelOptionId: offered.some((model) => model.id === lastModelOptionId)
      ? lastModelOptionId
      : null,
  };
}

export async function openChatConversationAction(id: string): Promise<OpenChatConversationResult> {
  const parsed = chatIdSchema.safeParse(id);
  if (!parsed.success) return { status: "not_found" };
  return withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), ChatRepository);
    const stored = await repository.getConversation(parsed.data, new Date());
    if (!stored) return { status: "not_found" };
    const models = await offeredModels();
    return {
      status: "ok",
      conversation: toConversation(stored, models.status === "ready" ? models.models : []),
    };
  });
}

export async function renameChatConversationAction(
  id: string,
  title: string,
): Promise<RenameChatConversationResult> {
  const parsedId = chatIdSchema.safeParse(id);
  if (!parsedId.success) return { status: "not_found" };
  const parsedTitle = chatTitleSchema.safeParse(title);
  if (!parsedTitle.success) return { status: "invalid" };
  return withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), ChatRepository);
    return (await repository.renameConversation(parsedId.data, parsedTitle.data))
      ? { status: "ok", title: parsedTitle.data }
      : { status: "not_found" };
  });
}

export async function deleteChatConversationAction(
  id: string,
): Promise<DeleteChatConversationResult> {
  const parsed = chatIdSchema.safeParse(id);
  if (!parsed.success) return { status: "not_found" };
  return withAuthenticatedAction(async () => {
    const repository = await forCurrentUser(getDb(), ChatRepository);
    return (await repository.deleteConversation(parsed.data))
      ? { status: "ok" }
      : { status: "not_found" };
  });
}
