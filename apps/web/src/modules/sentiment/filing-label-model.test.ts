import type Anthropic from "@anthropic-ai/sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { createAnthropicFilingLabelClient, replyFromMessage } from "./filing-label-model";

function message(stopReason: Anthropic.Message["stop_reason"], text: string): Anthropic.Message {
  return {
    id: "msg_1",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content: [{ type: "text", text, citations: null }],
    stop_reason: stopReason,
    stop_sequence: null,
    usage: { input_tokens: 1800, output_tokens: 60 },
  } as Anthropic.Message;
}

const usage = { inputTokens: 1800, outputTokens: 60 };

describe("replyFromMessage", () => {
  it("parses the JSON a finished reply carries, with the model and usage", () => {
    const label = { topic: "dividends", tone: "positive", summary: "Proventos aprovados." };
    expect(replyFromMessage(message("end_turn", JSON.stringify(label)))).toEqual({
      kind: "parsed",
      output: label,
      model: "claude-haiku-5-5",
      usage,
    });
  });

  it("passes on text that is not JSON as nothing, for the contract to reject", () => {
    expect(replyFromMessage(message("end_turn", "Sure! Here is the label"))).toMatchObject({
      kind: "parsed",
      output: null,
    });
  });

  it("keeps a refusal and a cut-off reply apart from a parsed one", () => {
    expect(replyFromMessage(message("refusal", ""))).toEqual({
      kind: "refusal",
      model: "claude-haiku-5-5",
      usage,
    });
    expect(replyFromMessage(message("max_tokens", '{"topic":'))).toEqual({
      kind: "incomplete",
      model: "claude-haiku-5-5",
      usage,
    });
    expect(replyFromMessage(message("tool_use", ""))).toMatchObject({ kind: "incomplete" });
  });
});

describe("createAnthropicFilingLabelClient at the run's deadline", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const request = {
    pdf: new Uint8Array([1, 2, 3]),
    inputs: {
      companyName: "Empresa X",
      category: "material_fact",
      kind: null,
      subject: "Dividendos",
      deliveredOn: "2026-10-17",
    },
  } as const;

  function aborted(signal: AbortSignal | null | undefined, fail: (error: Error) => void) {
    signal?.addEventListener("abort", () => {
      fail(new DOMException("aborted", "AbortError"));
    });
  }

  const neverAnswers: typeof fetch = (_url, init) =>
    new Promise((_resolve, reject) => {
      aborted(init?.signal, reject);
    });
  const stallsAfterHeaders: typeof fetch = (_url, init) =>
    Promise.resolve(
      new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            aborted(init?.signal, (error) => {
              controller.error(error);
            });
          },
        }),
        { headers: { "content-type": "application/json" } },
      ),
    );
  // Ignores the signal, so the 400 arrives after the deadline and asks for the pinned retry.
  const refusesLate: typeof fetch = () =>
    new Promise((resolve) => {
      setTimeout(() => {
        resolve(new Response("{}", { status: 400 }));
      }, 100);
    });

  it.each([
    ["a request that never answers", neverAnswers],
    ["a body that stalls after the headers", stallsAfterHeaders],
    ["a refusal that lands too late to retry", refusesLate],
  ])("ends out_of_time on %s, after one request", async (_case, impl) => {
    const fetchImpl = vi.fn(impl);
    vi.stubGlobal("fetch", fetchImpl);
    const client = createAnthropicFilingLabelClient("sk-ant-fake", "claude-haiku-6");

    const reply = await client.label({ ...request, deadlineAt: Date.now() + 50 });

    expect(reply).toEqual({ kind: "out_of_time" });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
