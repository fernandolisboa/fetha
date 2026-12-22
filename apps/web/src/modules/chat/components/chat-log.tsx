"use client";

import Link from "next/link";
import { useEffect, useRef, type RefObject } from "react";

import { ErrorNotice } from "@/components/error-notice";
import { Button, buttonVariants } from "@/components/ui/button";
import { formatSessionDate } from "@/lib/format/date-time";
import { modelDisplayName } from "@/modules/ai-models/client";

import type { ProgressLine } from "../panel-state";
import { t } from "../strings";
import type { ChatExchange, ChatReadLabel } from "../types";
import { ReplyText } from "./markdown";
import type { Chat } from "./use-chat";

function progressText({ step, ticker }: ProgressLine): string {
  return t.progress[step](ticker ?? "");
}

function readsText(reads: ChatReadLabel[]): string {
  return [...new Set(reads.map(({ tool, ticker }) => t.reads[tool](ticker)))].join(", ");
}

export function ChatLog({
  chat,
  composerRef,
}: {
  chat: Chat;
  composerRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const { exchanges, progress } = chat.state;
  const last = useRef<HTMLElement>(null);
  const lastId = exchanges.at(-1)?.id;
  const lastStatus = exchanges.at(-1)?.state.status;
  const steps = lastId === undefined ? 0 : (progress[lastId]?.length ?? 0);

  // The top of the newest exchange, so a long reply is read from its start.
  useEffect(() => {
    last.current?.scrollIntoView({ block: lastStatus === "pending" ? "nearest" : "start" });
  }, [lastId, lastStatus, steps]);

  return (
    <div role="log" aria-live="polite" aria-label={t.logLabel} className="flex flex-col gap-4">
      {exchanges.map((exchange, index) => (
        <article
          key={index}
          ref={index === exchanges.length - 1 ? last : undefined}
          className="flex flex-col gap-2"
        >
          <p className="bg-secondary ml-6 self-end rounded-[var(--radius)] px-3 py-2 wrap-anywhere whitespace-pre-wrap">
            <span className="sr-only">{`${t.you}: `}</span>
            {exchange.question}
          </p>
          <Answer
            exchange={exchange}
            progress={progress[exchange.id] ?? []}
            onRetry={() => {
              chat.dispatch({ type: "retry", question: exchange.question });
              composerRef.current?.focus();
            }}
          />
        </article>
      ))}
    </div>
  );
}

function Answer({
  exchange,
  progress,
  onRetry,
}: {
  exchange: ChatExchange;
  progress: ProgressLine[];
  onRetry: () => void;
}) {
  const { state } = exchange;
  switch (state.status) {
    case "pending": {
      const lines = progress.length > 0 ? progress.map(progressText) : [t.progress.thinking()];
      return (
        <ul aria-live="off" className="text-muted-foreground flex flex-col gap-1 text-xs">
          {lines.map((line, index) => {
            const current = index === lines.length - 1;
            return (
              <li key={index} className="flex items-center gap-2">
                <span
                  aria-hidden
                  className={
                    current
                      ? "bg-primary size-1.5 rounded-full motion-safe:animate-pulse"
                      : "bg-border size-1.5 rounded-full"
                  }
                />
                {line}
              </li>
            );
          })}
        </ul>
      );
    }
    case "failed":
      return (
        <div className="flex flex-col items-start gap-2">
          <ErrorNotice live={false}>{t.failures[state.reason]}</ErrorNotice>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" className="max-md:h-11" onClick={onRetry}>
              {t.retry}
            </Button>
            {state.reason === "key_rejected" ? (
              <Link
                href="/configuracoes/ia"
                className={buttonVariants({ variant: "link", size: "sm" })}
              >
                {t.noticeLinks.settings}
              </Link>
            ) : null}
          </div>
        </div>
      );
    case "answered":
      return (
        <div className="flex flex-col items-start gap-2">
          <span className="sr-only">{`${t.fetha}: `}</span>
          <ReplyText text={state.reply} />
          <footer className="border-line-soft text-muted-foreground flex w-full flex-col gap-0.5 border-t pt-2 text-xs">
            {state.session !== null ? (
              <p className="tabular-nums">{t.session(formatSessionDate(state.session))}</p>
            ) : null}
            {state.reads.length > 0 ? <p>{t.read(readsText(state.reads))}</p> : null}
            <p>{t.answeredBy(modelDisplayName(state.model))}</p>
          </footer>
          {state.builderHref !== null ? (
            <Link
              href={state.builderHref}
              className={buttonVariants({ variant: "outline", className: "max-md:h-11" })}
            >
              {t.openBuilder}
            </Link>
          ) : null}
        </div>
      );
  }
}
