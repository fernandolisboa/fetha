import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { centavosSchema, decimalStringSchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import { Chart, type PayoffStrikeHandle } from "./payoff-chart";

const point = (underlying: string, pnl: number) => ({
  underlying: decimalStringSchema.parse(underlying),
  pnl: centavosSchema.parse(pnl),
});

const handle: PayoffStrikeHandle = {
  key: "rank-0",
  ariaLabel: "Compra de call, strike",
  valueText: "R$ 35,00",
  value: 35,
  min: 30,
  max: 40,
  ticks: [{ value: 35, traded: true }],
  onPreview: () => undefined,
  onCommit: () => undefined,
  onStep: () => undefined,
};

function render(handles?: PayoffStrikeHandle[]): string {
  return renderToStaticMarkup(
    createElement(Chart, {
      width: 800,
      points: [point("31.2", -100), point("36", 0), point("46.8", 1080)],
      pointsNow: null,
      spot: 39,
      breakEvens: [decimalStringSchema.parse("36")],
      extremes: { maxGain: "unbounded", maxLoss: centavosSchema.parse(100) },
      framed: true,
      ...(handles ? { handles } : {}),
    }),
  );
}

function xLabels(html: string): { x: number; text: string }[] {
  const axis = html.slice(html.indexOf("visx-axis-bottom"), html.indexOf("visx-axis-left"));
  return [...axis.matchAll(/<text\b[^>]*?\sx="([\d.]+)"[^>]*>(?:<tspan[^>]*>)?([^<]+)</g)].map(
    ([, x, text]) => ({ x: Number(x), text: text as string }),
  );
}

describe("Chart", () => {
  it("keeps the sliders outside the image when it has handles", () => {
    const html = render([handle]);

    expect(html).toMatch(/<svg[^>]*role="group"/);
    expect(html).toMatch(/<g[^>]*role="img"/);
    const slider = html.indexOf('role="slider"');
    let depth = 0;
    let insideImage = false;
    for (const tag of html.slice(0, slider).matchAll(/<g\b[^>]*?(\/?)>|<\/g>/g)) {
      if (tag[0] === "</g>") depth -= 1;
      else if (tag[1] !== "/") {
        if (tag[0].includes('role="img"')) insideImage = true;
        if (insideImage) depth += 1;
      }
      if (insideImage && depth === 0) insideImage = false;
    }
    expect(slider).toBeGreaterThan(-1);
    expect(insideImage).toBe(false);
  });

  it("marks a locked handle as disabled and keeps it on the axis", () => {
    const html = render([{ ...handle, disabled: true }]);

    expect(html).toMatch(/role="slider"[^>]*aria-disabled="true"/);
    expect(render([handle])).not.toContain("aria-disabled");
  });

  it("stays a single image without handles", () => {
    const html = render();

    expect(html).toMatch(/<svg[^>]*role="img"/);
    expect(html.match(/role="img"/g)).toHaveLength(1);
  });

  it("draws the losing side of a stock position in profit", () => {
    const html = renderToStaticMarkup(
      createElement(Chart, {
        width: 800,
        points: [point("30.5", 0), point("31.2", 7000), point("39", 85000), point("46.8", 163000)],
        pointsNow: null,
        spot: 39,
        breakEvens: [decimalStringSchema.parse("30.5")],
        extremes: { maxGain: "unbounded", maxLoss: centavosSchema.parse(305000) },
        framed: true,
      }),
    );

    expect(Number(/<circle[^>]*cx="([\d.]+)"/.exec(html)?.[1])).toBeGreaterThan(20);
  });

  it.each([0.9, 14.5, 39, 112])("never lets two x labels touch around a spot of %s", (spot) => {
    const at = (factor: number) => (spot * factor).toFixed(2);
    for (let width = 240; width <= 1200; width += 8) {
      const html = renderToStaticMarkup(
        createElement(Chart, {
          width,
          points: [
            point(at(0.8), -5000),
            point(at(0.98), -5000),
            point(at(1.03), 7000),
            point(at(1.2), 7000),
          ],
          pointsNow: null,
          spot,
          breakEvens: [decimalStringSchema.parse(at(1))],
          extremes: { maxGain: centavosSchema.parse(7000), maxLoss: centavosSchema.parse(5000) },
          framed: true,
        }),
      );
      const labels = xLabels(html);

      expect(labels.length, `at width ${String(width)}`).toBeGreaterThanOrEqual(2);
      labels.slice(1).forEach(({ x, text }, index) => {
        const previous = labels[index] as { x: number; text: string };
        const gap = x - previous.x - ((text.length + previous.text.length) * 7) / 2;
        expect(gap, `${previous.text} ${text} at width ${String(width)}`).toBeGreaterThanOrEqual(
          12,
        );
      });
    }
  });
});
