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
  chartNote,
  dollarRecordSentences,
  followedRows,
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
      <div>
        <p className="text-[15px] font-medium">{verdictSentence(real)}</p>
        <p className="text-muted-foreground text-xs">{labels.notADirection}</p>
      </div>
      <p>{keepCurrencyTogether(sinceStartSentence(real))}</p>
      {recent && <p>{recent}</p>}
    </div>
  );
}

function History({ real, date, rate }: { real: RealReading; date: string; rate: DecimalString }) {
  return (
    <div className="border-line-soft flex flex-col gap-2 border-t pt-3">
      <div>
        <h3 className="text-muted-foreground text-xs font-medium">{labels.chart.title}</h3>
        <p className="text-muted-foreground text-xs">{chartNote(real)}</p>
      </div>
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

function Record() {
  const said = dollarRecordSentences();
  const { lead, rows } = followedRows();
  return (
    <>
      <p className="font-medium">{said.notAboutToFall}</p>
      <p>{lead}</p>
      <dl className="flex max-w-xs flex-col">
        {rows.map((row) => (
          <div
            key={row.label}
            className="border-line-soft flex justify-between gap-4 border-b py-1"
          >
            <dt className="text-muted-foreground">{row.label}</dt>
            <dd className="font-mono tabular-nums">{row.value}</dd>
          </div>
        ))}
      </dl>
      <p>{said.chance}</p>
      <p>{said.lasting}</p>
      <p>{said.againstCdi}</p>
    </>
  );
}

function Notice() {
  const { beforeDomain, domain, url, afterDomain } = newYorkFedNotice;
  return (
    <p className="text-faint max-w-[72ch] text-xs">
      {labels.notice.preface}{" "}
      <span lang="en">
        {beforeDomain}
        <a href={url} target="_blank" rel="noopener noreferrer" className="underline">
          {domain}
        </a>
        {afterDomain}
      </span>
    </p>
  );
}

function How({ valuation }: { valuation: ExchangeRateValuation }) {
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
      </CollapsibleContent>
    </Collapsible>
  );
}

export function DollarValuationPanel({ valuation }: { valuation: ExchangeRateValuation | null }) {
  if (!valuation) {
    return <p className="text-muted-foreground text-sm">{labels.unavailable}</p>;
  }
  const { date, rate, real, missing, interest } = valuation;
  return (
    <div className="@container flex flex-col gap-3 text-[13px]">
      {real && date && rate ? (
        <>
          <Standing real={real} />
          <History real={real} date={date} rate={rate} />
        </>
      ) : (
        <p className="text-muted-foreground">{missingValuationSentence(missing, date)}</p>
      )}
      <div className="grid grid-cols-1 items-start gap-3 @2xl:grid-cols-2 @2xl:gap-x-6">
        {missing !== "rate_too_old" && (
          <Section title={labels.interest.title}>
            <AgainstCdi valuation={valuation} />
          </Section>
        )}
        <Section title={labels.record.title}>
          <Record />
        </Section>
      </div>
      <How valuation={valuation} />
      {interest && <Notice />}
    </div>
  );
}
