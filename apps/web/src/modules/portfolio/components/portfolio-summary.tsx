import type { Centavos } from "@fetha/contracts";

import { formatBRL, formatPriceBRL } from "@/lib/format/brl";
import { formatDecimal } from "@/lib/format/decimal";
import { Panel } from "@/modules/shell";

import { RiskNotice } from "../builder/risk-notice";
import { StatBlock } from "../builder/stat-blocks";
import type { PortfolioReadModel } from "../portfolio-service";
import { t } from "../strings";

import { valuationNotes } from "./valuation-notes";

const labels = t.dashboard;

// Stacked above the tables on a narrow screen, the stats sit side by side in a grid, where the
// divider between consecutive blocks would cut across a row.
const SUMMARY_STAT = "@max-[64rem]:border-t-0 @max-[64rem]:pt-0";
const SUMMARY_VALUE = "@max-[40rem]:text-[15px]";

export function signedMoney(value: Centavos | null): string {
  if (value === null) return "—";
  return value > 0 ? `+ ${formatBRL(value)}` : formatBRL(value);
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

export function PortfolioSummary({ model }: { model: PortfolioReadModel }) {
  const valuation = model.valuation?.ok ? model.valuation.value : null;
  const totals = valuation?.totals;
  const equity = equityOf(model);
  const leftOut = valuation !== null && unmarkedCount(model) > 0;
  return (
    <div className="order-1 flex flex-col gap-[14px] @min-[64rem]:order-2">
      <Panel>
        <div className="grid grid-cols-2 gap-x-6 gap-y-3 @min-[40rem]:grid-cols-3 @min-[64rem]:flex @min-[64rem]:flex-col">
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
      {valuation && <RiskNotice breaches={valuation.limitBreaches} />}
      {equity === null && (
        <p role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
          {labels.equityUnknown}
        </p>
      )}
      {leftOut && <p className="text-muted-foreground text-[12px]">{labels.equityExcludes}</p>}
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
