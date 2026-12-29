import type { ReactNode } from "react";
import { Decimal } from "decimal.js";
import type { DecimalString, OptionRight, SessionDate } from "@fetha/contracts";

import { formatPriceBRL, keepCurrencyTogether } from "@/lib/format/brl";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercent } from "@/lib/format/percent";
import { cn } from "@/lib/utils";

import { isMarketIndex } from "../market-index";
import {
  deltaSentence,
  distanceText,
  gammaSentence,
  gapSentence,
  moneynessSentence,
  sessionText,
  signedChange,
  thetaSentence,
  vegaSentence,
  volatilitySentence,
} from "../option-series-sentences";
import type { OptionSeriesSnapshot } from "../option-series-snapshot";
import { t } from "../strings";

const labels = t.optionSeries.summary;

export function OptionSeriesQuote({
  snapshot,
  underlying,
}: {
  snapshot: OptionSeriesSnapshot;
  underlying: string;
}) {
  const { price, change, underlying: underlyingClose } = snapshot;
  return (
    <div className="flex flex-col gap-1" data-testid="option-series-quote">
      {price === null ? (
        <p className="text-muted-foreground text-[15px]">{labels.noPrice}</p>
      ) : (
        <p className="flex flex-wrap items-baseline gap-x-2">
          <span className="md:studio:text-[18px] font-mono text-[22px] font-semibold tabular-nums">
            {formatPriceBRL(price.close)}
          </span>
          {change && (
            <span
              className={cn(
                "text-muted-foreground font-mono text-[13px] tabular-nums",
                new Decimal(change.amount).gt(0) && "text-up",
                new Decimal(change.amount).lt(0) && "text-down",
              )}
            >
              {signedChange(change.amount, formatPriceBRL)} (
              {signedChange(change.fraction, formatPercent)})
            </span>
          )}
          <span className="text-muted-foreground text-xs">
            {change
              ? labels.priceOfSince(sessionText(price.session), sessionText(change.since))
              : labels.priceOf(sessionText(price.session))}
          </span>
        </p>
      )}
      {snapshot.priceBehindUnderlying && price && underlyingClose && (
        <p className="text-xs text-pretty" style={{ color: "var(--warning)" }}>
          {labels.behind(
            sessionText(price.session),
            underlying,
            sessionText(underlyingClose.session),
          )}
        </p>
      )}
    </div>
  );
}

function Tile({
  label,
  value,
  sentence,
  token,
  sub,
  words = false,
  className,
  testId,
}: {
  label: string;
  value: ReactNode;
  sentence: string;
  token?: `--greek-${"delta" | "gamma" | "theta" | "vega"}`;
  sub?: string;
  words?: boolean;
  className?: string;
  testId?: string;
}) {
  return (
    <div
      className={cn("border-line-soft flex flex-col gap-1 border-t pt-3", className)}
      data-testid={testId}
    >
      <p className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">{label}</p>
      <p
        className={cn("text-[18px]", !words && "font-mono tabular-nums")}
        style={token ? { color: `var(${token})` } : undefined}
      >
        {value}
      </p>
      {sub && <p className="text-muted-foreground text-xs">{sub}</p>}
      <p className="max-w-[72ch] text-[13px] text-pretty">{keepCurrencyTogether(sentence)}</p>
    </div>
  );
}

function ValuationTiles({
  snapshot,
  underlying,
  right,
}: {
  snapshot: OptionSeriesSnapshot;
  underlying: string;
  right: OptionRight;
}) {
  const { valuation, priceFactor } = snapshot;
  if (valuation.kind === "unavailable") {
    return (
      <Tile
        label={labels.unavailableLabel}
        value={labels.unavailableValue}
        words
        sentence={gapSentence(valuation.reason, underlying)}
        testId="option-series-gap"
      />
    );
  }
  const scale = { underlying, priceFactor };
  const gammaDecimals = isMarketIndex(underlying) ? 6 : 4;
  return (
    <>
      <Tile
        label={labels.volatility.label}
        value={formatPercent(valuation.impliedVolatility)}
        sentence={volatilitySentence(valuation.impliedVolatility, underlying)}
        testId="option-series-volatility"
      />
      <Tile
        label={labels.delta.label}
        value={formatDecimal(valuation.delta, 4)}
        sentence={deltaSentence(valuation.delta, scale)}
        token="--greek-delta"
        testId="option-series-delta"
      />
      <Tile
        label={labels.gamma.label}
        value={formatDecimal(valuation.gamma, gammaDecimals)}
        sentence={gammaSentence(valuation.gamma, right, scale)}
        token="--greek-gamma"
      />
      <Tile
        label={labels.theta.label}
        value={`${formatPriceBRL(valuation.theta)} ${labels.theta.unit}`}
        sentence={thetaSentence(valuation.theta)}
        token="--greek-theta"
      />
      <Tile
        label={labels.vega.label}
        value={`${formatPriceBRL(valuation.vega)} ${labels.vega.unit}`}
        sentence={vegaSentence(valuation.vega, valuation.impliedVolatility)}
        token="--greek-vega"
      />
    </>
  );
}

export function OptionSeriesSummary({
  snapshot,
  underlying,
  right,
  strike,
  expiry,
}: {
  snapshot: OptionSeriesSnapshot;
  underlying: string;
  right: OptionRight;
  strike: DecimalString;
  expiry: SessionDate;
}) {
  const { moneyness, underlying: close, sessionsToExpiry, valuation } = snapshot;
  return (
    <div className="@container flex flex-col gap-3" data-testid="option-series-summary">
      <div className="grid grid-cols-1 gap-x-6 gap-y-4 @lg:grid-cols-2 @4xl:grid-cols-4">
        {!snapshot.expired && (
          <>
            <Tile
              label={labels.moneyness.label}
              value={moneyness ? labels.moneyness[moneyness.status] : labels.moneyness.unknown}
              words
              sub={moneyness ? distanceText(moneyness.distance) : undefined}
              sentence={
                moneyness && close
                  ? moneynessSentence({
                      ...moneyness,
                      underlying,
                      close: close.close,
                      strike,
                    })
                  : labels.moneyness.unknownSentence(underlying)
              }
              className="@lg:col-span-2"
              testId="option-series-moneyness"
            />
            {sessionsToExpiry !== null && (
              <Tile
                label={labels.sessions.label}
                value={labels.sessions.value(sessionsToExpiry)}
                sentence={labels.sessions.sentence(sessionsToExpiry, sessionText(expiry))}
                testId="option-series-sessions"
              />
            )}
          </>
        )}
        <ValuationTiles snapshot={snapshot} underlying={underlying} right={right} />
      </div>
      {snapshot.expired && (
        <p className="text-[13px]">{labels.sessions.expired(sessionText(expiry))}</p>
      )}
      {valuation.kind === "solved" && valuation.strikeDerived && (
        <p className="text-muted-foreground text-xs">{labels.derivedStrike}</p>
      )}
    </div>
  );
}
