import { ExternalLink } from "lucide-react";

import { cn } from "@/lib/utils";

import { t } from "../strings";
import type { ChatWebSource } from "../types";

export function WebSourceLink({
  source,
  label,
  className,
}: {
  source: ChatWebSource;
  label: string;
  className?: string;
}) {
  return (
    <a
      href={source.url}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t.web.open(label, source.title)}
      className={cn(
        "focus-visible:outline-primary text-primary decoration-primary/40 hover:decoration-primary rounded-[var(--radius)] underline underline-offset-2 focus-visible:outline-2",
        className,
      )}
    >
      {label}
      <ExternalLink aria-hidden className="ml-0.5 inline size-3 align-[-0.125em]" />
    </a>
  );
}
