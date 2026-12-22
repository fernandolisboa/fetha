import {
  checkProseCitations,
  tickerSchema,
  type AnalysisFact,
  type SessionDate,
} from "@fetha/contracts";
import { chatPrompt } from "@fetha/prompts";

import type { Database } from "@/db/client";
import { formatSessionDate } from "@/lib/format/date-time";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";

import type { ChatRepository, PastAnsweredExchange } from "./chat-repository";
import type {
  ChatMessage,
  ChatModelClient,
  ChatModelErrorReason,
  ChatModelInput,
  ChatToolCall,
  ChatToolResult,
} from "./model-client";
import type { StoredRead } from "./stored-read";
import type { ChatToolDefinition, ChatToolOutcome, PricedStructure } from "./tools/tool";
import {
  chatToolNames,
  type AskChatBody,
  type ChatFailureReason,
  type ChatProgressStep,
  type ChatRefusalCode,
  type ChatStreamEvent,
  type ChatSubject,
} from "./types";

export const MAX_TOOL_ROUNDS = 6;
export const MAX_TOOL_CALLS = 16;
export const MAX_REPLY_CHARS = 6000;
export const QUESTION_DEADLINE_MS = 240_000;
export const MAX_REPLAY_CHARS = 120_000;

const OVER_LIMIT_ERROR = "Limite de leituras desta pergunta atingido. Responda com o que já leu.";
const UNKNOWN_TOOL_ERROR = "Essa ferramenta não existe.";
const TOOL_FAILED_ERROR = "Não foi possível ler esses dados agora.";

export interface ChatSubjectData {
  subject: { kind: ChatSubject["kind"]; ticker: string; underlying: string };
  // Latest close session of the underlying.
  newestClose: SessionDate | null;
}

export type ChatRepositoryPort = Pick<
  ChatRepository,
  | "findConversation"
  | "reserve"
  | "answeredExchanges"
  | "recordCall"
  | "settle"
  | "getConversation"
  | "quota"
>;

export interface AskChatDeps {
  db: Database;
  repository: ChatRepositoryPort;
  readSubject: (subject: ChatSubject) => Promise<ChatSubjectData | null>;
  openModel: (
    modelId: string,
  ) => Promise<
    | { status: "ok"; client: ChatModelClient }
    | { status: "own_key_missing" | "own_key_unreadable" | "model_unavailable" }
  >;
  tools: readonly ChatToolDefinition[];
  now: () => Date;
  logToolFailure?: (toolName: string) => void;
}

export type AskChatResult = { status: "refused"; code: ChatRefusalCode } | { status: "settled" };

type Outcome =
  { status: "answered"; reply: string } | { status: "failed"; reason: ChatFailureReason };

interface Gathered {
  reads: StoredRead[];
  readMarketData: boolean;
  structure: PricedStructure | null;
}

interface ExecutedCall {
  result: ChatToolResult;
  name: string;
  outcome: ChatToolOutcome | null;
}

const errorReasons: Record<ChatModelErrorReason, ChatFailureReason> = {
  key_rejected: "key_rejected",
  busy: "provider_busy",
  timeout: "timeout",
  other: "provider_error",
};

function replayedExchange(
  past: PastAnsweredExchange,
  newestClose: SessionDate | null,
  keepFacts: boolean,
) {
  const expired =
    newestClose !== null && (past.newestClose === null || newestClose > past.newestClose);
  return {
    question: past.question,
    reply: past.reply,
    readAtClose: past.newestClose === null ? null : formatSessionDate(past.newestClose),
    facts:
      expired || !keepFacts
        ? null
        : past.reads.map(({ tool, ticker, facts }) => ({ tool, ticker, facts })),
  };
}

// Walks the conversation forward and, each time it passes the budget, drops the oldest facts down
// to half of it. The result for the first exchanges never depends on the later ones, and the
// prefix sent to the provider changes only at a drop (docs/adr/0094 section 12).
function dropOldFacts(exchanges: ReturnType<typeof replayedExchange>[]): void {
  const sizeOf = (exchange: ReturnType<typeof replayedExchange>) =>
    chatPrompt.renderPastQuestion(exchange).length + exchange.reply.length;
  let size = 0;
  exchanges.forEach((added, index) => {
    size += sizeOf(added);
    if (size <= MAX_REPLAY_CHARS) return;
    for (const exchange of exchanges.slice(0, index + 1)) {
      if (size <= MAX_REPLAY_CHARS / 2) return;
      if (exchange.facts === null) continue;
      size -= sizeOf(exchange);
      exchange.facts = null;
      size += sizeOf(exchange);
    }
  });
}

