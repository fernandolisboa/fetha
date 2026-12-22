import { describe, expect, it } from "vitest";

import { chatModelOptions } from "./chat-models";
import { ModelCatalog } from "./model-catalog";

const createdAt = new Date("2026-11-01T00:00:00Z");

function catalogListing(...ids: string[]): ModelCatalog {
  return new ModelCatalog(() => Promise.resolve(ids.map((id) => ({ id, createdAt }))));
}

describe("chatModelOptions", () => {
  it("offers what the key lists, in the order sonnet, opus, haiku", async () => {
    const choices = await chatModelOptions(
      "key-a",
      catalogListing("claude-haiku-5-5", "claude-opus-6", "claude-sonnet-5-6"),
    );
    expect(choices).toEqual({
      models: [
        { id: "anthropic:sonnet", label: "Claude Sonnet 5.6" },
        { id: "anthropic:opus", label: "Claude Opus 6" },
        { id: "anthropic:haiku", label: "Claude Haiku 5.5" },
      ],
      defaultModelId: "anthropic:sonnet",
    });
  });

  it("omits a family the key does not list and defaults to the first offered", async () => {
    const choices = await chatModelOptions("key-b", catalogListing("claude-opus-5-6"));
    expect(choices.models.map((model) => model.id)).toEqual(["anthropic:opus"]);
    expect(choices.defaultModelId).toBe("anthropic:opus");
  });

  it("offers the three pinned models when the listing fails", async () => {
    const choices = await chatModelOptions(
      "key-c",
      new ModelCatalog(() => Promise.reject(new Error("down"))),
    );
    expect(choices.models.map((model) => model.label)).toEqual([
      "Claude Sonnet 5.6",
      "Claude Opus 5.6",
      "Claude Haiku 5.5",
    ]);
  });
});
