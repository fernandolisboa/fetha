import { NextResponse } from "next/server";

import { getDb } from "@/db/client";
import { postgresErrorOf } from "@/db/pg-error";
import { resolveChatModelForCurrentUser } from "@/modules/ai-models";
import {
  AccountRateLimitExceededError,
  enforceAccountRateLimit,
  readE2EChatReplay,
  readTermsGate,
  requireUser,
  UnauthenticatedError,
  type CurrentUser,
} from "@/modules/auth";

import { createAnthropicChatClient } from "./anthropic-chat-client";
import { createAnthropicWebSearcher } from "./anthropic-web-search";
import { ChatRepository } from "./chat-repository";
import { askChat, type AskChatDeps } from "./chat-service";
import {
  createE2EReplayChatClient,
  createE2EReplayWebSearcher,
  E2E_CHAT_MODEL_OPTION,
} from "./e2e-replay-client";
import { askChatBodySchema } from "./request-schema";
import { readChatSubject } from "./subject";
import { chatTools } from "./tools";
import type { AskChatBody, ChatRefusalCode, ChatStreamEvent } from "./types";

export const MAX_BODY_BYTES = 16 * 1024;
export const KEEP_ALIVE_MS = 15_000;
const ASK_RATE_LIMIT = { windowSeconds: 60, max: 10 };

const refusalStatuses: Record<ChatRefusalCode, number> = {
  unauthenticated: 401,
  terms_required: 403,
  invalid: 400,
  not_found: 404,
  subject_gone: 410,
  own_key_missing: 409,
  own_key_unreadable: 409,
  model_unavailable: 409,
  cap_reached: 409,
  rate_limited: 429,
  conversation_full: 409,
  busy: 409,
};

function refusal(code: ChatRefusalCode, status = refusalStatuses[code]): Response {
  return NextResponse.json({ code }, { status, headers: { "cache-control": "no-store" } });
}

// Counted on the bytes read, since `Content-Length` is whatever the client says it is.
async function readCappedBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    received += value.byteLength;
    if (received > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}

function parseBody(text: string): AskChatBody | null {
  try {
    const parsed = askChatBodySchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function askDeps(user: CurrentUser): AskChatDeps {
  const db = getDb();
  const now = () => new Date();
  return {
    db,
    repository: new ChatRepository(db, user),
    readSubject: (subject) => readChatSubject(db, subject, now()),
    openModel: async (modelId) => {
      if (readE2EChatReplay()) {
        return modelId === E2E_CHAT_MODEL_OPTION.id
          ? {
              status: "ok",
              client: createE2EReplayChatClient(),
              webSearcher: createE2EReplayWebSearcher(),
            }
          : { status: "model_unavailable" };
      }
      const resolution = await resolveChatModelForCurrentUser(modelId);
      if (resolution.status !== "ok") return resolution;
      return {
        status: "ok",
        client: createAnthropicChatClient({
          apiKey: resolution.apiKey,
          model: resolution.model,
          family: resolution.family,
          onRejected: resolution.markRejected,
        }),
        webSearcher: createAnthropicWebSearcher({
          apiKey: resolution.apiKey,
          model: resolution.search.model,
          onRejected: resolution.search.markRejected,
        }),
      };
    },
    tools: chatTools,
    identity: [user.name, user.email],
    now,
  };
}

// The NDJSON answer. The question runs to the end and is settled whether or not anyone is
// still reading; `keepWorking` holds the function open for that.
async function streamAnswer(
  deps: AskChatDeps,
  body: AskChatBody,
  keepWorking: (work: Promise<unknown>) => void,
): Promise<Response> {
  const encoder = new TextEncoder();
  let controller: ReadableStreamDefaultController<Uint8Array> | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(started) {
      controller = started;
    },
    cancel() {
      controller = null;
    },
  });
  const write = (line: string) => {
    controller?.enqueue(encoder.encode(line));
  };
  let onFirstEvent: () => void = () => undefined;
  const firstEvent = new Promise<"started">((resolve) => {
    onFirstEvent = () => {
      resolve("started");
    };
  });
  const work = askChat(deps, body, (event: ChatStreamEvent) => {
    write(`${JSON.stringify(event)}\n`);
    onFirstEvent();
  });

  let first: Awaited<typeof firstEvent> | Awaited<typeof work>;
  try {
    first = await Promise.race([firstEvent, work]);
  } catch (error) {
    // A database error's message carries the bound values, the question among them.
    console.error(
      "chat question failed to start",
      postgresErrorOf(error)?.code ?? (error instanceof Error ? error.name : "Unknown"),
    );
    return NextResponse.json({}, { status: 500, headers: { "cache-control": "no-store" } });
  }
  if (first !== "started" && first.status === "refused") return refusal(first.code);

  const keepAlive = setInterval(() => {
    write("\n");
  }, KEEP_ALIVE_MS);
  keepWorking(
    work
      .catch((error: unknown) => {
        console.error("chat answer failed", error instanceof Error ? error.name : "Unknown");
      })
      .finally(() => {
        clearInterval(keepAlive);
        controller?.close();
        controller = null;
      }),
  );
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store",
    },
  });
}

export async function handleChatQuestion(
  request: Request,
  keepWorking: (work: Promise<unknown>) => void,
): Promise<Response> {
  // Same rule as the other cookie-authenticated routes (docs/adr/0027).
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin" && site !== "none") return refusal("invalid", 403);

  let user: CurrentUser;
  try {
    user = await requireUser();
  } catch (error) {
    if (error instanceof UnauthenticatedError) return refusal("unauthenticated");
    throw error;
  }

  const text = await readCappedBody(request);
  if (text === null) return refusal("invalid", 413);
  const body = parseBody(text);
  if (!body) return refusal("invalid");

  const db = getDb();
  if ((await readTermsGate(db, user)).state !== "current") return refusal("terms_required");
  try {
    await enforceAccountRateLimit(db, user.email, "chat/ask", ASK_RATE_LIMIT);
  } catch (error) {
    if (error instanceof AccountRateLimitExceededError) return refusal("rate_limited");
    throw error;
  }

  return streamAnswer(askDeps(user), body, keepWorking);
}
