import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { formatSessionDate } from "@/lib/format/date-time";
import { modelDisplayName } from "@/modules/ai-models/client";

import { t } from "../strings";
import type { ChatExchangeState, ChatReadLabel, ChatReadSession } from "../types";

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
