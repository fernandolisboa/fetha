import { Decimal } from "decimal.js";
import type { DecimalString, SessionDate } from "@fetha/contracts";
import type {
  ExpectedRange,
  ExpectedRangeBand,
  ExpectedRangeDeviations,
  ExpectedRangeHorizon,
  ExpectedRangeRecord,
} from "@fetha/engine";

import { formatExchangeRateBRL, formatPriceBRL } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatPercent } from "@/lib/format/percent";

import { t } from "./strings";

const labels = t.expectedRange;

export type ExpectedRangeSource = "asset" | "exchange_rate";

const onePlace = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
});

export function volatilityText(fraction: DecimalString): string {
  const percent = new Decimal(fraction).times(100).toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
  return `${onePlace.format(percent.toNumber())}%`;
}

function wholePercent(fraction: DecimalString): string {
  const rounded = new Decimal(fraction).toDecimalPlaces(2, Decimal.ROUND_HALF_UP);
  return formatPercent(rounded.toFixed() as DecimalString);
}

export function priceText(price: DecimalString, source: ExpectedRangeSource): string {
  return source === "asset" ? formatPriceBRL(price) : formatExchangeRateBRL(price);
}

export function bandText(band: ExpectedRangeBand, source: ExpectedRangeSource): string {
  return labels.band(priceText(band.low, source), priceText(band.high, source));
}

export function subtitleSentence(session: SessionDate, source: ExpectedRangeSource): string {
  return labels.subtitle[source](formatSessionDate(session));
}

export function horizonHeading(horizon: number, source: ExpectedRangeSource): string {
  return labels.horizon[source](horizon);
}

// Only an asset's horizon has a date: PTAX is published on Bacen's calendar, not on B3's.
export function untilDate(
  horizon: ExpectedRangeHorizon,
  ahead: readonly SessionDate[],
  source: ExpectedRangeSource,
): string | null {
  const session = source === "asset" ? ahead[horizon - 1] : undefined;
  return session ? labels.until(formatSessionDate(session)) : null;
}

export function bandLabel(deviations: ExpectedRangeDeviations): string {
  return deviations === 1 ? labels.narrow : labels.wide;
}

export function missingSentence(
  { thresholds }: Pick<ExpectedRange, "thresholds">,
  source: ExpectedRangeSource,
): string {
  return labels.missing[source](thresholds.minimumReturns, thresholds.lookbackReturns);
}

export function outdatedSentence(session: SessionDate, source: ExpectedRangeSource): string {
  return labels.outdated[source](formatSessionDate(session));
}

export function optionsSentences(
  range: Pick<ExpectedRange, "implied" | "session">,
): { sentences: string[]; session: string | null } | null {
  const { implied } = range;
  if (!implied) return null;
  const { comparison, impliedVolatility, recentVolatility } = implied;
  return {
    sentences: [
      labels.options[comparison].expects(
        volatilityText(impliedVolatility),
        volatilityText(recentVolatility),
      ),
      labels.options[comparison].followed,
    ],
    session:
      implied.session === range.session
        ? null
        : labels.options.session(formatSessionDate(implied.session)),
  };
}

export interface RecordRow {
  horizon: string;
  // Null with too few sessions to measure.
  shares: string[] | null;
}

export function recordRows(
  { horizons }: Pick<ExpectedRange, "horizons">,
  source: ExpectedRangeSource,
): RecordRow[] {
  return horizons.map(({ horizon, record }) => ({
    horizon: labels.sessionsAhead[source](horizon),
    shares: record ? record.inside.map(({ rate }) => wholePercent(rate)) : null,
  }));
}

export function recordPeriod(
  { horizons }: Pick<ExpectedRange, "horizons">,
  name: string,
  source: ExpectedRangeSource,
): string | null {
  const records = horizons
    .map(({ record }) => record)
    .filter((record): record is ExpectedRangeRecord => record !== null);
  const from = records.map((record) => record.from).sort()[0];
  const to = records
    .map((record) => record.to)
    .sort()
    .at(-1);
  return from && to
    ? labels.record.period[source](name, formatSessionDate(from), formatSessionDate(to))
    : null;
}

export function howSentences(
  { thresholds }: Pick<ExpectedRange, "thresholds">,
  source: ExpectedRangeSource,
): string[] {
  const { lookbackReturns, decay, deviations, horizons, minimumWindows } = thresholds;
  const [narrow, wide] = deviations;
  return [
    labels.how.volatility[source](lookbackReturns, decay.replace(".", ",")),
    labels.how.widths[source](narrow, wide),
    ...(source === "asset" ? [labels.how.dividends] : []),
    labels.how.record[source](
      labels.how.listed(horizons.slice(0, -1).join(", "), String(horizons.at(-1))),
      minimumWindows,
    ),
  ];
}
