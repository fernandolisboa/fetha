import Link from "next/link";
import { Circle, CircleCheck } from "lucide-react";

import { standaloneLink } from "@/components/text-link";
import { cn } from "@/lib/utils";
import { hasMySuggestionOrResearchDecision } from "@/modules/decisions";
import { getMyDeclaredCapital, hasMyAnyOperation } from "@/modules/portfolio";
import { getPreferences } from "@/modules/preferences";
import { getMyTodaySuggestions } from "@/modules/radar";
import { Panel } from "@/modules/shell";
import { AddInstrumentCombobox, getMyWatchlistTickers } from "@/modules/watchlist";

import { DismissFirstSteps } from "./dismiss-first-steps";
import { RecordFirstStepsDone } from "./record-first-steps-done";
import { firstSteps, type FirstStep } from "./first-steps";
import { t } from "./strings";

export async function FirstSteps() {
  const preferences = await getPreferences();
  if (preferences.firstStepsDismissed) return null;

  const [capital, tickers, today, decided, operated] = await Promise.all([
    getMyDeclaredCapital(),
    getMyWatchlistTickers(),
    getMyTodaySuggestions(),
    hasMySuggestionOrResearchDecision(),
    hasMyAnyOperation(),
  ]);
  const steps = firstSteps({
    dismissed: false,
    capitalDeclared: capital !== null,
    firstTicker: tickers[0] ?? null,
    assetTourDismissed: preferences.assetTourDismissed,
    openSuggestionId: today.kind === "open" ? (today.suggestions[0]?.id ?? null) : null,
    tested: decided || operated,
  });
  // Finished once is finished: a watchlist emptied later does not bring the steps back.
  if (!steps) return <RecordFirstStepsDone />;

  return (
    <Panel className="@container gap-2">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-[13px] font-medium">{t.title}</h2>
        <DismissFirstSteps />
      </div>
      <ol
        className="grid grid-cols-1 gap-2 @min-[36rem]:grid-cols-2 @min-[64rem]:grid-cols-4"
        data-testid="first-steps"
      >
        {steps.map((step) => (
          <Step key={step.id} step={step} />
        ))}
      </ol>
    </Panel>
  );
}

function Step({ step }: { step: FirstStep }) {
  const strings = t.steps[step.id];
  const Icon = step.done ? CircleCheck : Circle;
  const tone = step.done ? "text-muted-foreground" : "text-primary";
  const sentence =
    step.id === "suggestion" && !step.hasSuggestion ? t.steps.suggestion.none : strings.sentence;
  return (
    <li
      className={cn(
        "flex items-start gap-2 rounded-[var(--radius)] border p-2",
        step.done && "@max-[36rem]:py-0",
        step.current ? "border-primary bg-secondary" : "border-line-soft",
      )}
      aria-current={step.current ? "step" : undefined}
    >
      <Icon
        aria-hidden="true"
        className={cn(
          "touch:mt-3.5 mt-2 size-4 shrink-0",
          step.done ? "text-primary" : "text-muted-foreground",
        )}
      />
      <div className="flex min-w-0 flex-col items-start">
        {step.id === "asset" ? (
          <AddInstrumentCombobox inlineLabel={strings.action} inlineClassName={tone} />
        ) : (
          <Link href={step.href} className={cn(standaloneLink, "text-sm font-medium", tone)}>
            {strings.action}
          </Link>
        )}
        <span className="sr-only">{step.done ? t.done : t.pending}</span>
        <p
          className={cn(
            "text-muted-foreground text-xs text-pretty",
            step.done && "@max-[36rem]:hidden",
          )}
        >
          {sentence}
        </p>
      </div>
    </li>
  );
}
