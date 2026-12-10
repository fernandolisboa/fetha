import { formatDecimal } from "@/lib/format/decimal";
import { formatSessionDate } from "@/lib/format/date-time";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { Panel } from "@/modules/shell";

import { PaperMarker } from "../../components/portfolio-switcher";
import { tradeSummary, tradeTicker } from "../display";
import type { RebalanceInboxEntry } from "../queries";
import { t } from "../strings";
import { ApplyProposalDialog } from "./apply-proposal-dialog";
import { ExecuteProposalDialog } from "./execute-proposal-dialog";
import { IgnoreProposalButton } from "./ignore-proposal-button";
import { ProposalDetails } from "./proposal-details";
import { ProposalDetailsDialog } from "./proposal-details-dialog";

// Open rebalance proposals in /sinais, like the plan signals (docs/adr/0093 "/sinais and the
// actions"). Nothing here sends an order: "Aplicar" writes paper fills, "Executei" records fills
// the user already got at the broker.
export function RebalanceProposalsPanel({ entries }: { entries: RebalanceInboxEntry[] }) {
  if (entries.length === 0) return null;
  const today = todaySaoPauloDate();
  return (
    <Panel title={t.inbox.title}>
      <ul className="flex flex-col">
        {entries.map(({ record, taxWarning }) => {
          const session = formatSessionDate(record.session);
          return (
            <li
              key={record.id}
              className="border-line-soft flex flex-wrap items-center justify-between gap-3 border-b py-2 text-[13px] last:border-b-0"
            >
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{t.inbox.headline(record.portfolioName)}</span>
                  {record.portfolioKind === "paper" && <PaperMarker />}
                </span>
                <span className="font-mono text-[12px] tabular-nums">
                  {tradeSummary(record.proposal.trades)}
                </span>
                <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
                  {t.inbox.session(session)}
                </span>
              </span>
              <span className="flex flex-wrap items-center justify-end gap-2">
                <ProposalDetailsDialog
                  title={t.detail.title(record.portfolioName)}
                  description={t.detail.description(session)}
                >
                  <ProposalDetails proposal={record.proposal} taxWarning={taxWarning} />
                </ProposalDetailsDialog>
                {record.portfolioKind === "paper" ? (
                  !record.portfolioArchived && <ApplyProposalDialog proposalId={record.id} />
                ) : (
                  <ExecuteProposalDialog
                    proposalId={record.id}
                    today={today}
                    trades={record.proposal.trades.map((trade, index) => ({
                      key: String(index),
                      label: tradeTicker(trade),
                      ticker: trade.ticker,
                      side: trade.side,
                      quantity: trade.quantity,
                      price: formatDecimal(trade.price, 2),
                    }))}
                  />
                )}
                <IgnoreProposalButton proposalId={record.id} />
              </span>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}
