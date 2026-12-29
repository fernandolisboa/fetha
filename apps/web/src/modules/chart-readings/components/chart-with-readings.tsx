"use client";

import { useId, useMemo, useSyncExternalStore, type ReactNode } from "react";
import Link from "next/link";
import type { SessionDate } from "@fetha/contracts";
import type { Candle } from "@fetha/engine";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { CandleChart, ChartModeToggle, useChartMode } from "@/modules/market-data/client";

import {
  chartDrawingColors,
  chartDrawingGroups,
  visibleDrawings,
  type GroupedCandleDrawing,
} from "../drawing-groups";
import {
  hiddenGroupsSnapshot,
  parseHiddenGroups,
  serverHiddenGroupsSnapshot,
  setGroupHidden,
  subscribeToHiddenGroups,
} from "../hidden-groups";
import { t } from "../strings";

export function ChartWithReadings({
  candles,
  drawings,
  ahead,
  adjustedHref,
  priceControl,
}: {
  candles: Candle[];
  drawings: GroupedCandleDrawing[];
  ahead?: SessionDate[];
  adjustedHref: string | null;
  priceControl: ReactNode;
}) {
  const ids = useId();
  const mode = useChartMode();
  const raw = useSyncExternalStore(
    subscribeToHiddenGroups,
    hiddenGroupsSnapshot,
    serverHiddenGroupsSnapshot,
  );
  const hidden = useMemo(() => parseHiddenGroups(raw), [raw]);
  const visible = useMemo(
    () => visibleDrawings(drawings, hidden, adjustedHref !== null),
    [adjustedHref, drawings, hidden],
  );
  const groups = chartDrawingGroups.filter((group) =>
    drawings.some((drawing) => drawing.group === group),
  );

  return (
    <div className="@container flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <ChartModeToggle mode={mode} />
        <div className="md:ml-auto">{priceControl}</div>
      </div>
      <CandleChart candles={candles} mode={mode} drawings={visible} ahead={ahead} />
      {adjustedHref ? (
        <p className="text-muted-foreground text-xs">
          {t.nominalNotice}{" "}
          <Link href={adjustedHref} className="text-primary underline-offset-4 hover:underline">
            {t.seeAdjusted}
          </Link>
        </p>
      ) : (
        groups.length > 0 && (
          <ul aria-label={t.legendLabel} className="flex flex-wrap gap-x-4 gap-y-2">
            {groups.map((group) => (
              <li key={group}>
                <Label
                  htmlFor={`${ids}-${group}`}
                  className="min-h-8 cursor-pointer text-xs font-normal max-md:min-h-11"
                >
                  <Checkbox
                    id={`${ids}-${group}`}
                    checked={!hidden.includes(group)}
                    onCheckedChange={(checked) => {
                      setGroupHidden(group, !checked);
                    }}
                  />
                  <span
                    aria-hidden="true"
                    className="h-0.5 w-3"
                    style={{ backgroundColor: `var(${chartDrawingColors[group]})` }}
                  />
                  {t.groups[group]}
                </Label>
              </li>
            ))}
          </ul>
        )
      )}
      {!adjustedHref && visible.some((drawing) => drawing.group !== "expected_range") && (
        // The phone chart names no line on its price axis (`axisTag`, 560px).
        <p className="text-muted-foreground text-xs @min-[35rem]:hidden">
          {t.valuesIn}{" "}
          <a
            href="#leituras"
            className="text-primary inline-flex min-h-11 items-center underline-offset-4 hover:underline"
          >
            {t.panel.title}
          </a>
          .
        </p>
      )}
    </div>
  );
}
