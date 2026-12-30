import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronDown } from "lucide-react";
import { tickerSchema } from "@fetha/contracts";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { buttonVariants } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatDate, formatSessionDate } from "@/lib/format/date-time";
import { isAnalysisAvailable } from "@/modules/ai-models";
import { ChatPanelButton } from "@/modules/chat";
import {
  allowedDecisionKinds,
  getMyAnalysisUsage,
  getMyDecisionsBySuggestionId,
  getMyLatestAnalyses,
  t as decisionsT,
} from "@/modules/decisions";
import { AnalysisDialog, DecisionBar } from "@/modules/decisions/client";
import {
  getMyLimitBreaches,
  getMyPortfolios,
  RiskNotice,
  type LimitCheckResult,
} from "@/modules/portfolio";
import { SimulateDialog } from "@/modules/portfolio/client";
import { getPreferences } from "@/modules/preferences";
import {
  groupSuggestionsByStructureCap,
  SuggestionCard,
  SuggestionRow,
  simulateSuggestionAction,
  t,
  type StructureOverflowGroup,
  type SuggestionView,
} from "@/modules/radar";
import { SeenTracker } from "@/modules/radar/client";

function LimitCheck({ result }: { result: LimitCheckResult }) {
  switch (result.kind) {
    case "no_risk_profile":
      return (
        <p className="text-muted-foreground text-xs">
          <Link href="/configuracoes/risco" className={cn(standaloneLink, "text-primary")}>
            {t.suggestions.noRiskProfile}
          </Link>
        </p>
      );
    case "unpriced":
      return null;
    case "checked":
      return result.breaches.length > 0 ? (
        <RiskNotice breaches={result.breaches} />
      ) : (
        <p className="text-muted-foreground text-xs">{t.suggestions.withinLimits}</p>
      );
  }
}

