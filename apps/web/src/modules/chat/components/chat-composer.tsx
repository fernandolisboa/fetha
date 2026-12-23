"use client";

import Link from "next/link";
import { SendHorizontal } from "lucide-react";
import { useEffect, useId, type ReactNode, type RefObject } from "react";

import { ErrorNotice } from "@/components/error-notice";
import { Button, buttonVariants } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";

import { subjectLabel, t, type ChatNoticeCode } from "../strings";
import {
  chatEfforts,
  chatMarketSubjectKinds,
  MAX_QUESTION_CHARS,
  MAX_WEB_SEARCHES,
} from "../types";
import { isSubmitKey } from "./submit-key";
import type { Chat } from "./use-chat";

const COUNTER_FROM = MAX_QUESTION_CHARS - 200;

const noticeLinks: Partial<Record<ChatNoticeCode, { href: string; label: string }>> = {
  own_key_missing: { href: "/configuracoes/ia", label: t.noticeLinks.settings },
  own_key_unreadable: { href: "/configuracoes/ia", label: t.noticeLinks.settings },
  terms_required: { href: "/aceitar-termos", label: t.noticeLinks.terms },
  unauthenticated: { href: "/entrar", label: t.noticeLinks.signIn },
};

function ModelSelect({ chat }: { chat: Chat }) {
  const { models, modelId } = chat.state;
  if (models.length === 0) return null;
  return (
    <Select
      items={models.map((model) => ({ value: model.id, label: model.label }))}
      value={modelId}
      onValueChange={(id) => {
        if (id !== null) chat.dispatch({ type: "model_selected", id });
      }}
    >
      <SelectTrigger size="sm" aria-label={t.model} className="min-w-0 text-xs max-md:h-11">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {models.map((model) => (
          <SelectItem key={model.id} value={model.id}>
            {model.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function EffortSelect({ chat }: { chat: Chat }) {
  return (
    <Select
      items={chatEfforts.map((effort) => ({ value: effort, label: t.effortChosen(effort) }))}
      value={chat.effort}
      onValueChange={(effort) => {
        if (effort !== null) chat.setEffort(effort);
      }}
    >
      <SelectTrigger size="sm" aria-label={t.effort} className="shrink-0 text-xs max-md:h-11">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {chatEfforts.map((effort) => (
          <SelectItem key={effort} value={effort} className="max-md:min-h-11">
            <span className="flex flex-col">
              {t.efforts[effort].name}
              <span className="text-muted-foreground text-xs">{t.efforts[effort].hint}</span>
            </span>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function WebSearchRow({
  chat,
  disabled,
  children,
}: {
  chat: Chat;
  disabled: boolean;
  children: ReactNode;
}) {
  const id = useId();
  const on = chat.state.webSearch;
  return (
    <div className="flex flex-col">
      {on ? (
        <p
          id={`${id}-cost`}
          className="text-muted-foreground text-xs leading-tight text-pretty tabular-nums"
        >
          {t.web.cost(MAX_WEB_SEARCHES)}
        </p>
      ) : null}
      <div className="flex min-h-8 items-center gap-2 max-md:min-h-11">
        <Switch
          id={id}
          size="sm"
          checked={on}
          disabled={disabled}
          aria-describedby={on ? `${id}-cost` : undefined}
          onCheckedChange={(checked) => {
            chat.dispatch({ type: "web_search_toggled", on: checked });
          }}
        />
        <Label htmlFor={id} className="shrink-0 self-stretch text-xs font-normal">
          {t.web.toggle}
        </Label>
        {children}
      </div>
    </div>
  );
}

export function ChatComposer({
  chat,
  textareaRef,
}: {
  chat: Chat;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
}) {
  const { state, view, dispatch } = chat;
  const id = useId();
  const disabled = view.pending || view.blocked !== null;
  const notice = view.blocked ?? state.notice;
  const link = notice === null ? undefined : noticeLinks[notice];
  const length = state.draft.length;

  // A disabled textarea drops the focus it had; it comes back once it can be typed in again.
  useEffect(() => {
    if (!disabled && document.activeElement === document.body) textareaRef.current?.focus();
  }, [disabled, textareaRef]);

  return (
    <form
      className="border-border flex flex-col gap-2 border-t px-4 py-3"
      onSubmit={(event) => {
        event.preventDefault();
        void chat.send();
      }}
    >
      {notice !== null ? (
        <div className="flex flex-col items-start gap-1">
          <ErrorNotice key={notice}>{t.notices[notice]}</ErrorNotice>
          {link ? (
            <Link href={link.href} className={buttonVariants({ variant: "link", size: "sm" })}>
              {link.label}
            </Link>
          ) : null}
          {notice === "conversation_full" || notice === "subject_gone" ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="max-md:h-11"
              onClick={() => {
                dispatch({ type: "new_conversation" });
              }}
            >
              {t.newConversation}
            </Button>
          ) : null}
        </div>
      ) : null}

      <Label htmlFor={id} className="sr-only">
        {t.composer.label}
      </Label>
      <Textarea
        id={id}
        ref={textareaRef}
        rows={2}
        value={state.draft}
        disabled={disabled}
        aria-describedby={`${id}-hint`}
        aria-invalid={length > MAX_QUESTION_CHARS}
        placeholder={
          chatMarketSubjectKinds.some((kind) => kind === state.subject.kind)
            ? t.composer.placeholder(subjectLabel(state.subject))
            : t.composer.operationPlaceholder
        }
        className="max-h-40 min-h-14 resize-none"
        onChange={(event) => {
          dispatch({ type: "draft_changed", value: event.target.value });
        }}
        onKeyDown={(event) => {
          const { key, shiftKey } = event;
          if (isSubmitKey({ key, shiftKey, isComposing: event.nativeEvent.isComposing })) {
            event.preventDefault();
            void chat.send();
          }
        }}
      />
      <WebSearchRow chat={chat} disabled={disabled}>
        {length >= COUNTER_FROM ? (
          <span
            id={`${id}-hint`}
            className={`ml-auto font-mono text-xs tabular-nums ${
              length > MAX_QUESTION_CHARS ? "text-destructive" : "text-muted-foreground"
            }`}
          >
            {t.composer.count(length, MAX_QUESTION_CHARS)}
          </span>
        ) : (
          <p
            id={`${id}-hint`}
            className="text-muted-foreground min-w-0 flex-1 text-right text-xs leading-tight text-balance pointer-coarse:invisible"
          >
            {t.composer.hint}
          </p>
        )}
      </WebSearchRow>
      <div className="flex items-center gap-1.5">
        <ModelSelect chat={chat} />
        <EffortSelect chat={chat} />
        <Button
          type="submit"
          size="icon"
          className="ml-auto max-md:size-11"
          disabled={!view.canSend}
        >
          <SendHorizontal aria-hidden />
          <span className="sr-only">{t.composer.send}</span>
        </Button>
      </div>
      {length > MAX_QUESTION_CHARS ? <ErrorNotice>{t.composer.tooLong}</ErrorNotice> : null}
    </form>
  );
}
