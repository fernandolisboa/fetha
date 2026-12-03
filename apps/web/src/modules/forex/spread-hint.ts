import {
  forexAccountCurrencySchema,
  forexUnitsSchema,
  type DecimalString,
  type ForexInstrument,
  type Instant,
} from "@fetha/contracts";
import { engine, forexDefaults } from "@fetha/engine";

import { buildForexView } from "./forex-view";
import type { ForexHourlyBar, ForexPair } from "./forex-types";

const HOUR_MS = 60 * 60 * 1000;

export interface SpreadHint {
  pips: DecimalString;
  asOf: Instant;
}

// docs/adr/0090 section 3: the spread offered for an OANDA user is the engine's reading of the
// newest bar's bid/ask close as a quote. The operation is priced in the pair's own quote
// currency, so no conversion pair is needed and the spread in pips does not depend on it.
export async function oandaSpreadHint(
  pair: ForexPair,
  hourly: readonly ForexHourlyBar[],
  instrument: ForexInstrument,
): Promise<SpreadHint | null> {
  const newest = hourly.at(-1);
  const currency = forexAccountCurrencySchema.safeParse(pair.slice(3));
  if (!newest?.bid || !newest.ask || !currency.success) return null;
  const asOf = new Date(Date.parse(newest.time) + HOUR_MS).toISOString();
  const view = buildForexView({
    pair,
    timeframe: "60m",
    until: new Date(asOf),
    source: "oanda",
    accountCurrency: currency.data,
    hourly: new Map([[pair, [newest]]]),
  });
  const priced = await engine.priceForexOperation({
    view: {
      ...view,
      quotes: [{ ticker: pair, asOf, last: null, bid: newest.bid.close, ask: newest.ask.close }],
    },
    at: asOf,
    account: { currency: currency.data },
    instrument,
    side: "buy",
    size: {
      kind: "units",
      units: forexUnitsSchema.parse(instrument.minimumTradeSize ?? forexDefaults.minimumTradeSize),
    },
  });
  if (!priced.ok || priced.value.spread?.source !== "quote") return null;
  return { pips: priced.value.spread.pips, asOf };
}
