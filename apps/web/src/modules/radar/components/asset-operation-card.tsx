import Link from "next/link";

import type { OperationChatButton } from "@/components/operation-chat-button";
import { Badge } from "@/components/ui/badge";
import { buttonVariants } from "@/components/ui/button";
import { formatSessionDate } from "@/lib/format/date-time";
import { StructureLessonLink } from "@/modules/learning/client";

import type { AssetOperation } from "../asset-operations";
import type { OperationKind } from "../asset-operations-rules";
import { t } from "../strings";
import { IdeaBody } from "./idea-body";

export function builderHref(ticker: string, recipeId: string): string {
  return `/carteira/nova-operacao?ticker=${encodeURIComponent(ticker)}&receita=${encodeURIComponent(recipeId)}`;
}

export function KindBadge({ kind, legCount }: { kind: OperationKind; legCount: number }) {
  return (
    <Badge variant="outline" className="w-fit">
      {kind === "structure"
        ? t.assetOperations.kind.structure(legCount)
        : t.assetOperations.kind[kind]}
    </Badge>
  );
}

export function AssetOperationCard({
  operation,
  ChatButton,
}: {
  operation: AssetOperation;
  ChatButton?: OperationChatButton;
}) {
  const title = t.research.cardTitle(operation.structure.name, operation.underlying);
  return (
    <article
      className="border-border @container flex min-w-0 flex-col gap-3 rounded-[var(--radius)] border p-3"
      data-testid="asset-operation"
      aria-label={title}
    >
      <h4 className="text-[13px] font-semibold">{title}</h4>
      <div className="flex flex-wrap gap-1.5">
        <KindBadge kind={operation.kind} legCount={operation.legCount} />
        <Badge variant="secondary" className="w-fit font-mono tabular-nums">
          {t.research.expires(formatSessionDate(operation.expiry), operation.sessionsToExpiry)}
        </Badge>
      </div>
      <StructureLessonLink href={operation.lessonHref} name={operation.structure.name} />
      {operation.summary && <p className="text-[13px] text-pretty">{operation.summary}</p>}
      <IdeaBody idea={operation} />
      <div className="flex flex-wrap items-center gap-2">
        <Link
          href={builderHref(operation.underlying, operation.recipeId)}
          className={buttonVariants({
            variant: "outline",
            size: "sm",
            className: "max-md:min-h-11",
          })}
        >
          {t.suggestions.actions.builder}
        </Link>
        {ChatButton && (
          <ChatButton
            size="sm"
            label={operation.structure.name}
            subject={{
              kind: "draft_operation",
              ticker: operation.underlying,
              draft: {
                legs: operation.legs.map(({ role, side, ticker, quantity }) => ({
                  role,
                  side,
                  ticker,
                  quantity,
                })),
                recipeId: operation.recipeId,
              },
            }}
          />
        )}
      </div>
    </article>
  );
}
