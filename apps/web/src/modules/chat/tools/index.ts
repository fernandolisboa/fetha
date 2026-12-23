import { compareOperationTool } from "./compare-operation";
import { computeIndicatorsTool } from "./compute-indicators";
import { listOptionsTool } from "./list-options";
import { priceStructureTool } from "./price-structure";
import { readAssetTool } from "./read-asset";
import { readChartReadingsTool } from "./read-chart-readings";
import { readExchangeRateTool } from "./read-exchange-rate";
import { readExpectedRangeTool } from "./read-expected-range";
import { readFilingsAndNewsTool } from "./read-filings-and-news";
import { readFundamentalsTool } from "./read-fundamentals";
import { readOperationTool } from "./read-operation";
import { readOptionTool } from "./read-option";
import { readPriceHistoryTool } from "./read-price-history";
import { readRelativeStrengthTool } from "./read-relative-strength";
import type { ChatToolDefinition } from "./tool";

// The order is part of the cached prompt prefix: a change drops the cache of every conversation.
export const chatTools: readonly ChatToolDefinition[] = [
  readAssetTool,
  readPriceHistoryTool,
  computeIndicatorsTool,
  listOptionsTool,
  readOptionTool,
  priceStructureTool,
  readFilingsAndNewsTool,
  readFundamentalsTool,
  readChartReadingsTool,
  readOperationTool,
  compareOperationTool,
  readExchangeRateTool,
  readExpectedRangeTool,
  readRelativeStrengthTool,
];
