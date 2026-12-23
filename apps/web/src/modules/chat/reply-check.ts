import { checkProseCitations, type AnalysisFact } from "@fetha/contracts";
import type { ChatReplyProblems } from "@fetha/prompts";

import type { StoredWebSource } from "./stored-web";
import { markedSourceIds } from "./web-sources";

export interface ReplyCheckInput {
  reply: string;
  // What the model was shown of Fetha's own data and of the investor's text
  // (docs/adr/0095 section 5); `replayed` apart, to tell when the reply leaned on it.
  trusted: {
    known: readonly AnalysisFact[];
    replayed: readonly AnalysisFact[];
    read: readonly AnalysisFact[];
  };
  // The web sources in view: this question's and the replayed ones.
  sources: readonly StoredWebSource[];
}

export type ReplyCheck =
  { ok: true; reply: string; replayedFigures: string[] } | ({ ok: false } & ChatReplyProblems);

const NOTHING_USED = /[ \t]*\[sem web\]/gi;

function uncited(line: string, facts: Record<string, AnalysisFact>): string[] {
  const check = checkProseCitations({ facts }, [line], []);
  return check.ok ? [] : check.uncitedFigures;
}

// A web figure is accepted only on a line that marks a source whose passages hold it, and never
// joins the trusted set (docs/adr/0098 section 6).
export function checkReply({ reply, trusted, sources }: ReplyCheckInput): ReplyCheck {
  const byId = new Map(sources.map((source) => [source.id, source]));
  const shown = (source: StoredWebSource) => [source.passages, source.updatedAt];
  const uncitedFigures = new Set<string>();
  const needSource = new Set<string>();
  const replayedFigures = new Set<string>();

  for (const line of reply.split("\n")) {
    const marked = markedSourceIds(line).flatMap((id) => {
      const source = byId.get(id);
      return source ? [shown(source)] : [];
    });
    const fresh = uncited(line, { known: trusted.known, read: trusted.read, marked });
    if (fresh.length === 0) continue;
    const missing = uncited(line, { ...trusted, marked });
    for (const figure of fresh) if (!missing.includes(figure)) replayedFigures.add(figure);
    for (const figure of missing) {
      const elsewhere = uncited(figure, { all: sources.map(shown) }).length === 0;
      (elsewhere ? needSource : uncitedFigures).add(figure);
    }
  }

  const marked = markedSourceIds(reply);
  const unknownSources = marked.filter((id) => !byId.has(id));
  const saysNothingUsed = reply.search(NOTHING_USED) >= 0;
  const noSource = sources.length > 0 && marked.length === 0 && !saysNothingUsed;

  if (uncitedFigures.size + needSource.size + unknownSources.length === 0 && !noSource) {
    return {
      ok: true,
      reply: reply.replace(NOTHING_USED, "").trim(),
      replayedFigures: [...replayedFigures],
    };
  }
  return {
    ok: false,
    uncitedFigures: [...uncitedFigures],
    needSource: [...needSource],
    unknownSources,
    noSource,
  };
}
