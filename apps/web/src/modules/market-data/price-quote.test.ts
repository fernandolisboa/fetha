import { decimalStringSchema, sessionDateSchema } from "@fetha/contracts";
import { describe, expect, it } from "vitest";

import { priceQuote } from "./price-quote";

const points = (...prices: string[]) =>
  prices.map((price, index) => ({
    session: sessionDateSchema.parse(`2026-12-${String(20 + index)}`),
    price: decimalStringSchema.parse(price),
  }));

const plain = (text: string | undefined) => text?.replaceAll("\u00a0", " ");

describe("priceQuote", () => {
  it("states the last close and its change against the one before, with an explicit sign", () => {
    const quote = priceQuote(points("40", "41.51", "41.63"), "brl");

    expect(quote?.session).toBe("2026-12-22");
    expect(plain(quote?.price)).toBe("R$ 41,63");
    expect(plain(quote?.change?.text)).toBe("+R$ 0,12 (+0,29%)");
    expect(quote?.change?.direction).toBe("up");
  });

  it("writes a fall with a true minus", () => {
    const quote = priceQuote(points("50", "49"), "brl");

    expect(plain(quote?.change?.text)).toBe("−R$ 1,00 (−2%)");
    expect(quote?.change?.direction).toBe("down");
  });

  it("signs nothing that rounds to zero", () => {
    const quote = priceQuote(points("40", "39.999"), "brl");

    expect(plain(quote?.change?.text)).toBe("R$ 0,00 (0%)");
    expect(quote?.change?.direction).toBe("flat");
  });

  it("writes an index in points and an exchange rate with four decimals", () => {
    const index = priceQuote(points("166000", "166996.88"), "points");
    const rate = priceQuote(points("5.6700", "5.6691"), "rate");

    expect(index?.price).toBe("166.996,88");
    expect(index?.change?.text).toBe("+996,88 (+0,6%)");
    expect(plain(rate?.price)).toBe("R$ 5,6691");
    expect(plain(rate?.change?.text)).toBe("−R$ 0,0009 (−0,02%)");
  });

  it("has no change with a single point and no quote with none", () => {
    expect(priceQuote(points("10"), "brl")?.change).toBeNull();
    expect(priceQuote([], "brl")).toBeNull();
  });
});
