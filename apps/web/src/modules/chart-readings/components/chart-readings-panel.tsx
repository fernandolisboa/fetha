import Link from "next/link";
import type { ReactNode } from "react";
import { chartReadingThresholds, type ChartReadings } from "@fetha/engine";

import { textAction } from "@/components/text-link";
import { ErrorNotice } from "@/components/error-notice";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { keepCurrencyTogether } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { Panel } from "@/modules/shell/client";

import {
  chartReadingItems,
  priceJumpSentence,
  readingQuestion,
  recordFooter,
  type ChartOutcomesRecord,
  type ChartReadingItem,
} from "../sentences";
import { t } from "../strings";
import { TrackRecordGrid, TrackRecordTable, TrackRecordVerdictLine } from "./track-record-table";

const strings = t.panel;

type Ask = (question: string) => ReactNode;

function ItemRecord({ item, outcomes }: { item: ChartReadingItem; outcomes: ChartOutcomesRecord }) {
  const records = item.kinds.map((kind) => ({
    kind,
    outcomes: outcomes.outcomes,
    heading: item.kinds.length > 1,
  }));
  if (item.state !== "drawn") {
    return records.map((record) => <TrackRecordTable key={record.kind} {...record} />);
  }
  return (
    <>
      {records.map((record) => (
        <TrackRecordVerdictLine key={record.kind} {...record} />
      ))}
      <Collapsible className="flex flex-col gap-2">
        <CollapsibleTrigger className={`${textAction} group self-start`}>
          <span className="group-data-[panel-open]:hidden">{strings.history.show}</span>
          <span className="hidden group-data-[panel-open]:inline">{strings.history.hide}</span>
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-2">
          {records.map((record) => (
            <TrackRecordGrid key={record.kind} {...record} />
          ))}
        </CollapsibleContent>
      </Collapsible>
    </>
  );
}

function Row({
  item,
  outcomes,
  question,
  ask,
}: {
  item: ChartReadingItem;
  outcomes: ChartOutcomesRecord | null;
  question: string | null;
  ask: Ask | undefined;
}) {
  return (
    <li className="border-line-soft grid gap-1 border-t py-3 first:border-t-0 first:pt-0 sm:grid-cols-[180px_minmax(0,1fr)] sm:gap-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-muted-foreground text-[11px] font-normal tracking-[0.06em] uppercase">
          {item.name}
        </h3>
        <span className="text-[13px] font-medium">{strings.state[item.state]}</span>
      </div>
      <div className="flex min-w-0 flex-col gap-2 text-[13px]">
        {item.sentences.map((sentence) => (
          <p key={sentence}>{keepCurrencyTogether(sentence)}</p>
        ))}
        {ask && question && <div>{ask(question)}</div>}
        {outcomes && <ItemRecord item={item} outcomes={outcomes} />}
      </div>
    </li>
  );
}

function Body({
  readings,
  outcomes,
  ask,
}: {
  readings: ChartReadings | null;
  outcomes: ChartOutcomesRecord | null;
  ask: Ask | undefined;
}) {
  if (!readings) {
    return (
      <ErrorNotice live={false} className="text-sm">
        {strings.loadError}
      </ErrorNotice>
    );
  }
  const items = chartReadingItems(readings);
  const jumps = readings.priceJumps.filter((jump) => jump.interrupts);
  const footer = items.length > 0 ? recordFooter(outcomes) : null;
  return (
    <>
      {jumps.map((jump) => (
        <p key={jump.session} className="text-warning text-xs text-pretty">
          {priceJumpSentence(jump)}
        </p>
      ))}
      {readings.lookback === null ? (
        <p className="text-muted-foreground text-[13px]">
          {strings.shortHistory(chartReadingThresholds.requiredSessions)}
        </p>
      ) : items.length === 0 ? (
        <p className="text-muted-foreground text-[13px]">{strings.nothing}</p>
      ) : (
        <ul className="flex flex-col">
          {items.map((item) => {
            const [kind] = item.kinds;
            return (
              <Row
                key={item.id}
                item={item}
                outcomes={outcomes}
                question={kind ? readingQuestion(readings.ticker, kind) : null}
                ask={ask}
              />
            );
          })}
        </ul>
      )}
      {footer && <p className="text-muted-foreground text-xs text-pretty">{footer}</p>}
    </>
  );
}

export function ChartReadingsPanel({
  readings,
  outcomes,
  ask,
}: {
  readings: ChartReadings | null;
  outcomes: ChartOutcomesRecord | null;
  ask?: Ask;
}) {
  return (
    <div id="leituras" className="scroll-mt-16">
      <Panel
        title={strings.title}
        subtitle={
          readings?.session ? strings.subtitle(formatSessionDate(readings.session)) : undefined
        }
      >
        <Body readings={readings} outcomes={outcomes} ask={ask} />
        <Link href="/aprender?ver=tecnicas" className={`${textAction} self-start`}>
          {strings.allTechniques}
        </Link>
      </Panel>
    </div>
  );
}
