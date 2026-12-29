import { fetchSignedIn } from "@/modules/auth/client";

import type { ChatPanelData, OpenChatConversationResult } from "./types";
import { conversationSchema, panelDataSchema } from "./wire-schema";

async function json(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error(`chat read answered ${String(response.status)}`);
  return response.json();
}

export async function fetchChatPanel(): Promise<ChatPanelData> {
  return panelDataSchema.parse(await json(await fetchSignedIn("/api/chat/panel")));
}

export async function fetchChatConversation(id: string): Promise<OpenChatConversationResult> {
  const response = await fetchSignedIn(`/api/chat/conversations/${encodeURIComponent(id)}`);
  if (response.status === 404) return { status: "not_found" };
  return { status: "ok", conversation: conversationSchema.parse(await json(response)) };
}
