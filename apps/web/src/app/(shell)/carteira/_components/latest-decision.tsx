import { formatDate } from "@/lib/format/date-time";
import { t as decisionsT, type DecisionListItem } from "@/modules/decisions";

export function LatestDecision({ decision }: { decision: DecisionListItem }) {
  return (
    <span className="text-muted-foreground text-xs">
      {decisionsT.kind[decision.kind]} · {formatDate(decision.decidedAt)}
    </span>
  );
}
