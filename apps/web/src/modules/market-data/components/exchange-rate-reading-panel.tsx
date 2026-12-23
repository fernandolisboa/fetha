import { ChevronDown } from "lucide-react";
import type { DecimalString } from "@fetha/contracts";
import type { ExchangeRateLevel, ExchangeRateReading } from "@fetha/engine";

import { buttonVariants } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatExchangeRateBRL, keepCurrencyTogether } from "@/lib/format/brl";

import type { ExchangeRatePair } from "../adapters/bacen-sgs/schema";
import {
  distanceFrom,
  howSentences,
  levelsNearestFirst,
  missingTrendSentence,
  recordSentences,
  trendSentences,
  turnsSentence,
  zonePositionSentence,
  zoneSentence,
} from "../exchange-rate-sentences";
import { t } from "../strings";

const labels = t.exchangeRate.reading;
const roles = t.exchangeRate.chart.role;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-line-soft flex flex-col gap-2 border-t pt-3">
      <h3 className="text-muted-foreground text-xs font-medium">{title}</h3>
      {children}
    </div>
  );
}

function Level({ level, rate }: { level: ExchangeRateLevel; rate: DecimalString }) {
  const position = zonePositionSentence(level, rate);
  return (
    <li className="flex flex-col gap-0.5">
      <p className="flex items-baseline justify-between gap-2">
        <span>{roles[level.role]}</span>
        <span className="font-mono tabular-nums">{formatExchangeRateBRL(level.rate)}</span>
      </p>
      <p className="text-muted-foreground text-xs">
        {keepCurrencyTogether(zoneSentence(level))}. {turnsSentence(level)}
      </p>
      {position && <p className="text-xs">{position}</p>}
    </li>
  );
}

function Levels({ reading, rate }: { reading: ExchangeRateReading; rate: DecimalString }) {
  const { lookback, thresholds } = reading;
  if (lookback === null) {
    return (
      <p className="text-muted-foreground text-xs">
        {labels.levels.missing(thresholds.lookbackRates)}
      </p>
    );
  }
  return (["support", "resistance"] as const).map((role) => {
    const levels = levelsNearestFirst(reading, role);
    return levels.length === 0 ? (
      <p key={role} className="text-muted-foreground text-xs">
        {labels.levels.none[role](lookback.rates)}
      </p>
    ) : (
      <ul key={role} className="flex flex-col gap-2">
        {levels.map((level) => (
          <Level key={level.rate} level={level} rate={rate} />
        ))}
      </ul>
    );
  });
}

export function ExchangeRateReadingPanel({
  reading,
  pair,
}: {
  reading: ExchangeRateReading;
  pair: ExchangeRatePair;
}) {
  const { rate } = reading;
  if (rate === null) return null;
  const trend = trendSentences(reading);

  return (
    <div className="flex flex-col gap-3 text-[13px]">
      <Section title={labels.trend.title}>
        {trend ? (
          <div className="flex flex-col gap-1">
            <p className="font-medium">{trend.label}</p>
            <p className="text-muted-foreground text-xs">{trend.reason}</p>
          </div>
        ) : (
          <p className="text-muted-foreground text-xs">{missingTrendSentence(reading)}</p>
        )}
      </Section>

      <Section title={labels.averages.title}>
        <ul className="flex flex-col gap-2">
          {reading.averages.map(({ length, latest }) => (
            <li key={length} className="flex items-baseline justify-between gap-2">
              <span>{t.exchangeRate.chart.average(length)}</span>
              {latest === null ? (
                <span className="text-muted-foreground text-xs">
                  {labels.averages.missing(length)}
                </span>
              ) : (
                <span className="flex flex-col items-end">
                  <span className="font-mono tabular-nums">{formatExchangeRateBRL(latest)}</span>
                  <span className="text-muted-foreground font-mono text-xs tabular-nums">
                    {labels.averages.against(distanceFrom(latest, rate))}
                  </span>
                </span>
              )}
            </li>
          ))}
        </ul>
      </Section>

      <Section title={labels.levels.title}>
        <Levels reading={reading} rate={rate} />
      </Section>

      <Section title={labels.record.title}>
        <p className="text-xs">{recordSentences(pair).join(" ")}</p>
      </Section>

      <Collapsible className="border-line-soft flex flex-col gap-2 border-t pt-2">
        <CollapsibleTrigger
          className={buttonVariants({
            variant: "ghost",
            size: "sm",
            className: "group/how -ml-2 self-start max-md:min-h-11",
          })}
        >
          {labels.how.title}
          <ChevronDown
            aria-hidden="true"
            className="size-4 transition-transform group-data-[panel-open]/how:rotate-180 motion-reduce:transition-none"
          />
        </CollapsibleTrigger>
        <CollapsibleContent className="text-muted-foreground flex flex-col gap-2 text-xs">
          {howSentences(reading).map((sentence) => (
            <p key={sentence}>{sentence}</p>
          ))}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
