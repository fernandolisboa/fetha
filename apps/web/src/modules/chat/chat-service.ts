import { tickerSchema, type AnalysisFact, type SessionDate } from "@fetha/contracts";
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
  ChatWebSearcher,
} from "./model-client";
import { checkReply } from "./reply-check";
import { storableFact, storableText, type StoredRead } from "./stored-read";
import { storedWebSearchSchema, type StoredWebSearch, type StoredWebSource } from "./stored-web";
import type { ChatToolDefinition, ChatToolOutcome, PricedStructure } from "./tools/tool";
import {
  chatToolNames,
  MAX_WEB_SEARCHES,
  type AskChatBody,
  type ChatFailureReason,
  type ChatProgressStep,
  type ChatReadSession,
  type ChatRefusalCode,
  type ChatStreamEvent,
  type ChatSubject,
} from "./types";
import { runWebSearch, searchTool, sourceFact, type WebSearchRun } from "./web-search";

export const MAX_TOOL_ROUNDS = 6;
export const MAX_TOOL_CALLS = 16;
export const MAX_REPLY_CHARS = 6000;
export const QUESTION_DEADLINE_MS = 240_000;
export const CHAT_CALL_TIMEOUT_MS = 100_000;
export const MAX_REPLAY_CHARS = 120_000;
export const WEB_SEARCH_TIMEOUT_MS = 45_000;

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
  | "recordWebSearch"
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
    | { status: "ok"; client: ChatModelClient; webSearcher: ChatWebSearcher }
    | { status: "own_key_missing" | "own_key_unreadable" | "model_unavailable" }
  >;
  tools: readonly ChatToolDefinition[];
  // The account's name and e-mail, which no search query may hold.
  identity: readonly string[];
  now: () => Date;
  logToolFailure?: (toolName: string) => void;
}

export type AskChatResult = { status: "refused"; code: ChatRefusalCode } | { status: "settled" };

type Outcome =
  { status: "answered"; reply: string } | { status: "failed"; reason: ChatFailureReason };

interface Gathered {
  reads: StoredRead[];
  structures: PricedStructure[];
  searches: StoredWebSearch[];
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

// Facts stand only while the market has not closed again and every read of market data reached
// that close: a series that had not traded may be beside a newer price, never alone. What cannot
// be told apart is left out (docs/adr/0095 section 6).
function stillCurrent(past: PastAnsweredExchange, market: SessionDate | null): boolean {
  const asked = past.newestClose;
  return (
    asked !== null &&
    asked === market &&
    past.reads.every(
      (read) => read.sessions.length === 0 || read.sessions.some(({ session }) => session >= asked),
    )
  );
}

function replayedExchange(past: PastAnsweredExchange, market: SessionDate | null) {
  const current = stillCurrent(past, market);
  const sources = current ? past.webSearches.flatMap((search) => search.sources) : [];
  return {
    question: past.question,
    reply: past.reply,
    newestClose: past.newestClose === null ? null : formatSessionDate(past.newestClose),
    facts: current ? past.reads.map(({ tool, ticker, facts }) => ({ tool, ticker, facts })) : null,
    web: sources.map(sourceFact),
    reads: current ? past.reads : [],
    sources,
  };
}

function names(reply: string, ticker: string): boolean {
  return new RegExp(`(?<![A-Z0-9])${ticker}(?![A-Z0-9])`).test(reply);
}

// The dates the app prints under a reply: for each read behind it, the tickers the reply names,
// or the read's first when it names none. `byRecency` goes from the oldest reads to this
// question's, and a newer group's date for a ticker replaces an older one's.
function sessionsBehind(
  reply: string,
  byRecency: readonly (readonly StoredRead[])[],
): ChatReadSession[] {
  const dates = new Map<string, ChatReadSession["session"]>();
  for (const reads of byRecency) {
    const together = new Map<string, ChatReadSession["session"]>();
    for (const { sessions } of reads) {
      const named = sessions.filter(({ ticker }) => names(reply, ticker));
      for (const { ticker, session } of named.length > 0 ? named : sessions.slice(0, 1)) {
        const known = together.get(ticker);
        if (known === undefined || session > known) together.set(ticker, session);
      }
    }
    for (const [ticker, session] of together) dates.set(ticker, session);
  }
  return [...dates].map(([ticker, session]) => ({ ticker, session }));
}

// Walks the conversation forward and, each time it passes the budget, drops the oldest facts down
// to half of it. The result for the first exchanges never depends on the later ones, and the
// prefix sent to the provider changes only at a drop (docs/adr/0095 section 12).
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
      exchange.sources = [];
      size += sizeOf(exchange);
    }
  });
}

