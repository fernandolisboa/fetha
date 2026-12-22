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
import { storableFact, storableText, type StoredRead } from "./stored-read";
import type { ChatToolDefinition, ChatToolOutcome, PricedStructure } from "./tools/tool";
import {
  chatToolNames,
  type AskChatBody,
  type ChatFailureReason,
  type ChatProgressStep,
  type ChatReadSession,
  type ChatRefusalCode,
  type ChatStreamEvent,
  type ChatSubject,
} from "./types";

export const MAX_TOOL_ROUNDS = 6;
export const MAX_TOOL_CALLS = 16;
export const MAX_REPLY_CHARS = 6000;
export const QUESTION_DEADLINE_MS = 240_000;
export const CHAT_CALL_TIMEOUT_MS = 100_000;
export const MAX_REPLAY_CHARS = 120_000;

const OVER_LIMIT_ERROR = "Limite de leituras desta pergunta atingido. Responda com o que já leu.";
const UNKNOWN_TOOL_ERROR = "Essa ferramenta não existe.";
const TOOL_FAILED_ERROR = "Não foi possível ler esses dados agora.";

export interface ChatSubjectData {
  subject: { kind: ChatSubject["kind"]; ticker: string; underlying: string };
  // The newest session in the market.
  newestClose: SessionDate | null;
}

export type ChatRepositoryPort = Pick<
  ChatRepository,
  | "findConversation"
  | "reserve"
  | "answeredExchanges"
  | "recordCall"
  | "recordTimeout"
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
  structures: PricedStructure[];
  // The reply needed facts replayed from earlier questions to pass the figure check.
  usedReplayedFacts: boolean;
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

// Facts stand only while the market has not closed again and every price among them was of the
// newest session then; what cannot be told apart is left out (docs/adr/0094 section 6).
function stillCurrent(past: PastAnsweredExchange, market: SessionDate | null): boolean {
  const asked = past.newestClose;
  return (
    asked !== null &&
    asked === market &&
    past.reads.every((read) => read.session === null || read.session >= asked)
  );
}

function replayedExchange(past: PastAnsweredExchange, market: SessionDate | null) {
  const current = stillCurrent(past, market);
  return {
    question: past.question,
    reply: past.reply,
    newestClose: past.newestClose === null ? null : formatSessionDate(past.newestClose),
    facts: current ? past.reads.map(({ tool, ticker, facts }) => ({ tool, ticker, facts })) : null,
    sessions: current ? readSessions(past.reads) : [],
  };
}

function readSessions(reads: readonly StoredRead[]): ChatReadSession[] {
  return reads.flatMap(({ ticker, session }) => (session === null ? [] : [{ ticker, session }]));
}

