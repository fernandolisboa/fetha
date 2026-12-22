import { z } from "zod";
import { tickerSchema, type AnalysisFact, type DecimalString } from "@fetha/contracts";
import { assetReadingThresholds as thresholds, type AssetReading } from "@fetha/engine";

import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercent } from "@/lib/format/percent";
import { readingFacts } from "@/modules/decisions";
import { isMarketIndex, loadAssetReading, loadCandleSeries } from "@/modules/market-data";

import {
  assetCandle,
  changeText,
  CONTRACT_SIZE,
  defineTool,
  failed,
  marketFacts,
  priceText,
  UNKNOWN_TICKER,
} from "./shared";

function share(fraction: DecimalString | null): string | null {
  return fraction === null ? null : formatPercent(fraction);
}

function number(value: DecimalString | null, decimals = 2): string | null {
  return value === null ? null : formatDecimal(value, decimals);
}

function detail(ticker: string, reading: AssetReading): AnalysisFact {
  const price = (value: DecimalString | null) => (value === null ? null : priceText(ticker, value));
  const { latest } = reading.impliedVolatility;
  return {
    labels: readingFacts(reading),
    trend: {
      shortAverageName: `média de ${String(thresholds.smaShortLength)} pregões`,
      shortAverage: price(reading.trend.smaShort),
      longAverageName: `média de ${String(thresholds.smaLongLength)} pregões`,
      longAverage: price(reading.trend.smaLong),
    },
    momentum: {
      rsiName: `IFR (RSI) de ${String(thresholds.rsiLength)} pregões`,
      rsi: number(reading.momentum.rsi),
      oversoldAtOrBelow: formatDecimal(thresholds.rsiOversold as DecimalString, 0),
      overboughtAtOrAbove: formatDecimal(thresholds.rsiOverbought as DecimalString, 0),
    },
    range: {
      atrName: `ATR (amplitude média) de ${String(thresholds.atrLength)} pregões`,
      atr: price(reading.range.atr),
      atrShareOfClose: share(reading.range.atrShare),
      calmAtOrBelow: formatPercent(thresholds.atrShareCalm as DecimalString),
      wideAtOrAbove: formatPercent(thresholds.atrShareWide as DecimalString),
    },
    impliedVolatility: {
      rankName: `IV rank de ${String(thresholds.ivRankLookbackSessions)} pregões`,
      rank: number(reading.impliedVolatility.ivRank),
      lowAtOrBelow: thresholds.ivRankLow,
      highAtOrAbove: thresholds.ivRankHigh,
      latest: latest && {
        session: formatSessionDate(latest.session),
        value: formatPercent(latest.impliedVolatility),
      },
    },
    options: {
      tradedSeries: `${String(reading.options.tradedSeries)} séries negociadas`,
      session: reading.options.session && formatSessionDate(reading.options.session),
      liquidFrom: `${String(thresholds.liquidTradedSeries)} séries negociadas`,
    },
  };
}

export const readAssetTool = defineTool({
  name: "read_asset",
  description:
    "Current reading of one asset or market index (for example PETR4 or IBOV11): last close, " +
    "session, change from the previous close, moving averages, RSI, ATR, implied volatility " +
    "rank and option liquidity, computed by Fetha from daily closes. Not a live quote. Start " +
    "here for any question about an asset. Not for option tickers: use read_option.",
  schema: z.strictObject({ ticker: tickerSchema }),
  async execute({ db, now }, { ticker }) {
    const candle = await assetCandle(db, ticker);
    if (!candle) return failed(UNKNOWN_TICKER);
    const [series, reading] = await Promise.all([
      loadCandleSeries(db, ticker, "adjusted", now),
      loadAssetReading(db, ticker, now),
    ]);
    const [previous, last] = series.ok ? series.value.candles.slice(-2) : [];
    return marketFacts(ticker, [{ ticker, session: candle.session }], {
      ticker,
      kind: isMarketIndex(ticker) ? "índice de mercado" : "ativo",
      session: formatSessionDate(candle.session),
      close: priceText(ticker, candle.close),
      previousSession: previous && last ? formatSessionDate(previous.session) : null,
      change: previous && last ? changeText(previous.close, last.close) : null,
      optionContractSize: String(CONTRACT_SIZE),
      reading: reading ? detail(ticker, reading) : null,
    });
  },
});
