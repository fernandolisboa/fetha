import { ChevronDown } from "lucide-react";
import type { SessionDate } from "@fetha/contracts";
import type { ExpectedRange, ExpectedRangeBand } from "@fetha/engine";

import { buttonVariants } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { keepCurrencyTogether } from "@/lib/format/brl";

import {
  bandLabel,
  bandText,
  horizonHeading,
  howSentences,
  missingSentence,
  outdatedSentence,
  optionsSentences,
  recordPeriod,
  recordRows,
  untilDate,
  type ExpectedRangeSource,
} from "../expected-range-sentences";
import { t } from "../strings";

const labels = t.expectedRange;

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="border-line-soft flex flex-col gap-2 border-t pt-3">
      <h3 className="text-muted-foreground text-xs font-medium">{title}</h3>
      {children}
    </div>
  );
}

function Bands({ bands, source }: { bands: ExpectedRangeBand[]; source: ExpectedRangeSource }) {
  return (
    <dl className="flex flex-col gap-0.5">
      {bands.map((band) => (
        <div
          key={band.deviations}
          className="flex flex-wrap items-baseline justify-between gap-x-2 @3xl:flex-col"
        >
          <dt className="text-muted-foreground text-xs">{bandLabel(band.deviations)}</dt>
          <dd className="ml-auto text-right font-mono tabular-nums @3xl:ml-0 @3xl:text-left">
            {keepCurrencyTogether(bandText(band, source))}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Options({ range, source }: { range: ExpectedRange; source: ExpectedRangeSource }) {
  const found = optionsSentences(range);
  if (!range.implied || !found) {
    return (
      <p className="border-line-soft text-muted-foreground border-t pt-3 text-xs">
        {labels.options.none}
      </p>
    );
  }
  return (
    <Section title={labels.options.title}>
      <p className="text-xs">{found.sentences.join(" ")}</p>
      <h4 className="text-xs font-medium">{labels.options.range(range.implied.horizon)}</h4>
      <Bands bands={range.implied.bands} source={source} />
      <p className="text-muted-foreground text-xs">
        {[found.session, labels.options.measured, labels.options.notAPrice]
          .filter(Boolean)
          .join(" ")}
      </p>
    </Section>
  );
}

function Record({
  range,
  source,
  name,
}: {
  range: ExpectedRange;
  source: ExpectedRangeSource;
  name: string;
}) {
  const period = recordPeriod(range, name, source);
  return (
    <Section title={labels.record.title}>
      {period ? (
        <Table className="text-xs @3xl:max-w-md">
          <caption className="text-muted-foreground caption-bottom pt-1 text-left text-xs">
            {period}
          </caption>
          <TableHeader>
            <TableRow>
              <TableHead className="h-7 px-0">{labels.record.horizon}</TableHead>
              <TableHead className="h-7 px-1 text-right">{labels.record.narrow}</TableHead>
              <TableHead className="h-7 px-0 text-right">{labels.record.wide}</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {recordRows(range, source).map(({ horizon, shares }) => (
              <TableRow key={horizon}>
                <TableCell className="px-0">{horizon}</TableCell>
                {shares ? (
                  shares.map((share, index) => (
                    <TableCell key={index} className="px-1 text-right font-mono tabular-nums">
                      {share}
                    </TableCell>
                  ))
                ) : (
                  <TableCell
                    colSpan={2}
                    className="text-muted-foreground px-0 text-right whitespace-normal"
                  >
                    — {labels.record.tooFew[source]}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      ) : (
        <p className="text-muted-foreground text-xs">{labels.record.none[source]}</p>
      )}
      {source === "asset" && <p className="text-xs">{labels.record.study.join(" ")}</p>}
    </Section>
  );
}

export function ExpectedRangePanel({
  range,
  source,
  name,
  ahead,
  outdatedFrom = null,
}: {
  range: ExpectedRange | null;
  source: ExpectedRangeSource;
  // The ticker or the pair, as the record's caption names it.
  name: string;
  ahead: readonly SessionDate[];
  outdatedFrom?: SessionDate | null;
}) {
  if (!range) {
    return <p className="text-muted-foreground text-sm">{labels.unavailable}</p>;
  }
  if (range.price === null || range.volatility === null) {
    return <p className="text-muted-foreground text-sm">{missingSentence(range, source)}</p>;
  }
  return (
    <div className="@container flex flex-col gap-3 text-[13px]">
      <p>{labels.lead[source]}</p>
      {outdatedFrom && (
        <p className="text-muted-foreground text-xs">{outdatedSentence(outdatedFrom, source)}</p>
      )}

      <div className="flex flex-col gap-3 @3xl:grid @3xl:grid-cols-3 @3xl:gap-x-6">
        {range.horizons.map(({ horizon, bands }) => {
          const until = untilDate(horizon, ahead, source);
          return (
            <div key={horizon} className="border-line-soft flex flex-col gap-1 border-t pt-3">
              <h3 className="flex flex-wrap items-baseline justify-between gap-x-2">
                <span className="font-medium">{horizonHeading(horizon, source)}</span>
                {until && (
                  <span className="text-muted-foreground text-xs font-normal">{until}</span>
                )}
              </h3>
              <Bands bands={bands} source={source} />
            </div>
          );
        })}
      </div>
      <p className="text-muted-foreground text-xs">{labels.events[source]}</p>

      {source === "asset" && <Options range={range} source={source} />}

      <Record range={range} source={source} name={name} />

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
          {howSentences(range, source).map((sentence) => (
            <p key={sentence}>{sentence}</p>
          ))}
        </CollapsibleContent>
      </Collapsible>
    </div>
  );
}
