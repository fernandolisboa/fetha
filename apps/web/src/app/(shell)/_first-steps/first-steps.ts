export type FirstStepId = "capital" | "asset" | "reading" | "suggestion";

export interface FirstStepsInput {
  dismissed: boolean;
  capitalDeclared: boolean;
  firstTicker: string | null;
  assetOpened: boolean;
  openSuggestionId: string | null;
  tested: boolean;
}

export type FirstStep =
  | { id: "asset"; done: boolean; current: boolean }
  | { id: Exclude<FirstStepId, "asset">; done: boolean; current: boolean; href: string };

const DEFAULT_TICKER = "PETR4";

export function firstSteps(input: FirstStepsInput): FirstStep[] | null {
  if (input.dismissed) return null;
  const done: Record<FirstStepId, boolean> = {
    capital: input.capitalDeclared,
    asset: input.firstTicker !== null,
    reading: input.assetOpened,
    suggestion: input.tested,
  };
  const current = (Object.keys(done) as FirstStepId[]).find((id) => !done[id]);
  if (!current) return null;
  const state = (id: FirstStepId) => ({ done: done[id], current: id === current });
  return [
    { id: "capital", ...state("capital"), href: "/configuracoes/risco" },
    { id: "asset", ...state("asset") },
    {
      id: "reading",
      ...state("reading"),
      href: `/ativos/${input.firstTicker ?? DEFAULT_TICKER}`,
    },
    {
      id: "suggestion",
      ...state("suggestion"),
      href: input.openSuggestionId ? `/sugestoes/${input.openSuggestionId}` : "/?aba=radar",
    },
  ];
}
