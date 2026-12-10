"use client";

import { AxisBottom, AxisLeft } from "@visx/axis";
import { Group } from "@visx/group";
import { ParentSize } from "@visx/responsive";
import { scaleLinear, scalePoint } from "@visx/scale";
import { AreaClosed, LinePath } from "@visx/shape";
import { Decimal } from "decimal.js";
import { decimalStringSchema, type Centavos } from "@fetha/contracts";

import { DATE_TICK_SPACING, evenlySpaced, ticksThatFit } from "@/lib/chart-ticks";
import { formatBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatPercent } from "@/lib/format/percent";

import { t } from "../strings";

import type { CurveRow } from "./equity-curve-view";

const labels = t.equityCurve;

const EQUITY_HEIGHT = 220;
const DRAWDOWN_HEIGHT = 110;
const GAP = 16;
// The right margin holds half a dd/mm/yyyy tick label, centered on the last session.
const MARGIN = { top: 12, right: 40, bottom: 28 };
const EQUITY_TICKS = 4;
const DRAWDOWN_TICKS = 3;
// Every theme's mono font advances 0.6em (6.6px at 11px); 7px leaves room for wider renderers.
const TICK_CHAR_WIDTH = 7;
const TICK_GAP = 12;
const TICK_LABEL = { fill: "var(--muted)", fontSize: 11, fontFamily: "var(--font-mono)" };

export const CURVE_LINES = [
  { key: "equity", label: labels.equity, color: "var(--chart-stroke)", width: 1.5 },
  { key: "cdi", label: labels.cdi, color: "var(--series-2)", width: 1 },
  { key: "ibov", label: labels.ibov, color: "var(--series-3)", width: 1 },
] as const;

function moneyTick(value: number): string {
  return formatBRL(Math.round(value) as Centavos);
}

function drawdownTick(value: number): string {
  return formatPercent(decimalStringSchema.parse(new Decimal(value).neg().toFixed(4)));
}

function Charts({ width, rows }: { width: number; rows: CurveRow[] }) {
  const equityInner = EQUITY_HEIGHT - MARGIN.top - MARGIN.bottom;
  const drawdownInner = DRAWDOWN_HEIGHT - MARGIN.top - MARGIN.bottom;
  const values = rows.flatMap((row) =>
    [row.equity, row.cdi, row.ibov].filter((value) => value !== null),
  );
  const yScale = scaleLinear<number>({
    domain: [Math.min(...values), Math.max(...values)],
    range: [equityInner, 0],
    nice: true,
  });
  const drawdowns = rows.map((row) => new Decimal(row.drawdown).toNumber());
  const drawdownScale = scaleLinear<number>({
    domain: [0, Math.max(...drawdowns, 0.01)],
    range: [0, drawdownInner],
    nice: true,
  });
  const left =
    Math.ceil(
      Math.max(...yScale.ticks(EQUITY_TICKS).map((tick) => moneyTick(tick).length)) *
        TICK_CHAR_WIDTH,
    ) + TICK_GAP;
  const innerWidth = Math.max(0, width - left - MARGIN.right);
  const sessions = rows.map((row) => row.session);
  const xScale = scalePoint<string>({ domain: sessions, range: [0, innerWidth] });
  const x = (row: CurveRow) => xScale(row.session) ?? 0;
  const dateTicks = evenlySpaced(sessions, ticksThatFit(innerWidth, DATE_TICK_SPACING, 6));

  return (
    <div className="flex flex-col" style={{ gap: GAP }}>
      <svg width={width} height={EQUITY_HEIGHT} role="img" aria-label={labels.chartLabel}>
        <Group left={left} top={MARGIN.top}>
          {CURVE_LINES.map((line) => {
            const points = rows.filter((row) => row[line.key] !== null);
            if (points.length === 0) return null;
            return (
              <LinePath
                key={line.key}
                data={points}
                x={x}
                y={(row) => yScale(row[line.key] ?? 0)}
                stroke={line.color}
                strokeWidth={line.width}
              />
            );
          })}
          <AxisLeft
            scale={yScale}
            stroke="var(--line-soft)"
            tickStroke="var(--line-soft)"
            tickLabelProps={TICK_LABEL}
            tickFormat={(value) => moneyTick(Number(value))}
            numTicks={EQUITY_TICKS}
          />
          <AxisBottom
            top={equityInner}
            scale={xScale}
            stroke="var(--line-soft)"
            tickStroke="var(--line-soft)"
            tickLabelProps={TICK_LABEL}
            tickValues={dateTicks}
            tickFormat={formatSessionDate}
          />
        </Group>
      </svg>
      <svg width={width} height={DRAWDOWN_HEIGHT} role="img" aria-label={labels.drawdownLabel}>
        <Group left={left} top={MARGIN.top}>
          <AreaClosed
            data={rows}
            x={x}
            y={(row) => drawdownScale(new Decimal(row.drawdown).toNumber())}
            yScale={drawdownScale}
            fill="var(--down)"
            fillOpacity={0.35}
          />
          <AxisLeft
            scale={drawdownScale}
            stroke="var(--line-soft)"
            tickStroke="var(--line-soft)"
            tickLabelProps={TICK_LABEL}
            tickFormat={(value) => drawdownTick(Number(value))}
            numTicks={DRAWDOWN_TICKS}
          />
          <AxisBottom
            top={drawdownInner}
            scale={xScale}
            stroke="var(--line-soft)"
            tickStroke="var(--line-soft)"
            tickLabelProps={TICK_LABEL}
            tickValues={dateTicks}
            tickFormat={formatSessionDate}
          />
        </Group>
      </svg>
    </div>
  );
}

export function PaperEquityCharts({ rows }: { rows: CurveRow[] }) {
  if (rows.length === 0) return null;
  return (
    <ParentSize style={{ height: EQUITY_HEIGHT + GAP + DRAWDOWN_HEIGHT }}>
      {({ width }) => <Charts width={width} rows={rows} />}
    </ParentSize>
  );
}
