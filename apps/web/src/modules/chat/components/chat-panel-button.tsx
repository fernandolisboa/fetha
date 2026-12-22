"use client";

import { MessageSquare } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { subjectLabel, t } from "../strings";
import { subjectKey } from "../subject-key";
import type { ChatSubject } from "../types";
import { ChatPanel } from "./chat-panel";
import { holdPageForPanel } from "./open-panel";
import { useChat } from "./use-chat";

const PHONE_QUERY = "(max-width: 767px)";

function subscribePhone(onChange: () => void) {
  const query = window.matchMedia(PHONE_QUERY);
  query.addEventListener("change", onChange);
  return () => {
    query.removeEventListener("change", onChange);
  };
}

// The panel sits under the sticky header and over the Studio status bar, so both stay usable
// (docs/adr/0069). Under 768px it takes the whole screen.
const PANEL_CLASS_NAME = [
  "gap-0 overflow-hidden",
  "data-[side=right]:top-[env(safe-area-inset-top)] data-[side=right]:bottom-[env(safe-area-inset-bottom)] data-[side=right]:h-auto data-[side=right]:w-full data-[side=right]:sm:max-w-none",
  "data-[side=right]:md:top-[calc(var(--shell-header-height)+env(safe-area-inset-top))] data-[side=right]:md:w-[var(--chat-panel-width)]",
  "data-[side=right]:md:studio:bottom-[calc(var(--shell-status-height)+env(safe-area-inset-bottom))]",
].join(" ");

interface ChatPanelButtonProps {
  subject: ChatSubject;
  // The page's own decision form for the subject, offered under the last answer.
  decision?: ReactNode;
  // Tells apart the buttons of a list: what names this object besides its subject.
  label?: string;
  size?: "default" | "sm";
  // Icon only, for table rows.
  compact?: boolean;
}

export function ChatPanelButton(props: ChatPanelButtonProps) {
  return <ChatPanelRoot key={subjectKey(props.subject)} {...props} />;
}

function ChatPanelRoot({
  subject,
  decision,
  label,
  size = "default",
  compact = false,
}: ChatPanelButtonProps) {
  const chat = useChat(subject);
  const composer = useRef<HTMLTextAreaElement>(null);
  const phone = useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );
  const accessibleName = label === undefined ? undefined : t.askAbout(subjectLabel(subject), label);

  useEffect(() => {
    if (!chat.open) return;
    return holdPageForPanel(document.documentElement);
  }, [chat.open]);

  const trigger = compact ? (
    <SheetTrigger
      render={<Button variant="outline" size="icon-sm" className="max-md:size-11" />}
      aria-label={accessibleName ?? t.button}
    >
      <MessageSquare aria-hidden />
    </SheetTrigger>
  ) : (
    <SheetTrigger
      render={<Button variant="outline" size={size} className="max-md:h-11" />}
      aria-label={accessibleName}
    >
      <MessageSquare aria-hidden />
      {t.button}
    </SheetTrigger>
  );

  return (
    <Sheet
      open={chat.open}
      onOpenChange={chat.onOpenChange}
      modal={phone}
      disablePointerDismissal={!phone}
    >
      {compact ? (
        <Tooltip>
          <TooltipTrigger render={trigger} />
          <TooltipContent>{t.button}</TooltipContent>
        </Tooltip>
      ) : (
        trigger
      )}
      <SheetContent
        overlay={phone}
        showCloseButton={false}
        initialFocus={composer}
        finalFocus={() => !chat.superseded.current}
        className={PANEL_CLASS_NAME}
      >
        <ChatPanel chat={chat} composerRef={composer} decision={decision} />
      </SheetContent>
    </Sheet>
  );
}
