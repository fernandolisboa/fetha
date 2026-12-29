import { cn } from "@/lib/utils";
import { formatSessionDate } from "@/lib/format/date-time";

import type { RadarStatus } from "../radar-status";
import { t } from "../strings";

function sentences(status: RadarStatus): string[] {
  switch (status.kind) {
    case "not_run":
      return [
        t.status.notRun,
        status.newestClose
          ? t.status.newestClose(formatSessionDate(status.newestClose))
          : t.status.notRunSchedule,
      ];
    case "not_checked": {
      const date = formatSessionDate(status.session);
      return [status.reason === "no_data" ? t.status.noData(date) : t.status.unread(date)];
    }
    case "late":
      return [t.status.late(formatSessionDate(status.session), status.overdueSessions)];
    case "nothing_found": {
      const { checked, notEvaluable, pending } = status;
      return [
        t.status.nothingFound(formatSessionDate(status.session)),
        ...(notEvaluable > 0 ? [t.status.notEvaluable(notEvaluable, checked + notEvaluable)] : []),
        ...(pending > 0 ? [t.panel.pending(pending)] : []),
      ];
    }
    case "found_unpriced":
      return [t.status.foundUnpriced(formatSessionDate(status.session), status.count)];
  }
}

export function RadarStatusMessage({ status }: { status: RadarStatus }) {
  return (
    <p
      className={cn(
        "text-xs text-pretty",
        status.kind === "late" ? "text-warning" : "text-muted-foreground",
      )}
      data-testid="radar-status"
      data-status={status.kind}
    >
      {sentences(status).join(" ")}
    </p>
  );
}
