import type { Centavos } from "@fetha/contracts";
import type { PortfolioValuation } from "@fetha/engine";
import { Decimal } from "decimal.js";

import { formatBRL, formatPriceBRL, formatSignedBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { Panel } from "@/modules/shell";

import { RiskNotice } from "../builder/risk-notice";
import { StatBlock } from "../builder/stat-blocks";
import type { PortfolioReadModel } from "../portfolio-service";
import { t } from "../strings";

import { operationLabel, signColor } from "./display";
import { valuationNotes } from "./valuation-notes";

const labels = t.dashboard;

// Side by side in a grid, where the divider between consecutive blocks would cut across a row.
const SUMMARY_STAT = "border-t-0 pt-0";
const SUMMARY_VALUE = "@max-[40rem]:text-[15px]";

export function signedMoney(value: Centavos | null): string {
  if (value === null) return "—";
  return formatSignedBRL(value);
}

function unmarkedCount(model: PortfolioReadModel): number {
  return (
    model.unknownSeries.length + model.expiredHoldings.length + model.pendingSettlements.length
  );
}

// The read model has no valuation when nothing is live to mark; cash stands for equity only
// when nothing unmarked is held either.
function equityOf(model: PortfolioReadModel): Centavos | null {
  if (model.valuation) {
    return model.valuation.ok ? model.valuation.value.totals.equity : null;
  }
  return unmarkedCount(model) === 0 ? (model.cash as Centavos) : null;
}

function fractionList(fractions: PortfolioReadModel["pendingFractions"]): string {
  return fractions
    .map(
      ({ fraction, ticker, exDate }) =>
        `${formatDecimal(fraction, new Decimal(fraction).decimalPlaces())} ${ticker} (${formatSessionDate(exDate)})`,
    )
    .join(", ");
}

// The engine's flat list does not say whose breach each one is, and the valuation's
// `openedAt` is the adjusted basis after a split, not the recorded opening.
function breachLines(model: PortfolioReadModel, valuation: PortfolioValuation) {
  const perOperation = valuation.operations.flatMap(({ operation: { id }, pricing }) => {
    const recorded = model.operations.find((row) => row.operation.id === id)?.operation;
    const named = recorded && {
      label: operationLabel(recorded),
      href: `/carteira/operacoes/${id}`,
    };
    return pricing.limitBreaches
      .filter((breach) => breach.limit !== "maxOpenOperations")
      .map((breach) => ({ ...breach, operation: named }));
  });
  return [
    ...perOperation,
    ...valuation.limitBreaches.filter((breach) => breach.limit === "maxOpenOperations"),
  ];
}

export function PortfolioSummary({ model }: { model: PortfolioReadModel }) {
  const valuation = model.valuation?.ok ? model.valuation.value : null;
  const totals = valuation?.totals;
  const equity = equityOf(model);
  const leftOut = valuation !== null && unmarkedCount(model) > 0;
  const notAdjusted = model.positions
    .filter((row) => row.corporateActionNormalizationSkipped)
    .map((row) => row.holding.ticker);
  return (
    <div className="@container flex flex-col gap-[14px]" data-testid="portfolio-summary">
      <Panel>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 @min-[40rem]:grid-cols-3 @min-[64rem]:grid-cols-6">
          <StatBlock
            className={SUMMARY_STAT}
            valueClassName={SUMMARY_VALUE}
            label={labels.stats.equity}
            value={equity === null ? "—" : formatBRL(equity)}
          />
          <StatBlock
            className={SUMMARY_STAT}
            valueClassName={SUMMARY_VALUE}
            label={labels.stats.cash}
            value={formatBRL(model.cash as Centavos)}
            sub={
              model.portfolio.kind === "paper" ? labels.stats.cashSubPaper : labels.stats.cashSub
            }
          />
          <StatBlock
            className={SUMMARY_STAT}
            valueClassName={SUMMARY_VALUE}
            valueColor={signColor(totals?.unrealizedPnl ?? null)}
            label={labels.stats.unrealizedPnl}
            value={signedMoney(totals?.unrealizedPnl ?? null)}
          />
          {model.greeks && (
            <>
              <StatBlock
                className={SUMMARY_STAT}
                valueClassName={SUMMARY_VALUE}
                label={labels.stats.delta}
                value={formatDecimal(model.greeks.delta, 0)}
              />
              <StatBlock
                className={SUMMARY_STAT}
                valueClassName={SUMMARY_VALUE}
                label={labels.stats.theta}
                value={`${formatPriceBRL(model.greeks.theta)} ${t.builder.greeksPanel.thetaUnit}`}
              />
              <StatBlock
                className={SUMMARY_STAT}
                valueClassName={SUMMARY_VALUE}
                label={labels.stats.vega}
                value={`${formatPriceBRL(model.greeks.vega)} ${t.builder.greeksPanel.vegaUnit}`}
              />
            </>
          )}
        </div>
      </Panel>
      {valuation && <RiskNotice breaches={breachLines(model, valuation)} />}
      {equity === null && (
        <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
          {labels.equityUnknown}
        </p>
      )}
      {leftOut && <p className="text-muted-foreground text-[12px]">{labels.equityExcludes}</p>}
      {equity !== null && notAdjusted.length > 0 && (
        <p className="text-muted-foreground text-[12px]">
          {labels.equityNotAdjusted([...new Set(notAdjusted)].join(", "))}
        </p>
      )}
      {model.pendingFractions.length > 0 && (
        <p className="text-muted-foreground text-[12px]">
          {model.portfolio.kind === "paper"
            ? labels.pendingFractionsPaper(fractionList(model.pendingFractions))
            : labels.pendingFractions(fractionList(model.pendingFractions))}
        </p>
      )}
      {valuation && valuation.notes.length > 0 && (
        <ul className="flex flex-col gap-1">
          {valuationNotes(valuation).map((text) => (
            <li key={text} className="text-muted-foreground text-[12px]">
              {text}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
