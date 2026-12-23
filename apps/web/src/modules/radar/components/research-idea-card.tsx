import type { ReactNode } from "react";
import Link from "next/link";

import { buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { formatSessionDate } from "@/lib/format/date-time";
import { StructureLessonLink } from "@/modules/learning/client";
import { AssetReadingChips } from "@/modules/market-data/client";

import type { IdeaCard } from "../research";
import { t } from "../strings";
import { IdeaBody } from "./idea-body";

// One re-checked idea (docs/adr/0075): the lot re-priced at the newest close, its alerts, and a
// way back to the suggestion it came from and to the asset. `title` replaces the engine's plain
// headline with Fetha's voice, `opinion` sits right under it and `actions` follow the links; a
// stored idea gets all three (docs/adr/0076), an engine-only one none.
export function ResearchIdeaCard({
  idea,
  stale = false,
  title: voicedTitle,
  opinion,
  actions,
}: {
  idea: IdeaCard;
  stale?: boolean;
  title?: string;
  opinion?: ReactNode;
  actions?: ReactNode;
}) {
  const title = voicedTitle ?? t.research.cardTitle(idea.structure.name, idea.underlying);
  return (
    <article
      className={cn(
        "border-border @container flex min-w-0 flex-col gap-3 rounded-[var(--radius)] border p-3",
        stale && "border-l-[3px]",
      )}
      style={stale ? { borderLeftColor: "var(--warning)" } : undefined}
      data-testid="research-idea"
      aria-label={title}
    >
      <h4 className="text-[13px] font-semibold">{title}</h4>
      <Badge variant="secondary" className="w-fit font-mono tabular-nums">
        {t.research.expires(formatSessionDate(idea.expiry), idea.sessionsToExpiry)}
      </Badge>
      <StructureLessonLink href={idea.lessonHref} name={idea.structure.name} />
      {opinion}
      <div className="flex flex-col gap-1.5">
        <p className="text-muted-foreground text-xs">
          {t.research.foundOn(formatSessionDate(idea.foundOn))}
        </p>
        <AssetReadingChips reading={idea.reading} />
      </div>
      <IdeaBody idea={idea} stale={stale} />
      <div className="flex flex-wrap items-center gap-2">
        {idea.suggestionId && (
          <Link
            href={`/sugestoes/${idea.suggestionId}`}
            className={buttonVariants({
              variant: "outline",
              size: "sm",
              className: "max-md:min-h-11",
            })}
          >
            {t.research.actions.suggestion}
          </Link>
        )}
        <Link
          href={`/ativos/${idea.underlying}`}
          className={buttonVariants({ variant: "ghost", size: "sm", className: "max-md:min-h-11" })}
        >
          {t.research.actions.asset}
        </Link>
        {actions}
      </div>
    </article>
  );
}
