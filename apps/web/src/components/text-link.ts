import { cn } from "@/lib/utils";

// For a link on its own (a line, a table cell, a panel footer), not inside a sentence.
export const standaloneLink =
  "inline-flex min-h-8 items-center gap-1 no-underline underline-offset-4 hover:underline touch:min-h-11";

export const textAction = cn(standaloneLink, "text-primary text-xs");
