"use client";

import { MessageSquare } from "lucide-react";
import { useEffect, useRef, useSyncExternalStore } from "react";

import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";

import { t } from "../strings";
import type { ChatSubject } from "../types";
import { ChatPanel } from "./chat-panel";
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

export function ChatPanelButton({ subject }: { subject: ChatSubject }) {
  return <ChatPanelRoot key={`${subject.kind}:${subject.ticker}`} subject={subject} />;
}

function ChatPanelRoot({ subject }: { subject: ChatSubject }) {
  const chat = useChat(subject);
  const composer = useRef<HTMLTextAreaElement>(null);
  const phone = useSyncExternalStore(
    subscribePhone,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => false,
  );

  // globals.css reads it to make the page give up the panel's width.
  useEffect(() => {
    if (!chat.open) return;
    document.documentElement.dataset.chatOpen = "";
    return () => {
      delete document.documentElement.dataset.chatOpen;
    };
  }, [chat.open]);

  return (
    <Sheet
      open={chat.open}
      onOpenChange={chat.onOpenChange}
      modal={phone}
      disablePointerDismissal={!phone}
    >
      <SheetTrigger render={<Button variant="outline" className="max-md:h-11" />}>
        <MessageSquare aria-hidden />
        {t.button}
      </SheetTrigger>
      <SheetContent
        overlay={phone}
        showCloseButton={false}
        initialFocus={composer}
        className={PANEL_CLASS_NAME}
      >
        <ChatPanel chat={chat} composerRef={composer} />
      </SheetContent>
    </Sheet>
  );
}
