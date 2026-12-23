import Decimal from "decimal.js";

import type { CotahistRow, CotahistStockRow } from "./adapters/cotahist/schema";
import { isMarketIndex } from "./market-index";

// The Small Cap index's exercise rows (ISIN BRSMLLINDM18). Not in `marketIndexes`: that registry
// drives search and the index level.
const INDEX_EXERCISE_TICKERS = new Set(["SMLL11"]);

// A price under half a millionth of a real stores as zero, which would break every return.
function hasZeroPrice(row: CotahistStockRow): boolean {
  return [row.open, row.high, row.low, row.close].some((price) => new Decimal(price).isZero());
}

// COTAHIST lists a market index as a cash-market row too, divided by its FATCOT of 100 and at a
// price that is not the index close: only the `indexes` source writes its level (docs/adr/0062).
export function stockCandleRows(rows: CotahistRow[]): CotahistStockRow[] {
  return rows
    .filter((row) => row.kind === "stock")
    .filter((row) => !isMarketIndex(row.ticker) && !INDEX_EXERCISE_TICKERS.has(row.ticker))
    .filter((row) => !hasZeroPrice(row));
}
