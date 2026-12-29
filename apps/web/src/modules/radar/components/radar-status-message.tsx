import { cn } from "@/lib/utils";

import type { RadarStatus } from "../radar-status";
import { radarStatusSentences } from "../radar-status-text";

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
      {radarStatusSentences(status).join(" ")}
    </p>
  );
}
