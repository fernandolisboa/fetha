"use client";

import type { ReactNode, RefObject } from "react";
import { flushSync } from "react-dom";

import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

import { subjectLabel, t } from "../strings";
import { ChatComposer } from "./chat-composer";
import { ChatEmptyState } from "./chat-empty-state";
import { ChatHeader } from "./chat-header";
import { ChatLog } from "./chat-log";
import type { Chat } from "./use-chat";

export function ChatPanel({
  chat,
  composerRef,
  decision,
}: {
  chat: Chat;
  decision?: ReactNode;
  composerRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const { state, view, dispatch } = chat;
  const loading = state.opening !== null || (state.load === "loading" && state.quota === null);
  const empty = !loading && state.load !== "failed" && state.exchanges.length === 0;
  const screenLabel = subjectLabel(state.screen);

  // A suggested question with a price to fill in leaves that part selected, to be typed over.
  function pick(question: string) {
    flushSync(() => {
      dispatch({ type: "draft_changed", value: question });
    });
    const composer = composerRef.current;
    composer?.focus();
    const start = question.indexOf(t.pricePlaceholder);
    if (start >= 0) composer?.setSelectionRange(start, start + t.pricePlaceholder.length);
  }

  return (
    <>
      <ChatHeader chat={chat} />
      {view.foreign !== null ? (
        <div className="border-warning mx-4 mt-3 flex flex-col items-start gap-2 rounded-[var(--radius)] border px-3 py-2 text-xs">
          <p className="text-pretty">
            {subjectLabel(view.foreign) === screenLabel
              ? t.otherSameLabel(screenLabel)
              : t.otherSubject(subjectLabel(view.foreign), screenLabel)}
          </p>
          <Button
            variant="outline"
            size="sm"
            className="h-auto min-h-7 py-1 text-left whitespace-normal max-md:min-h-11"
            onClick={() => {
              dispatch({ type: "new_conversation" });
              composerRef.current?.focus();
            }}
          >
            {t.otherSubjectAction(screenLabel)}
          </Button>
        </div>
      ) : null}

      <div className="relative min-h-0 flex-1 overflow-y-auto px-4 py-3 text-[13px]">
        {state.load === "failed" ? (
          <div className="flex flex-col items-start gap-2">
            <ErrorNotice>{t.loadFailed}</ErrorNotice>
            <Button variant="outline" size="sm" onClick={() => void chat.load()}>
              {t.retryLoad}
            </Button>
          </div>
        ) : null}
        {loading ? (
          <div role="status" aria-label={t.loading} className="flex flex-col gap-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-5/6" />
          </div>
        ) : null}
        <ChatLog
          key={`${String(state.view)}-${state.opening ?? "shown"}`}
          chat={chat}
          composerRef={composerRef}
          decision={view.aboutScreen ? decision : null}
        />
        {empty ? <ChatEmptyState subject={state.subject} onPick={pick} /> : null}
      </div>

      <ChatComposer chat={chat} textareaRef={composerRef} />
    </>
  );
}