// The past exchanges as messages, plus what of them the figure check may trust: exactly the
// facts and context that are sent, never a past reply (docs/adr/0094 sections 5 and 6).
export function replayHistory(
  history: readonly PastAnsweredExchange[],
  newestClose: SessionDate | null,
): { messages: ChatMessage[]; known: AnalysisFact[] } {
  const exchanges = history.map((past) => replayedExchange(past, newestClose, true));
  dropOldFacts(exchanges);
  return {
    messages: exchanges.flatMap((exchange): ChatMessage[] => [
      { role: "user", text: chatPrompt.renderPastQuestion(exchange) },
      { role: "assistant", text: exchange.reply },
    ]),
    known: exchanges.flatMap((exchange): AnalysisFact[] => [
      exchange.question,
      exchange.readAtClose,
      exchange.facts,
    ]),
  };
}

function progressTicker(input: unknown): string | null {
  if (typeof input !== "object" || input === null) return null;
  const { ticker, underlying } = input as Record<string, unknown>;
  const parsed = tickerSchema.safeParse(ticker ?? underlying);
  return parsed.success ? parsed.data : null;
}

async function runCall(
  deps: AskChatDeps,
  call: ChatToolCall,
  tool: ChatToolDefinition | undefined,
  now: Date,
): Promise<ExecutedCall> {
  const failed = (content: string): ExecutedCall => ({
    name: call.name,
    outcome: null,
    result: { callId: call.id, content, isError: true },
  });
  if (!tool) return failed(UNKNOWN_TOOL_ERROR);
  try {
    const outcome = await tool.run({ db: deps.db, now }, call.input);
    return {
      name: tool.name,
      outcome,
      result: outcome.ok
        ? {
            callId: call.id,
            content: chatPrompt.renderToolFacts(outcome.facts),
            isError: false,
          }
        : { callId: call.id, content: outcome.error, isError: true },
    };
  } catch {
    (
      deps.logToolFailure ??
      ((name: string) => {
        console.error("chat tool failed", name);
      })
    )(tool.name);
    return failed(TOOL_FAILED_ERROR);
  }
}

function collect(gathered: Gathered, executed: readonly ExecutedCall[]): void {
  for (const { name, outcome } of executed) {
    const tool = chatToolNames.find((candidate) => candidate === name);
    if (!tool || !outcome?.ok) continue;
    gathered.reads.push({ tool, ticker: outcome.ticker, facts: outcome.facts });
    gathered.readMarketData ||= outcome.readsMarketData;
    if (tool === "price_structure") gathered.structure = outcome.structure;
  }
}

interface Conversation {
  client: ChatModelClient;
  messages: ChatMessage[];
  known: AnalysisFact[];
  usageId: string;
  deadline: number;
}

async function converse(
  deps: AskChatDeps,
  conversation: Conversation,
  gathered: Gathered,
  progress: (step: ChatProgressStep, ticker?: string | null) => void,
): Promise<Outcome> {
  const turn = conversation.client.open({
    system: chatPrompt.system,
    tools: deps.tools.map(({ name, description, inputSchema }) => ({
      name,
      description,
      inputSchema,
    })),
    messages: conversation.messages,
  });
  const failed = (reason: ChatFailureReason): Outcome => ({ status: "failed", reason });
  let input: ChatModelInput = { kind: "start" };
  let rounds = 0;
  let calls = 0;
  let finalAnswer = false;
  let corrected = false;

  for (;;) {
    const timeoutMs = conversation.deadline - deps.now().getTime();
    if (timeoutMs <= 0) return failed("timeout");
    const step = await turn.next(input, { timeoutMs });
    if (step.kind === "error") return failed(errorReasons[step.reason]);
    await deps.repository.recordCall(conversation.usageId, step.usage);

    switch (step.kind) {
      case "refusal":
        return failed("refusal");
      case "truncated":
        return failed("truncated");
      case "unusable":
        return failed("provider_error");
      case "tool_calls": {
        // The model was told to answer and asked for tools again.
        if (finalAnswer) return failed("provider_error");
        rounds += 1;
        const now = deps.now();
        const executed = await Promise.all(
          step.calls.map((call, index) => {
            if (calls + index >= MAX_TOOL_CALLS) {
              return Promise.resolve<ExecutedCall>({
                name: call.name,
                outcome: null,
                result: { callId: call.id, content: OVER_LIMIT_ERROR, isError: true },
              });
            }
            const tool = deps.tools.find((candidate) => candidate.name === call.name);
            if (tool) progress(tool.name, progressTicker(call.input));
            return runCall(deps, call, tool, now);
          }),
        );
        calls += step.calls.length;
        collect(gathered, executed);
        finalAnswer = rounds >= MAX_TOOL_ROUNDS || calls >= MAX_TOOL_CALLS;
        input = {
          kind: "tool_results",
          results: executed.map(({ result }) => result),
          finalAnswer,
        };
        break;
      }
      case "reply": {
        const reply = step.text.trim();
        if (reply.length === 0 || reply.length > MAX_REPLY_CHARS) return failed("provider_error");
        progress("checking");
        const check = checkProseCitations(
          { facts: { known: conversation.known, read: gathered.reads.map((read) => read.facts) } },
          [reply],
          [],
        );
        if (check.ok) return { status: "answered", reply };
        if (corrected) return failed("unverified");
        corrected = true;
        progress("correcting");
        input = { kind: "correction", text: chatPrompt.renderCorrection(check.uncitedFigures) };
        break;
      }
    }
  }
}

