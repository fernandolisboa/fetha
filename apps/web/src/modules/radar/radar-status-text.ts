import { formatSessionDate } from "@/lib/format/date-time";

import type { RadarStatus } from "./radar-status";
import { t } from "./strings";

export function radarStatusSentences(status: RadarStatus): string[] {
  const pendingSentence = (pending: number) => (pending > 0 ? [t.panel.pending(pending)] : []);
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
      return status.reason === "no_data"
        ? [t.status.noData(date), ...pendingSentence(status.pending)]
        : [t.status.unread(date)];
    }
    case "late":
      return [
        status.session
          ? t.status.late(formatSessionDate(status.session), status.overdueSessions)
          : t.status.neverReadLate(status.overdueSessions),
      ];
    case "nothing_found": {
      const { checked, notEvaluable, pending } = status;
      const date = formatSessionDate(status.session);
      return [
        pending > 0 ? t.status.nothingFoundSoFar(date) : t.status.nothingFound(date),
        ...(notEvaluable > 0 ? [t.status.notEvaluable(notEvaluable, checked + notEvaluable)] : []),
        ...pendingSentence(pending),
      ];
    }
    case "found_unpriced":
      return [
        t.status.foundUnpriced(formatSessionDate(status.session), status.count),
        ...pendingSentence(status.pending),
      ];
  }
}
