import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatSessionDate } from "@/lib/format/date-time";
import { Panel } from "@/modules/shell";

import { tradeSummary } from "../display";
import type { RebalanceProposalRecord } from "../proposals-repository";
import { t } from "../strings";

const columns = t.history.columns;

// A portfolio's past proposals, applied, executed, ignored or superseded (docs/adr/0093).
export function RebalanceHistory({ history }: { history: RebalanceProposalRecord[] }) {
  return (
    <Panel title={t.history.title}>
      {history.length === 0 ? (
        <p className="text-muted-foreground text-[13px]">{t.history.empty}</p>
      ) : (
        <Table stacked aria-label={t.history.title}>
          <TableHeader>
            <TableRow>
              <TableHead>{columns.session}</TableHead>
              <TableHead>{columns.trigger}</TableHead>
              <TableHead>{columns.trades}</TableHead>
              <TableHead>{columns.status}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {history.map((record) => (
              <TableRow key={record.id}>
                <TableCell data-stack="title" className="font-mono tabular-nums">
                  {formatSessionDate(record.session)}
                </TableCell>
                <TableCell data-label={columns.trigger}>
                  {t.history.triggers[record.trigger]}
                </TableCell>
                <TableCell data-label={columns.trades} className="font-mono text-[12px]">
                  {tradeSummary(record.proposal.trades)}
                </TableCell>
                <TableCell data-label={columns.status} className="text-muted-foreground">
                  {t.history.statuses[record.status]}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </Panel>
  );
}
