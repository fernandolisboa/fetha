"use server";

import { getDb } from "@/db/client";
import { forCurrentUser, withAuthenticatedAction } from "@/modules/auth";

import { ChatRepository } from "./chat-repository";
import { chatIdSchema, chatTitleSchema } from "./request-schema";

export type RenameChatConversationResult =
  { status: "ok"; title: string } | { status: "invalid" | "not_found" };
export type DeleteChatConversationResult = { status: "ok" } | { status: "not_found" };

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