// The past exchanges as messages, plus what of them the figure check may trust: exactly the
// context and facts that are sent, never a past reply (docs/adr/0095 sections 5 and 6).
export function replayHistory(
  history: readonly PastAnsweredExchange[],
  market: SessionDate | null,
): {
  messages: ChatMessage[];
  context: AnalysisFact[];
  facts: AnalysisFact[];
  // The reads whose facts are sent, one group per exchange, oldest first.
  reads: StoredRead[][];
  // The web sources that are sent with them.
  sources: StoredWebSource[];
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
    reads: exchanges.flatMap((exchange) => (exchange.facts === null ? [] : [exchange.reads])),
    sources: exchanges.flatMap((exchange) => exchange.sources),
  };
}

// Ids stay unique in a conversation, facts left out or not (docs/adr/0098 section 6).
function lastSourceNumber(history: readonly PastAnsweredExchange[]): number {
  return history
    .flatMap((past) => past.webSearches.flatMap((search) => search.sources))
    .reduce((highest, { id }) => Math.max(highest, Number(id.slice(1))), 0);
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
    const { ticker, sessions, facts, structure } = outcome;
    gathered.reads.push({ tool, ticker, sessions, facts });
    if (structure) gathered.structures.push(structure);
  }
}

// The one the reply is about: the last whose option series it all names, else the last priced.
// A stock alone is only the structure when nothing with an option was priced.
function structureFor(
  reply: string,
  structures: readonly PricedStructure[],
): PricedStructure | null {
  const optionsOf = ({ legs }: PricedStructure) => legs.filter((leg) => leg.role !== "stock");
  const withOptions = structures.filter((structure) => optionsOf(structure).length > 0);
  const candidates = withOptions.length > 0 ? withOptions : structures;
  const named = candidates.findLast((structure) =>
    optionsOf(structure).every((leg) => names(reply, leg.ticker)),
  );
  return named ?? candidates.at(-1) ?? null;
}

