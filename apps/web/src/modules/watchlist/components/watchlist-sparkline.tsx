import { formatPercentColumn } from "@/lib/format/percent";

import { t } from "../strings";
import { SPARKLINE_HEIGHT, SPARKLINE_WIDTH, type Sparkline } from "../sparkline";

const COLOR: Record<Sparkline["direction"], string> = {
  up: "var(--up)",
  down: "var(--down)",
  flat: "var(--muted)",
};

export function WatchlistSparkline({
  ticker,
  sparkline,
}: {
  ticker: string;
  sparkline: Sparkline | null;
}) {
  if (!sparkline) {
    return (
      <span className="text-muted-foreground font-mono" data-testid="watchlist-sparkline-empty">
        —
      </span>
    );
  }

  const color = COLOR[sparkline.direction];

  return (
    <div
      className="flex items-center justify-end gap-2 @max-[36rem]/table:justify-start"
      data-testid="watchlist-sparkline"
    >
      <svg
        role="img"
        aria-label={t.table.sparklineLabel(ticker, sparkline.sessions)}
        width={SPARKLINE_WIDTH}
        height={SPARKLINE_HEIGHT}
        viewBox={`0 0 ${String(SPARKLINE_WIDTH)} ${String(SPARKLINE_HEIGHT)}`}
        className="shrink-0 @max-[36rem]/table:min-w-0 @max-[36rem]/table:shrink"
      >
        <polyline
          points={sparkline.points}
          fill="none"
          strokeWidth={1.5}
          strokeLinecap="round"
          strokeLinejoin="round"
          style={{ stroke: color }}
        />
      </svg>
      <span className="font-mono whitespace-nowrap tabular-nums" style={{ color }}>
        {formatPercentColumn(sparkline.changeFraction)}
      </span>
    </div>
  );
}
