import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ClosingChainLadder } from "./closing-chain-ladder";

const quote = (ticker: string, close: string) => ({
  ticker: tickerSchema.parse(ticker),
  close: decimalStringSchema.parse(close),
});

const expiry = sessionDateSchema.parse("2027-02-19");

const html = renderToStaticMarkup(
  createElement(ClosingChainLadder, {
    expiries: [
      {
        expiry,
        sessionsAhead: 37,
        rungs: [
          {
            strike: decimalStringSchema.parse("40.69"),
            call: quote("PETRB447", "2.25"),
            put: quote("PETRN447", "1.57"),
            nearest: true,
          },
          {
            strike: decimalStringSchema.parse("41.69"),
            call: null,
            put: quote("PETRN457", "2.03"),
            nearest: false,
          },
        ],
      },
    ],
    opening: expiry,
    session: sessionDateSchema.parse("2026-12-22"),
    dash: "sem negócio",
  }),
);
const [, nearestRow = "", otherRow = ""] = html.split("</tr>");

describe("ClosingChainLadder", () => {
  it("opens the call's series on the left of the strike and the put's on the right", () => {
    const order = ["/opcoes/PETRB447", "2,25", "40,69", "/opcoes/PETRN447", "1,57"].map((text) =>
      nearestRow.lastIndexOf(text),
    );
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("shows a dash, and no link, on the side without a price", () => {
    expect(otherRow).toContain("sem negócio");
    expect(otherRow.match(/href="[^"]*"/g)).toEqual(['href="/opcoes/PETRN457"']);
  });

  it("names the nearest strike once, in words", () => {
    expect(nearestRow).toContain("mais perto do fechamento");
    expect(otherRow).not.toContain("mais perto do fechamento");
  });

  it("counts the sessions from the close the prices are of", () => {
    expect(html).toContain("Vence em 19/02/2027, 37 pregões depois de 22/12/2026.");
  });
});