// The suggestion cards with the viewer's own layer on top (docs/adr/0067): their risk check,
// their decision on each (none on an archived one, docs/adr/0073) and the analysis they may ask
// for. `onPage` drops the link to the suggestion's own page, and the card's headline, when the
// card is that page. While the viewer has automatic archiving on, the cards they have on screen
// are recorded as seen (docs/adr/0074); with it off nothing is recorded.
export async function SuggestionList({
  suggestions,
  onPage = false,
}: {
  suggestions: SuggestionView[];
  onPage?: boolean;
}) {
  const ids = suggestions.map((suggestion) => suggestion.id);
  const [decisions, analyses, usage, checks, preferences, portfolios] = await Promise.all([
    getMyDecisionsBySuggestionId(ids),
    getMyLatestAnalyses("suggestion", ids),
    getMyAnalysisUsage(),
    getMyLimitBreaches(
      suggestions.map((suggestion) => ({
        underlying: tickerSchema.parse(suggestion.underlying),
        legs: suggestion.entryLegs.map(({ role, side, ticker, quantity }) => ({
          role,
          side,
          ticker,
          quantity,
        })),
        at: suggestion.pricing.at,
      })),
    ),
    getPreferences(),
    getMyPortfolios(),
  ]);
  const available = await isAnalysisAvailable();
  const paperPortfolios = portfolios
    .filter((portfolio) => portfolio.kind === "paper" && !portfolio.archivedAt)
    .map(({ id, name }) => ({ id, name }));

  const compact = !onPage && preferences.suggestionDensity === "compact";

  const cardById = new Map(
    suggestions.map((suggestion, index) => {
      const decision = decisions.get(suggestion.id);
      const risk = <LimitCheck result={checks[index] ?? { kind: "unpriced" }} />;
      const decisionBar =
        decision || suggestion.validity.archived ? null : (
          <DecisionBar
            key={suggestion.id}
            originKind="suggestion"
            targetId={suggestion.id}
            allowedKinds={allowedDecisionKinds({ kind: "suggestion" })}
            defaultHorizon={suggestion.horizon}
            defaultInstrument={suggestion.underlying}
          />
        );
      const actionsNode = (
        <>
          {!onPage && (
            <Link
              href={`/sugestoes/${suggestion.id}`}
              className={buttonVariants({ variant: "outline", size: "sm" })}
            >
              {t.suggestions.actions.recipe}
            </Link>
          )}
          <Link
            href={`/carteira/nova-operacao?sugestao=${suggestion.id}`}
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            {t.suggestions.actions.builder}
          </Link>
          <Link
            href={`/planos/novo?sugestao=${suggestion.id}`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            {t.suggestions.actions.plan}
          </Link>
          <ChatPanelButton
            size="sm"
            subject={{ kind: "suggestion", ticker: suggestion.underlying, id: suggestion.id }}
            decision={decisionBar}
            label={`${suggestion.structure.name}, ${suggestion.recipe.definition.name}`}
          />
          <SimulateDialog
            paperPortfolios={paperPortfolios}
            simulate={simulateSuggestionAction.bind(null, suggestion.id)}
          />
          <AnalysisDialog
            subjectKind="suggestion"
            subjectId={suggestion.id}
            latest={analyses.get(suggestion.id) ?? null}
            usage={usage}
            available={available}
          />
          {decision ? (
            <span className="text-muted-foreground text-xs" data-testid="suggestion-decision">
              {t.suggestions.answered(
                decisionsT.kind[decision.kind],
                formatDate(decision.decidedAt),
              )}
            </span>
          ) : suggestion.validity.archived ? (
            <span className="text-muted-foreground text-xs" data-testid="suggestion-archived">
              {t.suggestions.archivedCard(formatSessionDate(suggestion.validity.supersededBy))}
            </span>
          ) : (
            decisionBar
          )}
        </>
      );
      const card = compact ? (
        <SuggestionRow suggestion={suggestion} risk={risk} actions={actionsNode} />
      ) : (
        <SuggestionCard
          suggestion={suggestion}
          headline={!onPage}
          risk={risk}
          actions={actionsNode}
        />
      );
      // Off the page each card is framed, so the list's own title never reads as part of the first
      // card; the wrapper always carries the id the seen tracker observes. A compact row (card B,
      // docs/adr/0067 amendment) carries its own hairline and padding, so the wrapper adds neither.
      return [
        suggestion.id,
        <div
          key={suggestion.id}
          data-suggestion-id={suggestion.id}
          className={
            onPage
              ? undefined
              : compact
                ? "border-border col-span-full overflow-hidden rounded-[var(--radius)] border"
                : "border-border rounded-[var(--radius)] border p-3"
          }
        >
          {card}
        </div>,
      ] as const;
    }),
  );

  const grouped = groupSuggestionsByStructureCap(suggestions);
  const top = grouped.top.map((suggestion) => cardById.get(suggestion.id));
  const overflowSections = grouped.overflow.map((group) => (
    <StructureOverflow key={group.structureId} group={group} cardById={cardById} />
  ));
  const cards = [...top, ...overflowSections];

  return !preferences.suggestionArchive.enabled ? (
    cards
  ) : (
    <SeenTracker ids={ids}>{cards}</SeenTracker>
  );
}

function StructureOverflow({
  group,
  cardById,
}: {
  group: StructureOverflowGroup;
  cardById: Map<string, ReactNode>;
}) {
  return (
    <Collapsible className="col-span-full flex flex-col gap-3">
      <CollapsibleTrigger
        className={buttonVariants({
          variant: "outline",
          size: "sm",
          className: "group/structure-overflow self-start",
        })}
      >
        {t.suggestions.moreOfStructure(group.structureName, group.suggestions.length)}
        <ChevronDown
          aria-hidden="true"
          className="size-4 transition-transform group-data-[panel-open]/structure-overflow:rotate-180"
        />
      </CollapsibleTrigger>
      {/* keepMounted: the cards stay in the DOM while collapsed, hidden at zero intersection, so
          SeenTracker (docs/adr/0074) can still observe their [data-suggestion-id] node and count
          them once the viewer opens this disclosure. */}
      <CollapsibleContent keepMounted className="flex flex-col gap-3">
        {group.suggestions.map((suggestion) => cardById.get(suggestion.id))}
      </CollapsibleContent>
    </Collapsible>
  );
}
