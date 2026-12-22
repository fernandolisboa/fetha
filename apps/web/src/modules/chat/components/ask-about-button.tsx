"use client";

import { Button } from "@/components/ui/button";

import { t } from "../strings";
import { askChat } from "./ask-chat-event";

export function AskAboutButton({ question }: { question: string }) {
  return (
    <Button
      variant="link"
      size="sm"
      className="px-0 max-md:min-h-11"
      onClick={() => {
        askChat(question);
      }}
    >
      {t.askAbout}
    </Button>
  );
}
