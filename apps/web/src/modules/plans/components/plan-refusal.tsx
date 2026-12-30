"use client";

import type { Centavos } from "@fetha/contracts";
import Link from "next/link";

import { ErrorNotice } from "@/components/error-notice";
import { standaloneLink } from "@/components/text-link";
import { buttonVariants } from "@/components/ui/button";
import { formatBRL } from "@/lib/format/brl";
import { cn } from "@/lib/utils";
import { maxLossFigure } from "@/modules/portfolio/client";
import { Panel } from "@/modules/shell/client";

import type { BuildPlanActionInput, BuildPlanOutcome } from "../actions";
import { t } from "../strings";
import { StatBlock } from "./plan-parts";
import { PlanViewQuestion } from "./plan-view-question";

function OneLotLoss({ maxLossCentavos }: { maxLossCentavos: Centavos | "unbounded" }) {
  const loss = maxLossFigure(maxLossCentavos);
  return (
    <StatBlock
      label={t.screen.refusal.oneLot}
      value={loss.text}
      {...(loss.color ? { valueColor: loss.color } : {})}
    />
  );
}

export function PlanRefusal({
  input,
  outcome,
}: {
  input: BuildPlanActionInput;
  outcome: Extract<BuildPlanOutcome, { status: "error" }>;
}) {
  const suggestionHref =
    input.kind === "suggestion" ? `/sugestoes/${encodeURIComponent(input.suggestionId)}` : null;
  const backToSuggestion = suggestionHref && (
    <Link href={suggestionHref} className={cn(standaloneLink, "text-primary text-[13px]")}>
      {t.screen.backToSuggestion}
    </Link>
  );
  const builderQuery =
    input.kind === "suggestion"
      ? `sugestao=${encodeURIComponent(input.suggestionId)}`
      : `ticker=${encodeURIComponent(input.underlying.toUpperCase())}`;

  return (
    <>
      {outcome.error === "does_not_fit" ? (
        <Panel title={t.screen.doesNotFitTitle} className="max-w-[40rem]">
          <div className="grid grid-cols-2 gap-4">
            <StatBlock
              label={t.screen.refusal.limit}
              value={formatBRL(outcome.riskLimitCentavos)}
            />
            <OneLotLoss maxLossCentavos={outcome.oneLotMaxLossCentavos} />
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <Link
              href="/configuracoes/risco"
              // A view keeps the question form below, whose button is the primary one.
              className={buttonVariants({
                variant: input.kind === "view" ? "outline" : "default",
                size: "sm",
              })}
            >
              {t.screen.refusal.changeLimit}
            </Link>
            <Link
              href={`/carteira/nova-operacao?${builderQuery}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              {t.screen.refusal.openBuilder}
            </Link>
            {backToSuggestion}
          </div>
        </Panel>
      ) : (
        <div className="flex flex-col items-start gap-2">
          <ErrorNotice>{t.screen.errors[outcome.error]}</ErrorNotice>
          {backToSuggestion}
        </div>
      )}
      {input.kind === "view" && (
        <Panel className="max-w-[40rem]">
          <PlanViewQuestion initialTicker={input.underlying} initialView={input.view} />
        </Panel>
      )}
    </>
  );
}
