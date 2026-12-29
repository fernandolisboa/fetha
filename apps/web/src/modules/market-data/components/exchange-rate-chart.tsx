"use client";

import { useId, useMemo, useState } from "react";

import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

import type { ExpectedRangeProjection } from "../expected-range-projection";
import { t } from "../strings";
import {
  averageColors,
  RateLineChart,
  type RateAverage,
  type RateLevel,
  type RatePoint,
} from "./rate-line-chart";

const labels = t.exchangeRate.chart;

export function ExchangeRateChart({
  points,
  averages,
  levels,
  expected,
}: {
  points: RatePoint[];
  averages: RateAverage[];
  levels: RateLevel[];
  expected: ExpectedRangeProjection | null;
}) {
  const ids = useId();
  const [hidden, setHidden] = useState<readonly string[]>([]);
  const groups = [
    ...averages
      .filter((average) => average.points.length > 0)
      .map(({ length }) => ({
        id: String(length),
        label: labels.average(length),
        color: averageColors[length],
      })),
    ...(levels.length > 0 ? [{ id: "levels", label: labels.levels, color: "--muted" }] : []),
    ...(expected ? [{ id: "expected_range", label: labels.expectedRange, color: "--ink" }] : []),
  ];
  const visibleAverages = useMemo(
    () => averages.filter(({ length }) => !hidden.includes(String(length))),
    [averages, hidden],
  );
  const visibleLevels = useMemo(() => (hidden.includes("levels") ? [] : levels), [levels, hidden]);
  const expectedLines = useMemo(
    () => (hidden.includes("expected_range") ? undefined : expected?.lines),
    [expected, hidden],
  );

  return (
    <div className="@container flex flex-col gap-3">
      <RateLineChart
        exchangeRate
        points={points}
        averages={visibleAverages}
        levels={visibleLevels}
        expectedLines={expectedLines}
        ahead={expected?.ahead}
      />
      {groups.length > 0 && (
        <ul aria-label={labels.legend} className="flex flex-wrap gap-x-4 gap-y-2">
          {groups.map((group) => (
            <li key={group.id}>
              <Label
                htmlFor={`${ids}-${group.id}`}
                className="min-h-8 cursor-pointer text-xs font-normal max-md:min-h-11"
              >
                <Checkbox
                  id={`${ids}-${group.id}`}
                  checked={!hidden.includes(group.id)}
                  onCheckedChange={(checked) => {
                    setHidden((current) =>
                      checked ? current.filter((id) => id !== group.id) : [...current, group.id],
                    );
                  }}
                />
                <span
                  aria-hidden="true"
                  className="h-0.5 w-3"
                  style={{ backgroundColor: `var(${group.color})` }}
                />
                {group.label}
              </Label>
            </li>
          ))}
        </ul>
      )}
      {visibleLevels.length > 0 && (
        // The phone chart names no line on its price axis (`axisTag`, 560px).
        <p className="text-muted-foreground text-xs @min-[35rem]:hidden">
          {labels.valuesIn}{" "}
          <a
            href="#medias"
            className="text-primary inline-flex min-h-11 items-center underline-offset-4 hover:underline"
          >
            {t.exchangeRate.reading.title}
          </a>
          .
        </p>
      )}
    </div>
  );
}
