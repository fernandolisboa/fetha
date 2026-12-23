"use client";

import { History, Pencil, Plus, Trash2, X } from "lucide-react";
import { useRef, useState, type ReactElement } from "react";

import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { SheetClose, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { formatDate } from "@/lib/format/date-time";

import { subjectLabel, t } from "../strings";
import type { ChatConversationSummary } from "../types";
import { DeleteConversationDialog, RenameConversationDialog } from "./conversation-dialogs";
import type { Chat } from "./use-chat";

type DialogState = { kind: "rename" | "delete"; conversation: ChatConversationSummary } | null;

function IconTooltip({ label, children }: { label: string; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

export function ChatHeader({ chat }: { chat: Chat }) {
  const { state, view, dispatch } = chat;
  const [historyOpen, setHistoryOpen] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  const historyTrigger = useRef<HTMLButtonElement>(null);

  function openDialog(next: NonNullable<DialogState>) {
    setHistoryOpen(false);
    setDialog(next);
  }

  const closeDialog = () => {
    setDialog(null);
  };

  return (
    <SheetHeader className="border-border gap-1 border-b py-2 pr-2 pl-4">
      <div className="flex items-center gap-1">
        <SheetTitle className="min-w-0 flex-1 truncate text-[15px]">{view.title}</SheetTitle>
        <Popover open={historyOpen} onOpenChange={setHistoryOpen}>
          <IconTooltip label={t.history}>
            <PopoverTrigger
              render={
                <Button
                  ref={historyTrigger}
                  variant="ghost"
                  size="icon"
                  className="max-md:size-11"
                  aria-label={t.history}
                />
              }
            >
              <History aria-hidden />
            </PopoverTrigger>
          </IconTooltip>
          <PopoverContent align="end" className="w-[min(22rem,calc(100vw-2rem))] p-1.5">
            <PopoverTitle className="sr-only">{t.history}</PopoverTitle>
            {view.history.length === 0 ? (
              <p className="text-muted-foreground px-2 py-1.5 text-xs">{t.historyEmpty}</p>
            ) : (
              <ul className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
                {view.history.map((conversation) => (
                  <li key={conversation.id} className="flex items-center gap-1">
                    <Button
                      variant={conversation.id === state.conversationId ? "secondary" : "ghost"}
                      aria-current={conversation.id === state.conversationId ? "true" : undefined}
                      className="h-auto min-w-0 flex-1 flex-col items-start gap-0 px-2 py-1 max-md:min-h-11"
                      onClick={() => {
                        setHistoryOpen(false);
                        void chat.openConversation(conversation.id);
                      }}
                    >
                      <span className="w-full truncate text-left text-[13px] font-normal">
                        {conversation.title}
                      </span>
                      <span className="text-muted-foreground font-mono text-xs font-normal tabular-nums">
                        {t.historyMeta(
                          subjectLabel(conversation.subject),
                          formatDate(conversation.lastAskedAt),
                        )}
                      </span>
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="max-md:size-11"
                      aria-label={t.rename(conversation.title)}
                      onClick={() => {
                        openDialog({ kind: "rename", conversation });
                      }}
                    >
                      <Pencil aria-hidden />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="max-md:size-11"
                      aria-label={t.remove(conversation.title)}
                      onClick={() => {
                        openDialog({ kind: "delete", conversation });
                      }}
                    >
                      <Trash2 aria-hidden />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </PopoverContent>
        </Popover>
        <IconTooltip label={t.newConversation}>
          <Button
            variant="ghost"
            size="icon"
            className="max-md:size-11"
            aria-label={t.newConversation}
            onClick={() => {
              dispatch({ type: "new_conversation" });
            }}
          >
            <Plus aria-hidden />
          </Button>
        </IconTooltip>
        <IconTooltip label={t.close}>
          <SheetClose
            render={
              <Button variant="ghost" size="icon" className="max-md:size-11" aria-label={t.close} />
            }
          >
            <X aria-hidden />
          </SheetClose>
        </IconTooltip>
      </div>

      <SheetDescription className="pr-2 text-xs tabular-nums">
        {t.subject(subjectLabel(state.subject))}
        {state.quota ? ` · ${t.quota(state.quota.used, state.quota.cap)}` : null}
        {view.cost !== null ? (
          <span title={t.cost}>
            {" · "}
            <span className="sr-only">{`${t.cost}: `}</span>
            {view.cost}
          </span>
        ) : null}
      </SheetDescription>

      {dialog?.kind === "rename" ? (
        <RenameConversationDialog
          conversation={dialog.conversation}
          finalFocus={historyTrigger}
          onClose={closeDialog}
          onRenamed={(title) => {
            dispatch({ type: "renamed", id: dialog.conversation.id, title });
          }}
        />
      ) : null}
      {dialog?.kind === "delete" ? (
        <DeleteConversationDialog
          conversation={dialog.conversation}
          finalFocus={historyTrigger}
          onClose={closeDialog}
          onDeleted={() => {
            dispatch({ type: "deleted", id: dialog.conversation.id });
          }}
        />
      ) : null}
    </SheetHeader>
  );
}