interface Conversation {
  client: ChatModelClient;
  // Null when the investor left web search off: the model is then not offered it.
  webSearcher: ChatWebSearcher | null;
  replayedSources: StoredWebSource[];
  // The highest source number the conversation has used.
  lastSourceNumber: number;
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
    questionTools: conversation.webSearcher === null ? [] : [searchTool],
  });
  const failed = (reason: ChatFailureReason): Outcome => ({ status: "failed", reason });
  let input: ChatModelInput = { kind: "start" };
  let rounds = 0;
  let calls = 0;
  let finalAnswer = false;
  let corrected = false;
  let searched = 0;
  let sourceNumber = conversation.lastSourceNumber;

  const search = async (call: ChatToolCall, searcher: ChatWebSearcher) => {
    const run = await runWebSearch({
      input: call.input,
      identity: deps.identity,
      searcher,
      timeoutMs: Math.max(
        1,
        Math.min(WEB_SEARCH_TIMEOUT_MS, conversation.deadline - deps.now().getTime()),
      ),
      claim: () => {
        if (searched >= MAX_WEB_SEARCHES) return false;
        searched += 1;
        progress("searching_web");
        return true;
      },
    });
    const sent = run.ok ? run : run.sent;
    // As it comes back, like a model call: a question the platform kills keeps its cost.
    if (sent) await deps.repository.recordWebSearch(conversation.usageId, sent.usage);
    return run;
  };

  // Ids go in the order the model asked, whichever search came back first.
  const settleSearch = (callId: string, run: WebSearchRun): ExecutedCall => {
    const sent = run.ok ? run : run.sent;
    const sources = run.ok
      ? run.sources.map((source) => {
          sourceNumber += 1;
          return { ...source, id: `w${String(sourceNumber)}` };
        })
      : [];
    const stored = sent ? storedWebSearchSchema.parse({ query: sent.query, sources }) : null;
    if (stored) gathered.searches.push(stored);
    return {
      name: searchTool.name,
      outcome: null,
      result: run.ok
        ? {
            callId,
            content: chatPrompt.renderToolFacts((stored?.sources ?? []).map(sourceFact)),
            isError: false,
          }
        : { callId, content: run.error, isError: true },
    };
  };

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
        const running = await Promise.all(
          step.calls.map(async (call, index) => {
            if (calls + index >= MAX_TOOL_CALLS) {
              return {
                name: call.name,
                outcome: null,
                result: { callId: call.id, content: OVER_LIMIT_ERROR, isError: true },
              };
            }
            if (call.name === searchTool.name && conversation.webSearcher !== null) {
              return { callId: call.id, run: await search(call, conversation.webSearcher) };
            }
            const tool = deps.tools.find((candidate) => candidate.name === call.name);
            if (tool) progress(tool.name, progressTicker(call.input));
            return runCall(deps, call, tool, now);
          }),
        );
        const executed = running.map((done) =>
          "run" in done ? settleSearch(done.callId, done.run) : done,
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
        const check = checkReply({
          reply,
          trusted: {
            known: conversation.known,
            replayed: conversation.replayed,
            read: gathered.reads.map((read) => read.facts),
          },
          sources: [
            ...conversation.replayedSources,
            ...gathered.searches.flatMap((done) => done.sources),
          ],
        });
        if (check.ok) {
          if (check.reply.length === 0) return failed("provider_error");
          gathered.usedReplayedFacts = check.usedReplayedFacts;
          return { status: "answered", reply: check.reply };
        }
        if (corrected) return failed("unverified");
        corrected = true;
        progress("correcting");
        input = {
          kind: "correction",
          text: chatPrompt.renderCorrection(check, { canRead: !finalAnswer }),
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

  const gathered: Gathered = {
    reads: [],
    structures: [],
    searches: [],
    usedReplayedFacts: false,
  };
  let replayed: StoredRead[][] = [];
  const progress = (step: ChatProgressStep, ticker: string | null = null) => {
    onEvent({ type: "progress", step, ticker });
  };
  let outcome: Outcome;
  try {
    progress("thinking");
    const history = await deps.repository.answeredExchanges(conversation.id);
    const past = replayHistory(history, subjectData.newestClose);
    replayed = past.reads;
    const today = formatSessionDate(todaySaoPauloDate(startedAt));
    const newestClose =
      subjectData.newestClose === null ? null : formatSessionDate(subjectData.newestClose);
    outcome = await converse(
      deps,
      {
        client: model.client,
        webSearcher: body.webSearch ? model.webSearcher : null,
        replayedSources: past.sources,
        lastSourceNumber: lastSourceNumber(history),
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
  // Replayed reads are behind a reply that needed their figures, or that read no market data of
  // its own and so can only be speaking from theirs.
  const leansOnReplayed =
    gathered.usedReplayedFacts || gathered.reads.every((read) => read.sessions.length === 0);
  try {
    await deps.repository.settle({
      ...settlement,
      facts: gathered.reads,
      webSearches: gathered.searches,
      sessions:
        outcome.status === "answered"
          ? sessionsBehind(outcome.reply, [...(leansOnReplayed ? replayed : []), gathered.reads])
          : [],
      now: deps.now(),
      ...(outcome.status === "answered"
        ? {
            ...outcome,
            structure: structureFor(outcome.reply, gathered.structures),
          }
        : outcome),
    });
  } catch (error) {
    // Whatever the database refused is left behind, so the question does not stay pending.
    console.error("chat settle failed", error instanceof Error ? error.name : "Unknown");
    await deps.repository.settle({
      ...settlement,
      facts: [],
      webSearches: [],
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
