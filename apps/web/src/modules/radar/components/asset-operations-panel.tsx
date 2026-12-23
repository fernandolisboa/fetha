"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";

import type { OperationChatButton } from "@/components/operation-chat-button";
import { Button, buttonVariants } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { DEFAULT_RISK_PROFILE } from "@/modules/portfolio/client";
import { Panel } from "@/modules/shell/client";

import type { AssetOperations, RecipeOut } from "../asset-operations";
import {
  findAssetOperationsAction,
  type FindAssetOperationsActionResult,
} from "../asset-operations-actions";
import { t } from "../strings";
import { AssetOperationCard, builderHref, KindBadge } from "./asset-operation-card";

const GRID = "grid gap-3 @min-[56rem]:grid-cols-2 @min-[120rem]:grid-cols-3";
const strings = t.assetOperations;

type Answer = Exclude<FindAssetOperationsActionResult, { status: "error" }>;
type ActionError = Extract<FindAssetOperationsActionResult, { status: "error" }>["error"];

function OutRow({ recipe, label, ticker }: { recipe: RecipeOut; label: string; ticker: string }) {
  return (
    <li className="border-line-soft flex flex-col gap-1 border-t py-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-medium">{recipe.name}</span>
        <KindBadge kind={recipe.kind} legCount={recipe.legCount} />
      </div>
      <p className="text-muted-foreground text-xs text-pretty">
        {label}:{" "}
        {recipe.conditions.map((lines) => lines.map((line) => line.text).join(" ")).join(" · ")}
      </p>
      {recipe.figures && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-mono text-xs tabular-nums">
            {strings.figures(
              formatBRL(recipe.figures.maxLoss),
              recipe.figures.maxGain === "unbounded"
                ? t.suggestions.figures.gainUnbounded
                : formatBRL(recipe.figures.maxGain),
            )}
          </span>
          <Link
            href={builderHref(ticker, recipe.recipeId)}
            className="text-primary inline-flex items-center text-xs underline-offset-4 hover:underline max-md:min-h-11"
          >
            {t.suggestions.actions.builder}
          </Link>
        </div>
      )}
    </li>
  );
}

