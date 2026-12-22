import { getDb } from "@/db/client";
import { forCurrentUser } from "@/modules/auth";

import { ChatRepository } from "./chat-repository";
import type { PricedStructure } from "./tools/tool";

export async function getMyChatStructureLot(exchangeId: string): Promise<PricedStructure | null> {
  const repository = await forCurrentUser(getDb(), ChatRepository);
  return repository.pricedStructureOf(exchangeId);
}
