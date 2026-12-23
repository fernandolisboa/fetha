import { Decimal } from "decimal.js";
import { z } from "zod";
import type { DecimalString, SessionDate } from "@fetha/contracts";

import { formatExchangeRateBRL } from "@/lib/format/brl";
import { formatMonth, formatSessionDate } from "@/lib/format/date-time";
import { MINUS_SIGN } from "@/lib/format/minor-units";
import { sampleEvenly } from "@/lib/sample-evenly";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import {
  exchangeRatePairCode,
  exchangeRatePairSchema,
  exchangeRateSeries,
  readDollarValuation,
  readExchangeRates,
} from "@/modules/market-data";

import { exchangeRateReadingFacts } from "./exchange-rate-reading-facts";
import { exchangeRateValuationFacts } from "./exchange-rate-valuation-facts";
import {
  calendarBounds,
  exchangeRatePeriods,
  exchangeRateWindow,
  type DatedRate,
  type ExchangeRatePeriod,
  type ExchangeRateWindow,
} from "./exchange-rate-window";
import { changeText, defineTool, failed, marketFacts } from "./shared";

export const NO_EXCHANGE_RATE = "Fetha holds no PTAX for this currency pair.";
export const NO_RATE_IN_PERIOD =
  "Fetha holds no PTAX in this period yet. Use the previous month or the last rates instead.";

const MAX_POINTS = 40;

// Named by its own month or year, never "this month": facts are replayed to later questions,
// which can come after the month turned with no new PTAX (docs/adr/0099 section 3).
function periodLabel(period: ExchangeRatePeriod, today: SessionDate): string {
  switch (period) {
    case "month_to_date":
    case "previous_month":
      return formatMonth(calendarBounds(period, today)[0]);
    case "year_to_date":
      return `ano de ${today.slice(0, 4)}`;
    case "last_20":
    case "last_60":
    case "last_120":
    case "last_250":
      return `últimas ${period.slice("last_".length)} cotações`;
  }
}

const startingPointLabels: Record<ExchangeRateWindow["startingPointIs"], string> = {
  before_period: "última PTAX antes do período",
  first_of_period: "primeira PTAX do período",
};

const point = ({ date, rate }: DatedRate) => ({
  date: formatSessionDate(date),
  rate: formatExchangeRateBRL(rate),
});

function changeInReais(from: DecimalString, to: DecimalString): string {
  const change = new Decimal(to).minus(from).toDecimalPlaces(4, Decimal.ROUND_HALF_UP);
  const sign = change.isNegative() && !change.isZero() ? MINUS_SIGN : "";
  return `${sign}${formatExchangeRateBRL(change.abs().toFixed(4) as DecimalString)}`;
}

export const readExchangeRateTool = defineTool({
  name: "read_exchange_rate",
  description:
    "The PTAX of the dollar (USDBRL) or of the euro (EURBRL) in reais: the latest rate and, over " +
    "this month, the previous month, this year or the last 20, 60, 120 or 250 rates, the change, " +
    "the highest and lowest daily rate with dates and sampled rates. It also gives, always for " +
    "the latest rate whatever the period, the 20, 50 and 200 rate simple moving averages, the " +
    "trend they show, the supports and resistances of the last 120 rates and how these rules " +
    "fared since 1999. For the dollar it also says whether it is expensive against its real " +
    "exchange rate and what it must do in 12 months to tie with the CDI. It computes no other " +
    "indicator, and how far the rate usually goes ahead is read_expected_range. The PTAX is the Central " +
    "Bank's daily reference rate, not a market close. It holds only these two pairs, with no " +
    "intraday high, low or volume. Available whatever is on the screen.",
  schema: z.strictObject({
    pair: exchangeRatePairSchema,
    period: z.enum(exchangeRatePeriods),
  }),
  async execute({ db, now }, { pair, period }) {
    const series = await exchangeRateSeries(db, pair);
    const latest = series.at(-1);
    if (!latest) return failed(NO_EXCHANGE_RATE);
    const today = todaySaoPauloDate(now);
    const window = exchangeRateWindow(series, period, today);
    if (!window) return failed(NO_RATE_IN_PERIOD);
    const { rates, startingPoint, startingPointIs, last, highest, lowest } = window;
    const previous = series.at(-2);
    const count = rates.length;

    return marketFacts(pair, [{ ticker: pair, session: latest.date }], {
      pair: exchangeRatePairCode(pair),
      rateKind:
        "PTAX de venda, taxa de referência do Banco Central; não é um fechamento de mercado",
      latest: point(latest),
      previous: previous ? point(previous) : null,
      changeFromPrevious: previous ? changeText(previous.rate, latest.rate) : null,
      period: periodLabel(period, today),
      ratesInPeriod: `${String(count)} ${count === 1 ? "cotação" : "cotações"}`,
      startingPoint: point(startingPoint),
      startingPointIs: startingPointLabels[startingPointIs],
      last: point(last),
      change: changeText(startingPoint.rate, last.rate),
      changeInReais: changeInReais(startingPoint.rate, last.rate),
      highest: point(highest),
      lowest: point(lowest),
      sampledRates: sampleEvenly(rates, MAX_POINTS).map(point),
      ...exchangeRateReadingFacts(await readExchangeRates(series, now), pair),
      ...exchangeRateValuationFacts(
        pair === "USDBRL" ? await readDollarValuation(db, series, now) : null,
        pair,
      ),
    });
  },
});