export async function askChat(
  deps: AskChatDeps,
  body: AskChatBody,
  onEvent: (event: ChatStreamEvent) => void,
): Promise<AskChatResult> {
  const refused = (code: ChatRefusalCode): AskChatResult => ({ status: "refused", code });
  const startedAt = deps.now();

  let subject = body.subject;
  if (body.conversationId !== null) {
    const existing = await deps.repository.findConversation(body.conversationId);
    if (!existing) return refused("not_found");
    subject = existing.subject;
  }
  const subjectData = await deps.readSubject(subject);
  if (!subjectData) return refused("not_found");
  const model = await deps.openModel(body.modelId);
  if (model.status !== "ok") return refused(model.status);

  const reserved = await deps.repository.reserve({
    conversationId: body.conversationId,
    subject,
    question: body.question,
    newestClose: subjectData.newestClose,
    promptVersion: chatPrompt.version,
    modelOptionId: body.modelId,
    now: startedAt,
  });
  if (reserved.status !== "ok") return refused(reserved.status);
  const { conversation, exchangeId, usageId } = reserved;
  onEvent({ type: "accepted", conversation, exchangeId });

  const gathered: Gathered = { reads: [], readMarketData: false, structure: null };
  const progress = (step: ChatProgressStep, ticker: string | null = null) => {
    onEvent({ type: "progress", step, ticker });
  };
  let outcome: Outcome;
  try {
    progress("thinking");
    const past = replayHistory(
      await deps.repository.answeredExchanges(conversation.id),
      subjectData.newestClose,
    );
    const today = formatSessionDate(todaySaoPauloDate(startedAt));
    const newestClose =
      subjectData.newestClose === null ? null : formatSessionDate(subjectData.newestClose);
    outcome = await converse(
      deps,
      {
        client: model.client,
        messages: [
          ...past.messages,
          {
            role: "user",
            text: chatPrompt.renderQuestion({
              question: body.question,
              subject: subjectData.subject,
              today,
              newestClose,
            }),
          },
        ],
        known: [...past.known, today, newestClose, subjectData.subject, body.question],
        usageId,
        deadline: startedAt.getTime() + QUESTION_DEADLINE_MS,
      },
      gathered,
      progress,
    );
  } catch (error) {
    console.error("chat question failed", error instanceof Error ? error.name : "Unknown");
    outcome = { status: "failed", reason: "provider_error" };
  }

  await deps.repository.settle({
    exchangeId,
    usageId,
    facts: gathered.reads,
    readMarketData: gathered.readMarketData,
    now: deps.now(),
    ...(outcome.status === "answered" ? { ...outcome, structure: gathered.structure } : outcome),
  });
  const now = deps.now();
  const [stored, quota] = await Promise.all([
    deps.repository.getConversation(conversation.id, now),
    deps.repository.quota(now),
  ]);
  const exchange = stored?.exchanges.find((candidate) => candidate.id === exchangeId);
  // Absent when the conversation was deleted while the question ran: nothing left to show.
  if (stored && exchange) {
    onEvent({ type: "settled", exchange, estimatedCostUsd: stored.estimatedCostUsd, quota });
  }
  return { status: "settled" };
}
