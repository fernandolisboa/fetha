"use client";

import { useState, type PointerEvent } from "react";
import { AxisBottom, AxisLeft } from "@visx/axis";
import { Group } from "@visx/group";
import { ParentSize } from "@visx/responsive";
import { scaleLinear, scalePoint } from "@visx/scale";
import { Line, LinePath } from "@visx/shape";
import type { DecimalString } from "@fetha/contracts";
import type { MonthlyValue } from "@fetha/engine";

import { ticksThatFit } from "@/lib/chart-ticks";
import { formatPriceBRL, keepCurrencyTogether } from "@/lib/format/brl";
import { formatMonth } from "@/lib/format/date-time";

import { t } from "../strings";
import { nearestIndex } from "./option-series-history-chart";
import { yearTicks } from "./year-ticks";

const labels = t.exchangeRate.valuation.chart;

const HEIGHT = 240;
const MARGIN = { top: 8, right: 16, bottom: 28 };
const PLOT_HEIGHT = HEIGHT - MARGIN.top - MARGIN.bottom;
const Y_TICKS = 5;
// Every theme's mono font advances 0.6em (6.6px at 11px); 7px leaves room for wider renderers.
const TICK_CHAR_WIDTH = 7;
const TICK_GAP = 12;
const YEAR_TICK_SPACING = 48;
const YEAR_LABEL_ROOM = 4 * TICK_CHAR_WIDTH + 6;
const DOT_RADIUS = 3;
const TICK_LABEL = { fill: "var(--muted)", fontSize: 11, fontFamily: "var(--font-mono)" };

// Numbers here only place marks: every figure shown is formatted from its decimal string.
const priceTick = (value: number): string =>
  keepCurrencyTogether(formatPriceBRL(value.toFixed(2) as DecimalString));

const capitalized = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

interface ChartProps {
  points: MonthlyValue[];
  average: DecimalString;
  today: DecimalString;
  description: string;
}

function Chart({
  width,
  points,
  average,
  today,
  description,
  hovered,
  onHover,
}: ChartProps & {
  width: number;
  hovered: number | null;
  onHover: (index: number | null) => void;
}) {
  const values = [...points.map((point) => Number(point.value)), Number(today)];
  const yScale = scaleLinear<number>({
    domain: [Math.min(...values), Math.max(...values)],
    range: [PLOT_HEIGHT, 0],
    nice: true,
  });
  const left =
    Math.ceil(
      Math.max(...yScale.ticks(Y_TICKS).map((tick) => priceTick(tick).length)) * TICK_CHAR_WIDTH,
    ) + TICK_GAP;
  const innerWidth = Math.max(0, width - left - MARGIN.right);
  const months = points.map((point) => point.month);
  const xScale = scalePoint<string>({ domain: months, range: [0, innerWidth] });
  const x = (point: MonthlyValue) => xScale(point.month) ?? 0;
  const yearWidth = (12 * innerWidth) / Math.max(1, months.length - 1);
  const y = (point: MonthlyValue) => yScale(Number(point.value));
  const marked = hovered === null ? null : (points[hovered] ?? null);
  const level = (value: DecimalString) => ({
    from: { x: 0, y: yScale(Number(value)) },
    to: { x: innerWidth, y: yScale(Number(value)) },
  });

  function onMove(event: PointerEvent<SVGRectElement>): void {
    const bounds = event.currentTarget.getBoundingClientRect();
    onHover(nearestIndex(event.clientX - bounds.left, innerWidth, points.length));
  }

  return (
    <svg width={width} height={HEIGHT} role="img" aria-label={description}>
      <Group left={left} top={MARGIN.top}>
        {yScale.ticks(Y_TICKS).map((tick) => (
          <Line
            key={tick}
            from={{ x: 0, y: yScale(tick) }}
            to={{ x: innerWidth, y: yScale(tick) }}
            stroke="var(--line-soft)"
            strokeWidth={1}
          />
        ))}
        <LinePath data={points} x={x} y={y} stroke="var(--chart-stroke)" strokeWidth={1.5} />
        <Line {...level(average)} stroke="var(--muted)" strokeWidth={1} strokeDasharray="4 4" />
        <Line {...level(today)} stroke="var(--ink)" strokeWidth={1} />
        {marked ? (
          <>
            <Line
              from={{ x: x(marked), y: 0 }}
              to={{ x: x(marked), y: PLOT_HEIGHT }}
              stroke="var(--line)"
              strokeWidth={1}
            />
            <circle cx={x(marked)} cy={y(marked)} r={DOT_RADIUS} fill="var(--chart-stroke)" />
          </>
        ) : null}
        <AxisLeft
          scale={yScale}
          stroke="var(--line-soft)"
          tickStroke="var(--line-soft)"
          tickLabelProps={TICK_LABEL}
          tickFormat={(value) => priceTick(Number(value))}
          numTicks={Y_TICKS}
        />
        <AxisBottom
          top={PLOT_HEIGHT}
          scale={xScale}
          stroke="var(--line-soft)"
          tickStroke="var(--line-soft)"
          tickLabelProps={TICK_LABEL}
          tickValues={yearTicks(
            months,
            ticksThatFit(innerWidth, YEAR_TICK_SPACING, 10),
            Math.ceil(YEAR_LABEL_ROOM / Math.max(1, yearWidth)),
          )}
          tickFormat={(month) => month.slice(0, 4)}
        />
        <rect
          width={innerWidth}
          height={PLOT_HEIGHT}
          fill="transparent"
          style={{ touchAction: "pan-y" }}
          onPointerMove={onMove}
          onPointerDown={onMove}
          // A finger leaves when it lifts, and the month it read has to stay on screen.
          onPointerLeave={(event) => {
            if (event.pointerType === "mouse") onHover(null);
          }}
        />
      </Group>
    </svg>
  );
}

export function DollarValueChart({
  averageLabel,
  todayLabel,
  ...props
}: ChartProps & { averageLabel: string; todayLabel: string }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const shown = props.points[hovered ?? props.points.length - 1];
  const legend = [
    {
      id: "series",
      label: labels.series,
      style: "border-t-2 border-solid border-(--chart-stroke)",
    },
    { id: "average", label: averageLabel, style: "border-t border-dashed border-muted-foreground" },
    { id: "today", label: todayLabel, style: "border-t border-solid border-foreground" },
  ];

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {shown && (
        <p className="text-xs">
          {labels.readout(capitalized(formatMonth(shown.month)))}{" "}
          <span className="font-mono tabular-nums">
            {keepCurrencyTogether(formatPriceBRL(shown.value))}
          </span>
        </p>
      )}
      <ParentSize style={{ height: HEIGHT }}>
        {({ width }) => <Chart {...props} width={width} hovered={hovered} onHover={setHovered} />}
      </ParentSize>
      <ul aria-label={labels.legend} className="flex flex-wrap gap-x-4 gap-y-1">
        {legend.map((item) => (
          <li key={item.id} className="flex items-center gap-2 text-xs">
            <span aria-hidden="true" className={`w-3 ${item.style}`} />
            {keepCurrencyTogether(item.label)}
          </li>
        ))}
      </ul>
    </div>
  );
}
