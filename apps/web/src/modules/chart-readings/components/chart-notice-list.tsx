import Link from "next/link";
import type { SessionDate } from "@fetha/contracts";

import { cn } from "@/lib/utils";
import { textAction } from "@/components/text-link";
import { standaloneLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { keepCurrencyTogether } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";
import { Panel } from "@/modules/shell/client";

import { ASK_PARAMETER } from "../ask-parameter";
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
          className="border-line-soft flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b py-1 text-[13px]"
        >
          <Link
            href={`/ativos/${row.ticker}`}
            className={cn(standaloneLink, "font-mono uppercase")}
          >
            {row.ticker}
          </Link>
          <span className="min-w-0">{keepCurrencyTogether(row.sentence)}</span>
          {row.isNew && (
            <Badge variant="outline" className="font-mono text-[11px] font-normal">
              {strings.isNew}
            </Badge>
          )}
          <span className="text-muted-foreground text-xs">
            {strings.history[row.verdict ?? "not_calculated"]}
          </span>
          <span className="ml-auto flex gap-x-4 max-md:w-full max-md:justify-end">
            <Link
              href={`/ativos/${row.ticker}?${ASK_PARAMETER}=${row.kind}`}
              className={textAction}
            >
              {strings.ask}
            </Link>
            <Link href={`/ativos/${row.ticker}#leituras`} className={textAction}>
              {strings.see}
            </Link>
          </span>
        </li>
      ))}
    </ul>
  );
}

export function ChartNoticeList({
  session,
  notices,
  unread,
  read,
}: {
  session: SessionDate;
  notices: ChartNotice[];
  unread: number;
  read: number;
}) {
  const rows = notices.flatMap((notice) => {
    const sentence = noticeSentence(notice.kind, notice.reading);
    return sentence ? [{ ...notice, sentence }] : [];
  });
  const rest = rows.slice(SHOWN);
  return (
    <Panel title={strings.title} subtitle={strings.subtitle(formatSessionDate(session))}>
      {rows.length > 0 ? (
        <NoticeRows rows={rows.slice(0, SHOWN)} />
      ) : (
        (unread === 0 || read > 0) && (
          <p className="text-muted-foreground text-[13px]">{strings.nothing}</p>
        )
      )}
      {rest.length > 0 && (
        <Collapsible className="flex flex-col gap-2">
          <CollapsibleTrigger className={`${textAction} group self-start`}>
            <span className="group-data-[panel-open]:hidden">{strings.more(rest.length)}</span>
            <span className="hidden group-data-[panel-open]:inline">{strings.less}</span>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <NoticeRows rows={rest} />
          </CollapsibleContent>
        </Collapsible>
      )}
      {unread > 0 && <p className="text-muted-foreground text-xs">{strings.unread(unread)}</p>}
    </Panel>
  );
}
