export type FirstStepId = "capital" | "asset" | "reading" | "suggestion";

export interface FirstStepsInput {
  dismissed: boolean;
  capitalDeclared: boolean;
  firstTicker: string | null;
  assetTourDismissed: boolean;
  openSuggestionId: string | null;
  tested: boolean;
}

interface StepState {
  done: boolean;
  current: boolean;
}

export type FirstStep = StepState &
  (
    | { id: "asset" }
    | { id: "suggestion"; href: string; hasSuggestion: boolean }
    | { id: Exclude<FirstStepId, "asset" | "suggestion">; href: string }
  );

const DEFAULT_TICKER = "PETR4";

export function firstSteps(input: FirstStepsInput): FirstStep[] | null {
  if (input.dismissed) return null;
  const steps: FirstStep[] = [
    {
      id: "capital",
      done: input.capitalDeclared,
      current: false,
      href: "/configuracoes/risco",
    },
    { id: "asset", done: input.firstTicker !== null, current: false },
    {
      id: "reading",
      done: input.assetTourDismissed,
      current: false,
      href: `/ativos/${input.firstTicker ?? DEFAULT_TICKER}`,
    },
    {
      id: "suggestion",
      done: input.tested,
      current: false,
      href: input.openSuggestionId ? `/sugestoes/${input.openSuggestionId}` : "/?aba=radar",
      hasSuggestion: input.openSuggestionId !== null,
    },
  ];
  const next = steps.find((step) => !step.done);
  if (!next) return null;
  next.current = true;
  return steps;
}
