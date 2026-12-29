import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { formatBRL, formatPriceBRL } from "@/lib/format/brl";
import { formatQuantity } from "@/lib/format/quantity";

import type { BuildPlanOutcome } from "../actions";
import { t } from "../strings";
import { InstrumentCell, legTotalCentavos } from "./plan-parts";

type Ok = Extract<BuildPlanOutcome, { status: "ok" }>;

export function PlanOrdersTable({
  legs,
  seriesByTicker,
}: {
  legs: Ok["plan"]["legs"];
  seriesByTicker: Ok["seriesByTicker"];
}) {
  return (
    <Table stacked>
      <TableHeader>
        <TableRow>
          <TableHead>{t.screen.orders.side}</TableHead>
          <TableHead>{t.screen.orders.instrument}</TableHead>
          <TableHead className="text-right">{t.screen.orders.quantity}</TableHead>
          <TableHead className="text-right">{t.screen.orders.limitPrice}</TableHead>
          <TableHead className="text-right">{t.screen.orders.total}</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {legs.map(({ leg, limitPrice }, index) => (
          <TableRow key={index}>
            <TableCell
              data-stack="title"
              className="font-medium"
              style={{ color: leg.side === "buy" ? "var(--up)" : "var(--down)" }}
            >
              {leg.side === "buy" ? t.screen.orders.buy : t.screen.orders.sell}
            </TableCell>
            <TableCell
              data-label={t.screen.orders.instrument}
              data-stack="full"
              className="py-1.5 whitespace-normal"
            >
              <InstrumentCell leg={leg} series={seriesByTicker[leg.ticker]} />
            </TableCell>
            <TableCell
              data-label={t.screen.orders.quantity}
              className="text-right font-mono tabular-nums"
            >
              {formatQuantity(leg.quantity)}
            </TableCell>
            <TableCell
              data-label={t.screen.orders.limitPrice}
              className="text-right font-mono tabular-nums"
            >
              {formatPriceBRL(limitPrice)}
            </TableCell>
            <TableCell
              data-label={t.screen.orders.total}
              className="text-right font-mono tabular-nums"
            >
              {formatBRL(legTotalCentavos(limitPrice, leg.quantity))}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
