import { scaleLinear, scaleTime } from "@visx/scale";
import { describe, expect, it } from "vitest";

import { DATE_TICK_SPACING } from "@/lib/chart-ticks";
import { formatSessionDate } from "@/lib/format/date-time";

import { isDegenerateChartDomain, pnlDateTicks, pnlTickLabels } from "./track-record-panel";

describe("isDegenerateChartDomain", () => {
  it("is degenerate for zero points", () => {
    expect(isDegenerateChartDomain([])).toBe(true);
  });

  it("is degenerate for a single point", () => {
    expect(isDegenerateChartDomain([{ at: new Date("2026-09-08T12:00:00.000Z") }])).toBe(true);
  });

  it("is degenerate when every point shares the same horizon instant", () => {
    const at = new Date("2026-09-08T12:00:00.000Z");
    expect(isDegenerateChartDomain([{ at }, { at }, { at }])).toBe(true);
  });

  it("is not degenerate when at least two points differ", () => {
    expect(
      isDegenerateChartDomain([
        { at: new Date("2026-09-08T12:00:00.000Z") },
        { at: new Date("2026-09-09T12:00:00.000Z") },
      ]),
    ).toBe(false);
  });
});

describe("pnlTickLabels", () => {
  it.each([0.01, 0.012, 0.03, 0.2, 1, 12])("prints distinct labels for a %s range", (maxAbs) => {
    const labels = pnlTickLabels(scaleLinear<number>({ domain: [-maxAbs, maxAbs] }));
    const printed = labels.ticks.map(labels.format);
    expect(printed.length).toBeGreaterThan(2);
    expect(new Set(printed).size).toBe(printed.length);
  });

  it("uses a decimal comma and a true minus", () => {
    const labels = pnlTickLabels(scaleLinear<number>({ domain: [-0.012, 0.012] }));
    expect(labels.ticks.map(labels.format)).toEqual(["−1,0%", "−0,5%", "0,0%", "0,5%", "1,0%"]);
  });
});

describe("pnlDateTicks", () => {
  function positionOf(sessions: string[], width: number): (session: string) => number {
    const at = (session: string) => new Date(`${session}T12:00:00.000Z`);
    const xScale = scaleTime({
      domain: [at(sessions[0] ?? ""), at(sessions.at(-1) ?? "")],
      range: [0, width],
    });
    return (session) => xScale(at(session));
  }

  function ticks(sessions: string[], width: number): string[] {
    return pnlDateTicks(sessions, positionOf(sessions, width));
  }

  it("labels each date once over a range of a few days", () => {
    expect(ticks(["2026-10-15", "2026-10-15", "2026-10-16", "2026-10-17"], 600)).toEqual([
      "2026-10-15",
      "2026-10-16",
      "2026-10-17",
    ]);
  });

  it("keeps the labels apart and always keeps the last one", () => {
    const sessions = ["2025-10-17", "2025-10-20", "2026-06-01", "2026-10-16", "2026-10-17"];
    const kept = ticks(sessions, 400);
    expect(kept).toEqual(["2025-10-20", "2026-06-01", "2026-10-17"]);
    const labels = kept.map(formatSessionDate);
    expect(new Set(labels).size).toBe(labels.length);
    const pixels = kept.map(positionOf(sessions, 400));
    for (const [index, pixel] of pixels.slice(1).entries()) {
      expect(pixel - (pixels[index] ?? 0)).toBeGreaterThanOrEqual(DATE_TICK_SPACING);
    }
  });
});
