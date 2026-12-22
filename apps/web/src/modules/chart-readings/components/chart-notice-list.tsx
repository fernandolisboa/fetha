import Link from "next/link";
import type { SessionDate } from "@fetha/contracts";

import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { formatSessionDate } from "@/lib/format/date-time";
import { Panel } from "@/modules/shell/client";

import type { ChartNotice } from "../queries";
import { noticeSentence } from "../sentences";
import { t } from "../strings";

const strings = t.notices;
const SHOWN = 6;

type Row = ChartNotice & { sentence: string };

function NoticeRows({ rows }: { rows: Row[] }) {
  return (
    <ul className="flex flex-col">
      {rows.map((row) => (
        <li
          key={`${row.ticker}-${row.kind}`}
          className="border-line-soft flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b py-2 text-[13px]"
        >
          <Link
            href={`/ativos/${row.ticker}`}
            className="font-mono uppercase underline-offset-4 hover:underline"
          >
            {row.ticker}
          </Link>
          <span className="min-w-0">{row.sentence}</span>
          {row.isNew && (
            <Badge variant="outline" className="font-mono text-[11px] font-normal">
              {strings.isNew}
            </Badge>
          )}
          {row.verdict && (
            <span className="text-muted-foreground text-xs">{strings.history[row.verdict]}</span>
          )}
          <Link
            href={`/ativos/${row.ticker}#leituras`}
            className="text-primary ml-auto text-xs underline-offset-4 hover:underline"
          >
            {strings.see}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function ChartNoticeList({
  session,
  notices,
}: {
  session: SessionDate;
  notices: ChartNotice[];
}) {
  const rows = notices.flatMap((notice) => {
    const sentence = noticeSentence(notice.kind, notice.reading);
    return sentence ? [{ ...notice, sentence }] : [];
  });
  const rest = rows.slice(SHOWN);
  return (
    <Panel title={strings.title} subtitle={strings.subtitle(formatSessionDate(session))}>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-[13px]">{strings.nothing}</p>
      ) : (
        <NoticeRows rows={rows.slice(0, SHOWN)} />
      )}
      {rest.length > 0 && (
        <Collapsible className="flex flex-col gap-2">
          <CollapsibleTrigger className="text-primary self-start text-xs underline-offset-4 hover:underline data-[panel-open]:hidden">
            {strings.more(rest.length)}
          </CollapsibleTrigger>
          <CollapsibleContent>
            <NoticeRows rows={rest} />
          </CollapsibleContent>
        </Collapsible>
      )}
    </Panel>
  );
}
