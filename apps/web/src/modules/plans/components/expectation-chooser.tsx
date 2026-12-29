"use client";

import { useEffect, useId, useRef, useState, useTransition, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { Ticker } from "@fetha/contracts";

import type { OperationChatButton } from "@/components/operation-chat-button";
import { Button } from "@/components/ui/button";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import {
  AssetOperationsAnswer,
  findAssetOperationsAction,
  operationsForRecipes,
  radarT,
  type FindAssetOperationsActionResult,
} from "@/modules/radar/client";
import { RecipePicker, type RecipeCard, type RiskOption } from "@/modules/recipes/client";
import { Panel } from "@/modules/shell/client";

import { cardsForAnswer } from "../expectation";
import { t } from "../strings";
import { planViews, type PlanView } from "../view";

const strings = t.expectation;
const search = radarT.assetOperations;

type Found = Exclude<FindAssetOperationsActionResult, { status: "error" }>;
type FindError = Extract<FindAssetOperationsActionResult, { status: "error" }>["error"];

function Way({ title, body, children }: { title: string; body: string; children: ReactNode }) {
  return (
    <li className="border-line-soft flex flex-col gap-2 border-t pt-3">
      <h3 className="text-[13px] font-medium">{title}</h3>
      <p className="text-muted-foreground text-xs text-pretty">{body}</p>
      <div className="mt-auto">{children}</div>
    </li>
  );
}

export function ExpectationChooser({
  ticker,
  hasOptions,
  cards,
  riskOptions,
  ChatButton,
}: {
  ticker: Ticker;
  hasOptions: boolean | null;
  cards: RecipeCard[];
  riskOptions: RiskOption[] | null;
  ChatButton?: OperationChatButton;
}) {
  const router = useRouter();
  const hintId = useId();
  const todayId = useId();
  const historyId = useId();
  const [answer, setAnswer] = useState<PlanView | null>(null);
  const [open, setOpen] = useState<"today" | "history" | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [error, setError] = useState<FindError | null>(null);
  const [pending, setPending] = useState(false);
  const resultRef = useRef<HTMLDivElement>(null);
  const [navigating, startNavigation] = useTransition();

  // On a phone the three paths stack, so what a tap opened can start below the screen.
  useEffect(() => {
    const result = resultRef.current;
    if (!result || open === null) return;
    if (result.getBoundingClientRect().top > window.innerHeight * 0.7) {
      result.scrollIntoView({ block: "start" });
    }
  }, [open, found, error]);

  const builderLink = (
    <Link
      href={`/carteira/nova-operacao?ticker=${encodeURIComponent(ticker)}`}
      className="text-primary touch:min-h-11 inline-flex min-h-8 items-center self-start text-[13px] underline-offset-4 hover:underline"
    >
      {strings.builderLink}
    </Link>
  );

  if (hasOptions === false) {
    return (
      <Panel title={strings.title(ticker)}>
        <p className="text-muted-foreground text-[13px] text-pretty">{search.noOptions}</p>
        {builderLink}
      </Panel>
    );
  }

  async function find() {
    setPending(true);
    setError(null);
    try {
      const outcome = await findAssetOperationsAction(ticker);
      if (outcome.status === "error") setError(outcome.error);
      else setFound(outcome);
    } catch {
      setError("unavailable");
    } finally {
      setPending(false);
    }
  }

  const answered = answer !== null;
  const listed = answer ? cardsForAnswer(cards, answer) : [];
  const shown =
    found?.status === "ok" && answer !== "unsure"
      ? {
          ...found,
          operations: operationsForRecipes(
            found.operations,
            new Set(listed.map((card) => card.id)),
          ),
        }
      : found;
  const checkedOpen = open === "today" && found !== null;

  return (
    <Panel title={strings.title(ticker)}>
      <div className="@container flex flex-col gap-3">
        <fieldset>
          <legend className="sr-only">{strings.title(ticker)}</legend>
          <RadioGroup
            value={answer}
            onValueChange={(value) => {
              const next = planViews.find((candidate) => candidate === value);
              if (next) setAnswer(next);
            }}
            className="grid grid-cols-2 gap-x-4 gap-y-1 @2xl:flex @2xl:flex-wrap"
          >
            {planViews.map((view) => (
              <label
                key={view}
                className={cn(
                  "touch:min-h-11 flex min-h-8 cursor-pointer items-center gap-2 text-sm",
                  view === "big_move" && "col-span-2",
                )}
              >
                <RadioGroupItem value={view} />
                {strings.answers[view]}
              </label>
            ))}
          </RadioGroup>
        </fieldset>
        {!answered && (
          <p id={hintId} className="text-muted-foreground text-xs">
            {strings.hint}
          </p>
        )}
        <ol className="grid grid-cols-1 gap-3 @2xl:grid-cols-3">
          <Way title={strings.today.title} body={strings.today.body}>
            <Button
              type="button"
              variant="outline"
              disabled={!answered || pending}
              aria-busy={pending}
              aria-describedby={answered ? undefined : hintId}
              aria-expanded={open === "today"}
              aria-controls={todayId}
              onClick={() => {
                setOpen("today");
                if (open === "today" || found === null) void find();
              }}
            >
              {pending ? search.pending : checkedOpen ? strings.today.again : strings.today.button}
            </Button>
          </Way>
          <Way title={strings.plan.title} body={strings.plan.body}>
            <Button
              type="button"
              disabled={!answered || navigating}
              aria-describedby={answered ? undefined : hintId}
              onClick={() => {
                if (!answer) return;
                startNavigation(() => {
                  router.push(`/planos/novo?ticker=${ticker}&view=${answer}`);
                });
              }}
            >
              {strings.plan.button}
            </Button>
          </Way>
          <Way title={strings.history.title} body={strings.history.body}>
            <Button
              type="button"
              variant="outline"
              disabled={!answered}
              aria-describedby={answered ? undefined : hintId}
              aria-expanded={open === "history"}
              aria-controls={historyId}
              onClick={() => {
                setOpen("history");
              }}
            >
              {strings.history.button}
            </Button>
          </Way>
        </ol>
        <p aria-live="polite" className="sr-only">
          {pending ? search.pending : null}
        </p>
        <div ref={resultRef} className="hidden scroll-mt-28 has-[>:not(:empty)]:block">
          <div
            id={todayId}
            data-testid="asset-operations"
            className="flex flex-col gap-3 empty:hidden"
          >
            {open === "today" && (
              <>
                {error && (
                  <p role="alert" className="text-destructive text-[13px] text-pretty">
                    {search.errors[error]}
                  </p>
                )}
                {shown && (
                  <AssetOperationsAnswer ticker={ticker} answer={shown} ChatButton={ChatButton} />
                )}
              </>
            )}
          </div>
          <div id={historyId} className="empty:hidden">
            {open === "history" && answer && (
              <RecipePicker
                ticker={ticker}
                cards={listed}
                listKey={answer}
                riskOptions={riskOptions}
              />
            )}
          </div>
        </div>
        {builderLink}
      </div>
    </Panel>
  );
}
