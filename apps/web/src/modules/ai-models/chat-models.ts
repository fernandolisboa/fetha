import type { ModelFamily } from "@fetha/contracts";
import { webSearchFamily } from "@fetha/prompts";

import { modelDisplayName } from "./display-name";
import { defaultModelCatalog, type ModelCatalog } from "./model-catalog";
import { matchModelId } from "./model-id";
import {
  billableOwnKey,
  readCurrentUserAiSettings,
  resolveListedModel,
} from "./resolve-analysis-model";

// The order the panel lists them in, and the default is the first one offered.
const CHAT_FAMILIES: readonly ModelFamily[] = ["sonnet", "opus", "haiku"];

export interface ChatModelChoice {
  id: string;
  label: string;
}

export interface ChatModelChoices {
  models: ChatModelChoice[];
  defaultModelId: string;
}

function optionId(family: ModelFamily): string {
  return `anthropic:${family}`;
}

// Only the user's own key lists here: the chat is billed to it, so it offers what that key sees.
async function offeredFamilies(
  apiKey: string,
  catalog: Pick<ModelCatalog, "listing">,
): Promise<readonly ModelFamily[]> {
  const listed = new Set(
    (await catalog.listing(apiKey)).map((model) => matchModelId(model.id)?.family),
  );
  const offered = CHAT_FAMILIES.filter((family) => listed.has(family));
  return offered.length > 0 ? offered : CHAT_FAMILIES;
}

export async function chatModelOptions(
  apiKey: string,
  catalog: Pick<ModelCatalog, "listing" | "resolveModel"> = defaultModelCatalog,
): Promise<ChatModelChoices> {
  const families = await offeredFamilies(apiKey, catalog);
  const models = await Promise.all(
    families.map(async (family) => ({
      id: optionId(family),
      label: modelDisplayName(await catalog.resolveModel(family, apiKey)),
    })),
  );
  return { models, defaultModelId: models[0]?.id ?? optionId("sonnet") };
}

export async function listChatModelsForCurrentUser(): Promise<
  | ({ status: "ready" } & ChatModelChoices)
  | { status: "own_key_missing" }
  | { status: "own_key_unreadable" }
> {
  const { ownKey } = await readCurrentUserAiSettings();
  const billable = billableOwnKey(ownKey);
  if (billable.status !== "ok") {
    return billable;
  }
  return { status: "ready", ...(await chatModelOptions(billable.apiKey)) };
}

export type ChatModelResolution =
  | {
      status: "ok";
      apiKey: string;
      model: string;
      family: ModelFamily;
      markRejected: (modelId: string) => void;
      // What runs a web search, on the same key (docs/adr/0098).
      search: { model: string; markRejected: (modelId: string) => void };
    }
  | { status: "own_key_missing" }
  | { status: "own_key_unreadable" }
  | { status: "model_unavailable" };

export async function resolveChatModelForCurrentUser(
  requested: string,
): Promise<ChatModelResolution> {
  const { ownKey } = await readCurrentUserAiSettings();
  const billable = billableOwnKey(ownKey);
  if (billable.status !== "ok") {
    return billable;
  }
  const families = await offeredFamilies(billable.apiKey, defaultModelCatalog);
  const family = families.find((candidate) => optionId(candidate) === requested);
  if (!family) {
    return { status: "model_unavailable" };
  }
  const [resolved, search] = await Promise.all([
    resolveListedModel(family, billable.apiKey),
    resolveListedModel(webSearchFamily, billable.apiKey),
  ]);
  return { status: "ok", apiKey: billable.apiKey, family, ...resolved, search };
}
