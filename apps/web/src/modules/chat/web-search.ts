import { checkProseCitations, type AnalysisFact } from "@fetha/contracts";
import { z } from "zod";

import type { ChatTool, ChatWebSearcher, FoundPage, WebSearchUsage } from "./model-client";
import { storableText } from "./stored-read";
import type { StoredWebSource } from "./stored-web";
import { clipped, masked, thirdPartyText } from "./tools/shared";
import { checkSearchQuery } from "./web-query";
import { allowedWebUrl, siteOf } from "./web-sources";

const MAX_PAGES = 6;
const MAX_PASSAGES = 5;
const MAX_NOTES = 3;
const MAX_NOTE_CHARS = 300;
// The provider cites at most this much, so a passage this long may stop inside a figure.
const CUT_PASSAGE_CHARS = 150;

// Read by the model, so fixed sentences with no figure and nothing of its input (ADR-0095).
const REFUSED_ERROR =
  "Essa busca foi recusada: a consulta só pode ter nomes de empresas, temas, anos e trimestres, sem valores, séries de opção nem dados do investidor. Reescreva a consulta.";
const CAP_ERROR = "Limite de buscas na web desta pergunta atingido. Responda com o que já leu.";
const NOT_ENABLED_ERROR =
  "A busca na web está desligada na conta do investidor no provedor de IA. Diga isso a ele e responda com o que já leu.";
const FAILED_ERROR = "Não foi possível buscar na web agora. Responda com o que já leu.";

const inputSchema = z.strictObject({ query: z.string() });

export const searchTool: ChatTool = {
  name: "search_web",
  description:
    "Searches the web, in a list of trusted Brazilian sources, for what Fetha's data does not have. The query names companies, topics, years and quarters only.",
  inputSchema: { type: "object", ...z.toJSONSchema(inputSchema, { io: "input" }) },
};

export type FoundSource = Omit<StoredWebSource, "id">;

export type WebSearchRun =
  | { ok: true; query: string; sources: FoundSource[]; usage: WebSearchUsage }
  // `sent` is set once the query reached the provider.
  | { ok: false; error: string; sent: { query: string; usage: WebSearchUsage | null } | null };

const ELLIPSIS_END = /(?:…|\.\.\.)$/;

// A figure at a cut end may be only part of the page's figure.
function uncut(passage: string): string {
  let text = passage.trim();
  if (ELLIPSIS_END.test(text) || passage.length >= CUT_PASSAGE_CHARS) {
    const body = text.replace(ELLIPSIS_END, "");
    text = `${body.replace(/\d[\d.,/]*\s*$/, "")}${text.slice(body.length)}`;
  }
  return text.replace(/^((?:…|\.\.\.)\s*)[.,/]*\d[\d.,/]*/, "$1").trim();
}

function checkedNote(note: string, passages: readonly string[]): string {
  const text = clipped(note, MAX_NOTE_CHARS);
  return checkProseCitations({ facts: { passages } }, [text], []).ok ? text : masked(text);
}

function sourceOf(url: string, page: FoundPage): FoundSource {
  const passages = [...new Set(page.passages.map(uncut))]
    .filter((passage) => passage !== "")
    .slice(0, MAX_PASSAGES)
    .map(storableText);
  const site = siteOf(url);
  return {
    url,
    site,
    title: clipped(storableText(page.title).trim()) || site,
    updatedAt: page.updatedAt,
    passages,
    notes: page.notes.slice(0, MAX_NOTES).map((note) => checkedNote(storableText(note), passages)),
  };
}

function sourcesOf(pages: readonly FoundPage[]): FoundSource[] {
  const listed = new Map<string, FoundPage>();
  for (const page of pages) {
    const url = allowedWebUrl(page.url);
    if (url !== null && !listed.has(url)) listed.set(url, page);
  }
  return [...listed].slice(0, MAX_PAGES).map(([url, page]) => sourceOf(url, page));
}

// What the model is shown of a source: never its address, and its title as third-party text.
export function sourceFact({
  id,
  site,
  title,
  updatedAt,
  passages,
  notes,
}: StoredWebSource): AnalysisFact {
  return { id, site, title: thirdPartyText(title), updatedAt, passages, notes };
}

export async function runWebSearch({
  input,
  identity,
  claim,
  searcher,
  timeoutMs,
}: {
  input: unknown;
  identity: readonly string[];
  // Takes one of the question's searches; false once there is none left.
  claim: () => boolean;
  searcher: ChatWebSearcher;
  timeoutMs: number;
}): Promise<WebSearchRun> {
  const refused = (error: string): WebSearchRun => ({ ok: false, error, sent: null });
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success || !checkSearchQuery(parsed.data.query, identity)) {
    return refused(REFUSED_ERROR);
  }
  if (!claim()) return refused(CAP_ERROR);
  const query = parsed.data.query.normalize("NFKC").trim();
  try {
    const step = await searcher.search(query, { timeoutMs });
    if (step.kind === "error") {
      return {
        ok: false,
        error: step.reason === "not_enabled" ? NOT_ENABLED_ERROR : FAILED_ERROR,
        sent: { query, usage: step.usage },
      };
    }
    return { ok: true, query, sources: sourcesOf(step.pages), usage: step.usage };
  } catch (error) {
    console.error("chat web search failed", error instanceof Error ? error.name : "Unknown");
    return { ok: false, error: FAILED_ERROR, sent: { query, usage: null } };
  }
}