function OutFold({
  title,
  label,
  recipes,
  ticker,
}: {
  title: string;
  label: string;
  recipes: readonly RecipeOut[];
  ticker: string;
}) {
  if (recipes.length === 0) return null;
  return (
    <Collapsible className="flex flex-col gap-2" data-testid="asset-operations-out">
      <CollapsibleTrigger
        className={buttonVariants({
          variant: "outline",
          size: "sm",
          className: "group/out self-start max-md:min-h-11",
        })}
      >
        {title}
        <ChevronDown
          aria-hidden="true"
          className="size-4 transition-transform group-data-[panel-open]/out:rotate-180"
        />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ul className="flex flex-col">
          {recipes.map((recipe) => (
            <OutRow key={recipe.recipeId} recipe={recipe} label={label} ticker={ticker} />
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

function RegistryNotice({ since }: { since: AssetOperations["registryBehindSince"] }) {
  if (!since) return null;
  return (
    <p className="text-[13px] text-pretty" style={{ color: "var(--warning)" }}>
      {strings.registryBehind(formatSessionDate(since))}
    </p>
  );
}

function noneText({ heldButOut, notHolding, notEvaluable }: AssetOperations): string {
  if (heldButOut.length > 0) return strings.noneToSetUp;
  if (notEvaluable.length > 0 && notHolding.length === 0) return strings.nothingChecked;
  if (notEvaluable.length > 0) return strings.noneChecked(notEvaluable.length);
  return strings.noneHolds;
}

function Operations({
  ticker,
  operations,
  ChatButton,
}: {
  ticker: string;
  operations: AssetOperations;
  ChatButton?: OperationChatButton;
}) {
  const { holding, heldButOut, notHolding, notEvaluable } = operations;
  return (
    <div className="@container flex flex-col gap-3">
      <p className="text-[13px] text-pretty" data-testid="asset-operations-summary">
        {strings.summary(
          formatSessionDate(operations.close),
          operations.recipesChecked - notEvaluable.length,
          operations.recipesInBook,
          holding.length + heldButOut.length,
        )}
      </p>
      {operations.usingDefaultProfile && (
        <p className="text-muted-foreground text-xs text-pretty">
          {t.research.defaultProfile(formatBRL(DEFAULT_RISK_PROFILE.declaredCapital))}{" "}
          <Link
            href="/configuracoes/risco"
            className="text-primary underline-offset-4 hover:underline"
          >
            {t.research.declareProfile}
          </Link>
        </p>
      )}
      {operations.timedOut && (
        <p className="text-[13px] text-pretty" style={{ color: "var(--warning)" }}>
          {strings.timedOut}
        </p>
      )}
      {operations.options.label !== "liquid" && (
        <p className="text-[13px] text-pretty" style={{ color: "var(--warning)" }}>
          {strings.thinTrading(operations.options.tradedSeries)}
        </p>
      )}
      <RegistryNotice since={operations.registryBehindSince} />
      {holding.length > 0 ? (
        <section className="flex flex-col gap-3" aria-label={strings.holdingTitle}>
          <h3 className="text-[15px] font-medium">
            {strings.holdingTitle}{" "}
            <span className="text-muted-foreground font-mono tabular-nums">{holding.length}</span>
          </h3>
          <p className="text-muted-foreground text-xs">{strings.bookOrder}</p>
          <div className={GRID}>
            {holding.map((operation) => (
              <AssetOperationCard
                key={operation.recipeId}
                operation={operation}
                ChatButton={ChatButton}
              />
            ))}
          </div>
        </section>
      ) : (
        !operations.timedOut && <p className="text-[13px] text-pretty">{noneText(operations)}</p>
      )}
      {heldButOut.length > 0 && (
        <section className="flex flex-col gap-1" aria-label={strings.heldButOutTitle}>
          <h3 className="text-[13px] font-medium">{strings.heldButOutTitle}</h3>
          <ul className="flex flex-col gap-0.5 text-xs">
            {heldButOut.map((recipe) => (
              <li key={recipe.recipeId} className="text-pretty">
                {recipe.name}:{" "}
                <span className="text-muted-foreground">{strings.reasons[recipe.reason]}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
      <OutFold
        title={strings.notToday(notHolding.length)}
        label={strings.failed}
        recipes={notHolding}
        ticker={ticker}
      />
      <OutFold
        title={strings.notChecked(notEvaluable.length)}
        label={strings.missing}
        recipes={notEvaluable}
        ticker={ticker}
      />
    </div>
  );
}

export function AssetOperationsAnswer({
  ticker,
  answer,
  ChatButton,
}: {
  ticker: string;
  answer: Answer;
  ChatButton?: OperationChatButton;
}) {
  switch (answer.status) {
    case "ok":
      return <Operations ticker={ticker} operations={answer.operations} ChatButton={ChatButton} />;
    case "no_data":
      return <p className="text-[13px] text-pretty">{strings.noData}</p>;
    case "stale":
      return (
        <p className="text-[13px] text-pretty">
          {strings.stale(
            formatSessionDate(answer.lastClose),
            formatSessionDate(answer.newestClose),
          )}
        </p>
      );
    case "no_options":
      return (
        <div className="flex flex-col gap-2">
          <p className="text-[13px] text-pretty">{strings.noOptions}</p>
          <RegistryNotice since={answer.registryBehindSince} />
        </div>
      );
  }
}

export function AssetOperationsPanel({
  ticker,
  hasOptions,
  ChatButton,
}: {
  ticker: string;
  hasOptions: boolean | null;
  ChatButton?: OperationChatButton;
}) {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [error, setError] = useState<ActionError | null>(null);
  const [pending, setPending] = useState(false);

  async function find() {
    setPending(true);
    setError(null);
    try {
      const outcome = await findAssetOperationsAction(ticker);
      if (outcome.status === "error") setError(outcome.error);
      else setAnswer(outcome);
    } catch {
      setError("unavailable");
    } finally {
      setPending(false);
    }
  }

  return (
    <div data-testid="asset-operations">
      <Panel title={strings.title(ticker)}>
        {hasOptions === false ? (
          <p className="text-muted-foreground text-[13px] text-pretty">{strings.noOptions}</p>
        ) : (
          <>
            <p className="text-muted-foreground text-xs text-pretty">{strings.intro}</p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <Button
                type="button"
                variant="outline"
                className="max-md:min-h-11"
                disabled={pending}
                aria-busy={pending}
                onClick={() => void find()}
              >
                {pending ? strings.pending : answer ? strings.again : strings.button}
              </Button>
              <p aria-live="polite" className="sr-only">
                {pending ? strings.pending : null}
              </p>
              <p
                aria-live="polite"
                className="text-[13px] text-pretty empty:hidden"
                style={{ color: "var(--danger)" }}
              >
                {error ? strings.errors[error] : null}
              </p>
            </div>
            {answer && (
              <AssetOperationsAnswer ticker={ticker} answer={answer} ChatButton={ChatButton} />
            )}
          </>
        )}
      </Panel>
    </div>
  );
}
