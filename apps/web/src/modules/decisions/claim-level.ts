import { Decimal } from "decimal.js";
import type { DecimalString } from "@fetha/contracts";

import { formatDecimal } from "@/lib/format/decimal";
import { isMarketIndex } from "@/modules/market-data/client";

import { t } from "./strings";

export function formatClaimLevel(instrument: string, level: DecimalString): string {
  const places = new Decimal(level).toDecimalPlaces(4).decimalPlaces();
  const amount = formatDecimal(level, Math.max(2, places));
  return isMarketIndex(instrument) ? t.journal.points(amount) : `R$ ${amount}`;
}
