import { Decimal } from "decimal.js";
import {
  indicatorSpecKey,
  type DecimalString,
  type IndicatorSpec,
  type Operand,
} from "@fetha/contracts";

import { formatPriceBRL } from "@/lib/format/brl";
import { formatDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { sessionDateToDisplayDate } from "@/modules/market-data/client";

import { type RadarFacts, type RadarLeg } from "../match";
import { t } from "../strings";

export function displayDate(session: string): string {
  return formatDate(sessionDateToDisplayDate(session));
}

export function indicatorName(spec: IndicatorSpec): string {
  switch (spec.kind) {
    case "iv_rank":
      return t.facts.iv_rank(spec.lookbackSessions);
    case "bollinger_upper":
    case "bollinger_lower":
      return t.facts[spec.kind](
        spec.length,
        formatDecimal(spec.deviations, Math.min(new Decimal(spec.deviations).decimalPlaces(), 4)),
      );
    case "sma":
    case "ema":
    case "rsi":
    case "atr":
    case "donchian_high":
    case "donchian_low":
    case "adx":
      return t.facts[spec.kind](spec.length);
  }
}

function indicatorValue(spec: IndicatorSpec, value: DecimalString | null): string {
  if (value === null) return t.facts.missing;
  switch (spec.kind) {
    case "sma":
    case "ema":
    case "atr":
    case "donchian_high":
    case "donchian_low":
    case "bollinger_upper":
    case "bollinger_lower":
      return formatPriceBRL(value);
    case "rsi":
    case "adx":
      return formatDecimal(value, 1);
    case "iv_rank":
      return formatDecimal(value, 0);
  }
}

// What a condition operand actually read today, so "Por que agora" can show each side of a
// comparison next to the figure that made it true instead of a full facts list beside it.
export function observeOperand(operand: Operand, facts: RadarFacts): string | null {
  if (operand.kind === "price" && operand.field === "close") {
    return formatPriceBRL(facts.close);
  }
  if (operand.kind === "indicator") {
    const match = facts.indicators.find(
      (entry) => indicatorSpecKey(entry.indicator) === indicatorSpecKey(operand.indicator),
    );
    return match ? indicatorValue(match.indicator, match.value) : null;
  }
  return null;
}

export function Facts({ facts }: { facts: RadarFacts }) {
  const entries = [
    { name: t.facts.close, value: formatPriceBRL(facts.close) },
    ...facts.indicators.map(({ indicator, value }) => ({
      name: indicatorName(indicator),
      value: indicatorValue(indicator, value),
    })),
  ];
  return (
    <dl aria-label={t.table.factsLabel} className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
      {entries.map((entry) => (
        <div key={entry.name} className="flex gap-1.5">
          <dt className="text-muted-foreground">{entry.name}</dt>
          <dd className="font-mono tabular-nums">{entry.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function legText(leg: RadarLeg): string {
  const parts = [`${t.legs.side[leg.side]} ${t.legs.role[leg.role]} ${leg.ticker}`];
  if (leg.strike) parts.push(t.legs.strike(formatDecimal(leg.strike)));
  if (leg.expiry) parts.push(t.legs.expiry(displayDate(leg.expiry)));
  return parts.join(" · ");
}
