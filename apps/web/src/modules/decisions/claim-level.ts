import type { DecimalString } from "@fetha/contracts";

import { formatPriceBRL } from "@/lib/format/brl";
import { formatDecimal } from "@/lib/format/decimal";
import { isMarketIndex } from "@/modules/market-data/client";

import { t } from "./strings";

export function formatClaimLevel(instrument: string, level: DecimalString): string {
  return isMarketIndex(instrument) ? t.journal.points(formatDecimal(level)) : formatPriceBRL(level);
}
