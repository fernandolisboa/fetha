import { TriangleAlert } from "lucide-react";

import { formatPriceBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { cn } from "@/lib/utils";
import { PayoffChart, RiskNotice } from "@/modules/portfolio/client";

import { payoffSummarySentence, summarizePayoff } from "../payoff-summary";
import type { IdeaCard } from "../research";
import type { IdeaAlert } from "../research-rules";
import { t } from "../strings";
import { LegsTable } from "./legs-table";
import { PayoffFigures } from "./lot-parts";

function alertText(alert: Exclude<IdeaAlert, { kind: "limit_breach" }>): string {
  switch (alert.kind) {
    case "rule_no_longer_holds":
      return t.research.alerts.rule_no_longer_holds(formatSessionDate(alert.foundOn));
    case "near_expiry":
      return t.research.alerts.near_expiry(alert.sessionsLeft);
  }
}

function IdeaAlerts({ alerts }: { alerts: readonly IdeaAlert[] }) {
  const notices = alerts.flatMap((alert) => (alert.kind === "limit_breach" ? [] : [alert]));
  const breaches = alerts.flatMap((alert) => (alert.kind === "limit_breach" ? [alert.breach] : []));
  return (
    <>
      {notices.length > 0 && (
        <ul aria-label={t.research.alertsLabel} className="flex flex-col gap-1">
          {notices.map((alert) => (
            <li
              key={alert.kind}
              className="flex items-start gap-1.5 text-[13px] text-pretty"
              style={{ color: "var(--warning)" }}
            >
              <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
              {alertText(alert)}
            </li>
          ))}
        </ul>
      )}
      <RiskNotice breaches={breaches} announce={false} />
    </>
  );
}

export type IdeaBodyData = Pick<
  IdeaCard,
  | "underlying"
  | "expiry"
  | "legs"
  | "netPremium"
  | "maxLoss"
  | "maxGain"
  | "breakEvens"
  | "alerts"
  | "chart"
  | "probabilityOfProfit"
>;

// The alerts, sentence, figures, lot and payoff of one priced lot, shared by the research card
// and the asset page's operation card.
export function IdeaBody({ idea, stale = false }: { idea: IdeaBodyData; stale?: boolean }) {
  const hasStockLeg = idea.legs.some((leg) => leg.role === "stock");
  const summary = summarizePayoff({
    payoff: idea.chart.payoff,
    breakEvens: idea.breakEvens,
    netPremium: idea.netPremium,
    maxGain: idea.maxGain,
    maxLoss: idea.maxLoss,
  });
  const sentence = payoffSummarySentence(summary, {
    ticker: idea.underlying,
    date: formatSessionDate(idea.expiry),
    hasStockLeg,
  });

  return (
    <>
      <IdeaAlerts alerts={idea.alerts} />
      <p className={cn("text-[13px] text-pretty", stale && "opacity-75")}>{sentence}</p>
      <PayoffFigures
        maxLoss={idea.maxLoss}
        maxGain={idea.maxGain}
        probabilityOfProfit={idea.probabilityOfProfit}
        className={cn(
          "grid grid-cols-2 gap-x-6 gap-y-2 @min-[26rem]:grid-cols-4",
          stale && "opacity-75",
        )}
      />
      <LegsTable legs={idea.legs} />
      <PayoffChart
        points={idea.chart.payoff}
        spot={idea.chart.spot}
        breakEvens={idea.breakEvens}
        maxGain={idea.maxGain}
        maxLoss={idea.maxLoss}
        spotLabel={t.suggestions.chartSpot(formatPriceBRL(idea.chart.spot))}
        framed
      />
    </>
  );
}
