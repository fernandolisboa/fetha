import { eq } from "drizzle-orm";

import type { DataExportTables } from "@/lib/data-export";
import { UserScopedRepository } from "@/lib/user-scoped-repository";

import { chatConversations, chatExchanges, chatUsage } from "./schema";

export class ChatDataExport extends UserScopedRepository {
  async tables(): Promise<DataExportTables> {
    const [conversations, exchanges, usage] = await Promise.all([
      this.db.select().from(chatConversations).where(eq(chatConversations.userId, this.userId)),
      this.db.select().from(chatExchanges).where(eq(chatExchanges.userId, this.userId)),
      this.db.select().from(chatUsage).where(eq(chatUsage.userId, this.userId)),
    ]);
    return {
      chat_conversations: conversations,
      chat_exchanges: exchanges,
      chat_usage: usage,
    };
  }
}