function distinctSessions(sessions: readonly ChatReadSession[]): ChatReadSession[] {
  return [...new Map(sessions.map((read) => [`${read.ticker}:${read.session}`, read])).values()];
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
// context and facts that are sent, never a past reply (docs/adr/0094 sections 5 and 6).
export function replayHistory(
  history: readonly PastAnsweredExchange[],
  market: SessionDate | null,
): {
  messages: ChatMessage[];
  context: AnalysisFact[];
  facts: AnalysisFact[];
  sessions: ChatReadSession[];
} {
  const exchanges = history.map((past) => replayedExchange(past, market));
  dropOldFacts(exchanges);
  return {
    messages: exchanges.flatMap((exchange): ChatMessage[] => [
      { role: "user", text: chatPrompt.renderPastQuestion(exchange) },
      { role: "assistant", text: exchange.reply },
    ]),
    context: exchanges.flatMap((exchange) => [exchange.question, exchange.newestClose]),
    facts: exchanges.flatMap((exchange) => (exchange.facts === null ? [] : [exchange.facts])),
    sessions: exchanges.flatMap((exchange) => (exchange.facts === null ? [] : exchange.sessions)),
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
    const ran = await tool.run({ db: deps.db, now }, call.input);
    const outcome = ran.ok ? { ...ran, facts: storableFact(ran.facts) } : ran;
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
    const { ticker, session, facts, structure } = outcome;
    gathered.reads.push({ tool, ticker, session, facts });
    if (structure) gathered.structures.push(structure);
  }
}

// The one the reply is about: the last whose option series it all names, else the last priced.
function structureFor(
  reply: string,
  structures: readonly PricedStructure[],
): PricedStructure | null {
  const named = structures.findLast((structure) =>
    structure.legs.every(
      (leg) =>
        leg.role === "stock" || new RegExp(`(?<![A-Z0-9])${leg.ticker}(?![A-Z0-9])`).test(reply),
    ),
  );
  return named ?? structures.at(-1) ?? null;
}

interface Conversation {
  client: ChatModelClient;
  messages: ChatMessage[];
  // What the figure check trusts besides this question's reads; `replayed` apart, to tell when
  // the reply leaned on it.
  known: AnalysisFact[];
  replayed: AnalysisFact[];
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
    const step = await turn.next(input, {
      timeoutMs: Math.min(CHAT_CALL_TIMEOUT_MS, timeoutMs),
    });
    if (step.kind === "error") {
      if (step.reason === "timeout") await deps.repository.recordTimeout(conversation.usageId);
      return failed(errorReasons[step.reason]);
    }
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
        const reply = storableText(step.text).trim();
        if (reply.length === 0 || reply.length > MAX_REPLY_CHARS) return failed("provider_error");
        progress("checking");
        const checkAgainst = (replayed: readonly AnalysisFact[]) =>
          checkProseCitations(
            {
              facts: {
                known: conversation.known,
                replayed,
                read: gathered.reads.map((read) => read.facts),
              },
            },
            [reply],
            [],
          );
        const fresh = checkAgainst([]);
        const check = fresh.ok ? fresh : checkAgainst(conversation.replayed);
        if (check.ok) {
          gathered.usedReplayedFacts = !fresh.ok;
          return { status: "answered", reply };
        }
        if (corrected) return failed("unverified");
        corrected = true;
        progress("correcting");
        input = {
          kind: "correction",
          text: chatPrompt.renderCorrection(check.uncitedFigures, { canRead: !finalAnswer }),
        };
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

  const gathered: Gathered = { reads: [], structures: [], usedReplayedFacts: false };
  let replayedSessions: ChatReadSession[] = [];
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
    replayedSessions = past.sessions;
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
        known: [...past.context, today, newestClose, subjectData.subject, body.question],
        replayed: past.facts,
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

  const settlement = { exchangeId, usageId };
  try {
    await deps.repository.settle({
      ...settlement,
      facts: gathered.reads,
      sessions: distinctSessions([
        ...readSessions(gathered.reads),
        ...(gathered.usedReplayedFacts ? replayedSessions : []),
      ]),
      now: deps.now(),
      ...(outcome.status === "answered"
        ? { ...outcome, structure: structureFor(outcome.reply, gathered.structures) }
        : outcome),
    });
  } catch (error) {
    // Whatever the database refused is left behind, so the question does not stay pending.
    console.error("chat settle failed", error instanceof Error ? error.name : "Unknown");
    await deps.repository.settle({
      ...settlement,
      facts: [],
      sessions: [],
      now: deps.now(),
      status: "failed",
      reason: "provider_error",
    });
  }
  const now = deps.now();
  const [stored, quota] = await Promise.all([
    deps.repository.getConversation(conversation.id, now),
    deps.repository.quota(now),
  ]);
  const exchange = stored?.exchanges.find((candidate) => candidate.id === exchangeId);
  // Absent when the conversation was deleted while the question ran: nothing left to show.
  if (stored && exchange) {
    onEvent({ type: "settled", exchange, cost: stored.cost, quota });
  }
  return { status: "settled" };
}
