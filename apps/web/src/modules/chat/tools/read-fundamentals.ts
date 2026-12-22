import { z } from "zod";
import { sessionDateSchema, tickerSchema } from "@fetha/contracts";

import { formatSessionDate } from "@/lib/format/date-time";
import {
  amountText,
  loadTickerFundamentals,
  multipleText,
  ratioText,
  statementText,
  t,
} from "@/modules/fundamentals";

import {
  assetCandle,
  clipped,
  defineTool,
  failed,
  marketFacts,
  thirdPartyText,
  UNKNOWN_TICKER,
} from "./shared";

export const readFundamentalsTool = defineTool({
  name: "read_fundamentals",
  description:
    "Fundamentals of one listed company from its latest CVM statement and the closing price of " +
    "a reference date: EBIT/EV, return on capital, EV/EBIT, EBIT, market cap, enterprise value, " +
    "capital employed and average daily traded value, with notes on the figures. Financial " +
    "companies and tickers without a company have none.",
  schema: z.strictObject({ ticker: tickerSchema }),
  async execute({ db }, { ticker }) {
    if (!(await assetCandle(db, ticker))) return failed(UNKNOWN_TICKER);
    const company = await loadTickerFundamentals(db, ticker);
    if (!company) {
      return marketFacts(ticker, [], { ticker, available: "não há dados de fundamentos" });
    }
    const { reading } = company;
    const session = sessionDateSchema.parse(company.session);
    return marketFacts(ticker, [{ ticker, session }], {
      ticker,
      companyName: company.companyName && thirdPartyText(company.companyName),
      referenceDate: formatSessionDate(company.session),
      statement: statementText(reading.statement),
      statusNote: reading.status === "computed" ? null : clipped(t.panel.status[reading.status]),
      earningsYieldEbitOverEv: ratioText(reading.earningsYield),
      returnOnCapital: ratioText(reading.returnOnCapital),
      evToEbit: multipleText(reading.evToEbit),
      ebitTwelveMonths: amountText(reading.ebit),
      ebitWindow: "12 meses",
      marketCap: amountText(reading.marketCap),
      enterpriseValue: amountText(reading.enterpriseValue),
      capitalEmployed: amountText(reading.capitalEmployed),
      averageDailyTradedValue: amountText(reading.averageDailyTradedValue),
      notes: reading.flags.map((flag) => clipped(t.flags[flag])),
    });
  },
});
