import Link from "next/link";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { Panel } from "@/modules/shell/client";

import type { KeyStatus } from "../forex-repository";
import type { ForexSource } from "../forex-types";
import { t } from "../strings";

// Always under the header (docs/adr/0090 section 2), the ADR's text as written.
export function ForexRiskNotice() {
  return (
    <aside
      aria-label={t.panel.title}
      className="border-l-warning flex max-w-[96ch] flex-col gap-1 border-l-2 pl-3 text-[12px] text-pretty"
    >
      <p>{t.screen.riskNotice}</p>
      <Link
        href="/aprender/forex-regulation-in-brazil"
        className={cn(standaloneLink, "text-primary w-fit")}
      >
        {t.screen.riskLesson}
      </Link>
    </aside>
  );
}

function statusLine(status: KeyStatus): string {
  if (!status.readable) return t.key.unreadable;
  return status.last4 ? t.key.saved(status.last4) : t.key.none;
}

export function ForexKeyStatusPanel({
  source,
  twelveData,
  oanda,
}: {
  source: ForexSource;
  twelveData: KeyStatus;
  oanda: KeyStatus;
}) {
  const rows = [
    { source: "twelve_data" as const, status: twelveData },
    { source: "oanda" as const, status: oanda },
  ].filter((row) => row.status.configured);
  return (
    <Panel title={t.keyStatus.title}>
      <p className="text-muted-foreground text-xs">{t.data.source[source]}</p>
      <dl className="flex flex-col gap-1 text-[13px]">
        {rows.map((row) => (
          <div key={row.source} className="flex flex-col">
            <dt className="text-muted-foreground text-xs">{t.keyStatus[row.source]}</dt>
            <dd className="font-mono tabular-nums">{statusLine(row.status)}</dd>
          </div>
        ))}
      </dl>
      <Link
        href="/configuracoes/forex"
        className={cn(standaloneLink, "text-primary w-fit text-[13px]")}
      >
        {t.screen.keysLink}
      </Link>
    </Panel>
  );
}
