import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import type { DecimalString } from "@fetha/contracts";
import type { ExchangeRateValuation } from "@fetha/engine";

import { buttonVariants } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatPriceBRL, keepCurrencyTogether } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";

import { newYorkFedNotice } from "../dollar-record";
import {
  chartDescription,
  chartTitle,
  dollarRecordParagraphs,
  highestSentence,
  interestSentences,
  lowestSentence,
  missingValuationSentence,
  recentSentence,
  sinceStartSentence,
  valuationHowSentences,
  verdictSentence,
  type RealReading,
} from "../exchange-rate-valuation-sentences";
import { t } from "../strings";
import { DollarValueChart } from "./dollar-value-chart";

const labels = t.exchangeRate.valuation;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="border-line-soft flex flex-col gap-2 border-t pt-3 [&>p]:max-w-[72ch]">
      <h3 className="text-muted-foreground text-xs font-medium">{title}</h3>
      {children}
    </div>
  );
}

function Standing({ real }: { real: RealReading }) {
  const recent = recentSentence(real, "relative");
  return (
    <div className="flex max-w-[72ch] flex-col gap-1.5 text-pretty">
      <p className="text-[15px] font-medium">{verdictSentence(real)}</p>
      <p>{keepCurrencyTogether(sinceStartSentence(real))}</p>
      {recent && <p>{recent}</p>}
    </div>
  );
}

function History({ real, date, rate }: { real: RealReading; date: string; rate: DecimalString }) {
  return (
    <div className="border-line-soft flex flex-col gap-2 border-t pt-3">
      <h3 className="text-muted-foreground text-xs font-medium">{chartTitle(real)}</h3>
      <DollarValueChart
        points={real.points}
        average={real.all.average}
        today={rate}
        description={chartDescription(real)}
        averageLabel={labels.chart.average(real.all.from.slice(0, 4))}
        todayLabel={labels.chart.today(formatSessionDate(date), formatPriceBRL(rate))}
      />
      <p className="text-muted-foreground text-xs">
        {keepCurrencyTogether(`${highestSentence(real)} ${lowestSentence(real)}`)}
      </p>
    </div>
  );
}

function AgainstCdi({ valuation }: { valuation: ExchangeRateValuation }) {
  const { interest, thresholds } = valuation;
  if (!interest) {
    return <p className="text-muted-foreground text-xs">{labels.interest.missing}</p>;
  }
  const said = interestSentences(interest, thresholds.breakEvenMonths);
  return (
    <>
      <p>{keepCurrencyTogether(`${said.rates} ${said.invested}`)}</p>
      <p>{keepCurrencyTogether(said.idle)}</p>
      <p className="text-muted-foreground text-xs">
        {said.basis} {said.excluded}
      </p>
    </>
  );
}

function How({ valuation }: { valuation: ExchangeRateValuation }) {
  const { beforeDomain, domain, url, afterDomain } = newYorkFedNotice;
  return (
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
      <CollapsibleContent className="text-muted-foreground flex max-w-[72ch] flex-col gap-2 text-xs">
        {valuationHowSentences(valuation).map((sentence) => (
          <p key={sentence}>{sentence}</p>
        ))}
        <p>{labels.notice.preface}</p>
        <p lang="en">
          {beforeDomain}
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline underline-offset-4"
          >
            {domain}
          </a>
          {afterDomain}
        </p>
      </CollapsibleContent>
    </Collapsible>
  );
}

export function DollarValuationPanel({ valuation }: { valuation: ExchangeRateValuation | null }) {
  if (!valuation) {
    return <p className="text-muted-foreground text-sm">{labels.unavailable}</p>;
  }
  const { date, rate, real, missing, thresholds } = valuation;
  return (
    <div className="@container flex flex-col gap-3 text-[13px]">
      {real && date && rate ? (
        <>
          <Standing real={real} />
          <History real={real} date={date} rate={rate} />
        </>
      ) : (
        <p className="text-muted-foreground">{missingValuationSentence(missing)}</p>
      )}
      <div className="grid grid-cols-1 items-start gap-3 @2xl:grid-cols-2 @2xl:gap-x-6">
        <Section title={labels.interest.title}>
          <AgainstCdi valuation={valuation} />
        </Section>
        <Section title={labels.record.title}>
          {dollarRecordParagraphs(thresholds.breakEvenMonths).map((sentences) => (
            <p key={sentences[0]}>{sentences.join(" ")}</p>
          ))}
        </Section>
      </div>
      <How valuation={valuation} />
    </div>
  );
}
