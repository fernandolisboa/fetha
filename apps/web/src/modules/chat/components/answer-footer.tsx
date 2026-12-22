import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { formatSessionDate } from "@/lib/format/date-time";
import { modelDisplayName } from "@/modules/ai-models/client";

import { t } from "../strings";
import type { ChatExchangeState, ChatReadLabel, ChatReadSession, ChatWebSource } from "../types";
import { WebSourceLink } from "./web-source-link";

function readsText(reads: ChatReadLabel[]): string {
  return [...new Set(reads.map(({ tool, ticker }) => t.reads[tool](ticker)))].join(", ");
}

function sessionsText(sessions: ChatReadSession[]): string | null {
  const [first] = sessions;
  if (!first) return null;
  if (sessions.every(({ session }) => session === first.session)) {
    return t.session(formatSessionDate(first.session));
  }
  return [
    ...new Set(
      sessions.map(({ ticker, session }) => t.tickerSession(ticker, formatSessionDate(session))),
    ),
  ].join(" · ");
}

export function SearchedLine({ queries, className }: { queries: string[]; className?: string }) {
  if (queries.length === 0) return null;
  return (
    <p className={className}>
      {t.web.searched(queries.map((query) => t.web.quoted(query)).join(", "))}
    </p>
  );
}

function WebSearched({ queries, sources }: { queries: string[]; sources: ChatWebSource[] }) {
  return (
    <>
      <SearchedLine queries={queries} />
      {sources.length > 0 ? (
        <div className="mt-2">
          <p>{t.web.sources}</p>
          <ul className="divide-line-soft flex flex-col divide-y">
            {sources.map((source) => (
              <li key={source.id} className="flex flex-wrap items-baseline gap-x-1.5 py-1">
                {source.title !== source.site ? (
                  <span className="min-w-0 wrap-anywhere">{source.title}</span>
                ) : null}
                <WebSourceLink
                  source={source}
                  label={source.site}
                  className="inline-flex min-h-8 items-center max-md:min-h-11"
                />
              </li>
            ))}
          </ul>
        </div>
      ) : queries.length > 0 ? (
        <p>{t.web.unused}</p>
      ) : null}
    </>
  );
}

export function AnswerFooter({
  state,
}: {
  state: Extract<ChatExchangeState, { status: "answered" }>;
}) {
  const sessions = sessionsText(state.sessions);
  return (
    <>
      <footer className="border-line-soft text-muted-foreground flex w-full flex-col gap-0.5 border-t pt-2 text-xs">
        {sessions !== null ? <p className="tabular-nums">{sessions}</p> : null}
        {state.reads.length > 0 ? <p>{t.read(readsText(state.reads))}</p> : null}
        <WebSearched queries={state.web.queries} sources={state.web.sources} />
        <p>{t.answeredBy(modelDisplayName(state.model))}</p>
      </footer>
      {state.builder !== null ? (
        <Link
          href={state.builder.href}
          className={buttonVariants({
            variant: "outline",
            className: "h-auto min-h-8 py-1 text-left whitespace-normal max-md:min-h-11",
          })}
        >
          {t.openBuilder(state.builder.structure)}
        </Link>
      ) : null}
    </>
  );
}
