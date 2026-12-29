"use client";

import { useState, type KeyboardEvent, type PointerEvent } from "react";
import { AxisBottom, AxisLeft } from "@visx/axis";
import { Group } from "@visx/group";
import { ParentSize } from "@visx/responsive";
import { scaleLinear, scalePoint } from "@visx/scale";
import { Line, LinePath } from "@visx/shape";
import type { Centavos } from "@fetha/contracts";
import type { EquityPoint } from "@fetha/engine";

import { DATE_TICK_SPACING, evenlySpaced, ticksThatFit } from "@/lib/chart-ticks";
import { formatBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";

import { t } from "../strings";

const labels = t.report.curve;

function moneyLabel(value: number): string {
  return formatBRL(Math.round(value) as Centavos);
}

// The right margin holds half a dd/mm/yyyy tick label, centered on the last session.
const MARGIN = { top: 12, right: 40, bottom: 28 };
const HEIGHT = 260;
const Y_TICKS = 4;
// Every theme's mono font advances 0.6em (6.6px at 11px); 7px leaves room for renderers that draw it
// wider, as the CI runner's headless Chromium does. The left margin fits the widest y tick label.
const TICK_CHAR_WIDTH = 7;
const TICK_GAP = 12;
const TICK_LABEL = { fill: "var(--muted)", fontSize: 11, fontFamily: "var(--font-mono)" };
// Centavos: keeps every y tick on a whole centavo and distinct even on a flat curve.
const MIN_PADDING = 200;
const PADDING_SHARE = 0.06;

// Fitted to what is drawn: a curve that moves a few percent would be a flat line against zero.
export function equityDomain(values: readonly number[]): [number, number] {
  const min = Math.min(...values);
  const max = Math.max(...values);
  const padding = Math.max((max - min) * PADDING_SHARE, MIN_PADDING);
  return [min - padding, max + padding];
}

export function nextSessionIndex(
  current: number | null,
  key: string,
  length: number,
): number | null {
  const last = length - 1;
  if (key === "Home") return 0;
  if (key === "End") return last;
  if (key === "ArrowLeft") return Math.max(0, (current ?? length) - 1);
  if (key === "ArrowRight") return Math.min(last, (current ?? -1) + 1);
  return null;
}

function Swatch({ color, dashed = false }: { color: string; dashed?: boolean }) {
  return (
    <span
      aria-hidden
      className={`inline-block w-4 border-t-2 ${dashed ? "border-dashed" : ""}`}
      style={{ borderColor: color }}
    />
  );
}

interface ChartProps {
  points: EquityPoint[];
  initialCapital: Centavos;
  cdi: Centavos[] | null;
}

function Chart({ width, points, initialCapital, cdi }: ChartProps & { width: number }) {
  const [hovered, setHovered] = useState<number | null>(null);
  const innerHeight = HEIGHT - MARGIN.top - MARGIN.bottom;

  const yScale = scaleLinear<number>({
    domain: equityDomain([...points.map((point) => point.equity), ...(cdi ?? []), initialCapital]),
    range: [innerHeight, 0],
  });
  const left =
    Math.ceil(
      Math.max(...yScale.ticks(Y_TICKS).map((tick) => moneyLabel(tick).length)) * TICK_CHAR_WIDTH,
    ) + TICK_GAP;
  const innerWidth = Math.max(0, width - left - MARGIN.right);
  const sessions = points.map((point) => point.session);
  const xScale = scalePoint<string>({ domain: sessions, range: [0, innerWidth] });
  const x = (index: number) => xScale(sessions[index] ?? "") ?? 0;
  const capitalY = yScale(initialCapital);
  const point = hovered === null ? undefined : points[hovered];
  const hoveredX = hovered === null ? null : x(hovered);
  const cdiValue = hovered === null ? undefined : cdi?.[hovered];

  function onPointerMove(event: PointerEvent<SVGRectElement>): void {
    const bounds = event.currentTarget.getBoundingClientRect();
    const step = points.length > 1 ? innerWidth / (points.length - 1) : 0;
    const index = step === 0 ? 0 : Math.round((event.clientX - bounds.left) / step);
    setHovered(Math.min(points.length - 1, Math.max(0, index)));
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>): void {
    const next = nextSessionIndex(hovered, event.key, points.length);
    if (next === null) return;
    event.preventDefault();
    setHovered(next);
  }

  return (
    <div
      className="relative"
      role="group"
      aria-label={labels.keyboard}
      tabIndex={0}
      onKeyDown={onKeyDown}
      onBlur={() => {
        setHovered(null);
      }}
    >
      <svg width={width} height={HEIGHT} role="img" aria-label="Curva de patrimônio">
        <Group left={left} top={MARGIN.top}>
          <Line
            from={{ x: 0, y: capitalY }}
            to={{ x: innerWidth, y: capitalY }}
            stroke="var(--muted)"
            strokeDasharray="3 3"
            strokeWidth={1}
          />
          <text x={4} y={capitalY - 4} {...TICK_LABEL}>
            {labels.initialCapital}
          </text>
          {cdi ? (
            <LinePath
              data={cdi}
              x={(_, index) => x(index)}
              y={(value) => yScale(value)}
              stroke="var(--series-2)"
              strokeWidth={1}
            />
          ) : null}
          <LinePath
            data={points}
            x={(_, index) => x(index)}
            y={(item) => yScale(item.equity)}
            stroke="var(--chart-stroke)"
            strokeWidth={1.5}
          />
          {hoveredX !== null ? (
            <Line
              from={{ x: hoveredX, y: 0 }}
              to={{ x: hoveredX, y: innerHeight }}
              stroke="var(--line)"
              strokeWidth={1}
            />
          ) : null}
          <AxisLeft
            scale={yScale}
            stroke="var(--line-soft)"
            tickStroke="var(--line-soft)"
            tickLabelProps={TICK_LABEL}
            tickFormat={(value) => moneyLabel(Number(value))}
            numTicks={Y_TICKS}
          />
          <AxisBottom
            top={innerHeight}
            scale={xScale}
            stroke="var(--line-soft)"
            tickStroke="var(--line-soft)"
            tickLabelProps={TICK_LABEL}
            tickValues={evenlySpaced(sessions, ticksThatFit(innerWidth, DATE_TICK_SPACING, 6))}
            tickFormat={formatSessionDate}
          />
          <rect
            width={innerWidth}
            height={innerHeight}
            fill="transparent"
            onPointerMove={onPointerMove}
            onPointerLeave={() => {
              setHovered(null);
            }}
          />
        </Group>
      </svg>
      <div aria-live="polite">
        {point && hoveredX !== null ? (
          <div
            className="border-border bg-card pointer-events-none absolute top-2 rounded-[var(--radius)] border px-2 py-1 text-xs"
            style={
              hoveredX + left > width / 2
                ? { right: width - (hoveredX + left) + 8 }
                : { left: hoveredX + left + 8 }
            }
          >
            <p className="text-muted-foreground font-mono tabular-nums">
              {formatSessionDate(point.session)}
            </p>
            <p className="flex justify-between gap-3">
              <span>{labels.equity}</span>
              <span className="font-mono tabular-nums">{formatBRL(point.equity)}</span>
            </p>
            {cdiValue === undefined ? null : (
              <p className="flex justify-between gap-3">
                <span>{labels.cdi}</span>
                <span className="font-mono tabular-nums">{formatBRL(cdiValue)}</span>
              </p>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function EquityCurveChart({ points, initialCapital, cdi }: ChartProps) {
  if (points.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-col gap-2">
      <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
        <li className="flex items-center gap-2">
          <Swatch color="var(--chart-stroke)" />
          {labels.equity}
        </li>
        {cdi ? (
          <li className="flex items-center gap-2">
            <Swatch color="var(--series-2)" />
            {labels.cdi}
          </li>
        ) : null}
        <li className="flex items-center gap-2">
          <Swatch color="var(--muted)" dashed />
          {labels.initialCapital}
        </li>
      </ul>
      <ParentSize style={{ height: HEIGHT }}>
        {({ width }) =>
          width > 0 ? (
            <Chart width={width} points={points} initialCapital={initialCapital} cdi={cdi} />
          ) : null
        }
      </ParentSize>
      {cdi ? null : <p className="text-muted-foreground text-xs">{labels.cdiMissing}</p>}
    </div>
  );
}
