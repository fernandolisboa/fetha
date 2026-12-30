import { ExternalLink } from "lucide-react";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { formatSessionDate } from "@/lib/format/date-time";
import { t as marketDataStrings } from "@/modules/market-data";
import { Panel } from "@/modules/shell";

import { amountText, multipleText, ratioColumnText } from "../display";
import type { SnapshotCompany } from "../ranking-view";
import { rankingHref, defaultRankingSettings } from "../ranking-settings";
import { t } from "../strings";

const figures = t.panel.figures;

function Figure({ name, value, headline }: { name: string; value: string; headline?: boolean }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">{name}</dt>
      <dd className={headline ? "font-mono text-[18px] tabular-nums" : "font-mono tabular-nums"}>
        {value}
      </dd>
    </div>
  );
}

export function CompanyFundamentalsPanel({ fundamentals }: { fundamentals: SnapshotCompany }) {
  const { reading, documentUrl } = fundamentals;
  const statement = reading.statement;
  const form = statement ? t.form[statement.form] : null;
  const periodEnd = statement ? formatSessionDate(statement.periodEnd) : null;

  return (
    <Panel title={t.panel.title} className="@container gap-4">
      <div className="flex flex-col gap-1">
        <p className="text-muted-foreground font-mono text-xs tabular-nums">
          {t.panel.session(formatSessionDate(fundamentals.session))}
        </p>
        {reading.status !== "computed" && (
          <p className="text-[13px]" data-testid="fundamentals-status">
            {t.panel.status[reading.status]}
          </p>
        )}
      </div>
      <dl className="grid grid-cols-3 gap-4" data-testid="fundamentals-headline">
        <Figure
          name={figures.earningsYield}
          value={ratioColumnText(reading.earningsYield)}
          headline
        />
        <Figure
          name={figures.returnOnCapital}
          value={ratioColumnText(reading.returnOnCapital)}
          headline
        />
        <Figure name={figures.evToEbit} value={multipleText(reading.evToEbit)} headline />
      </dl>
      <dl className="border-line-soft grid grid-cols-2 gap-4 border-t pt-3 @md:grid-cols-4">
        <Figure name={figures.ebit} value={amountText(reading.ebit)} />
        <Figure name={figures.marketCap} value={amountText(reading.marketCap)} />
        <Figure name={figures.enterpriseValue} value={amountText(reading.enterpriseValue)} />
        <Figure name={figures.capitalEmployed} value={amountText(reading.capitalEmployed)} />
      </dl>
      {form && periodEnd && (
        <p className="text-[13px]">
          <span className="text-muted-foreground">{t.panel.statementLabel}: </span>
          <span className="font-mono tabular-nums">{t.panel.statement(form, periodEnd)}</span>
          {documentUrl && (
            <>
              {" · "}
              <a
                href={documentUrl}
                target="_blank"
                rel="noopener noreferrer"
                className={cn(standaloneLink, "text-primary")}
                aria-label={t.panel.openDocumentLabel(form, periodEnd)}
              >
                {t.panel.openDocument}
                <ExternalLink aria-hidden className="size-3" />
              </a>
            </>
          )}
        </p>
      )}
      {reading.flags.length > 0 && (
        <ul className="text-warning flex flex-col gap-1 text-xs">
          {reading.flags.map((flag) => (
            <li key={flag}>{t.flags[flag]}</li>
          ))}
        </ul>
      )}
      <div className="border-line-soft flex flex-col gap-2 border-t pt-3 text-xs">
        <Link
          href={rankingHref(defaultRankingSettings)}
          className={cn(standaloneLink, "text-primary self-start")}
        >
          {t.panel.rankingLink}
        </Link>
        <p className="text-muted-foreground">{marketDataStrings.companyStatements.attribution}</p>
      </div>
    </Panel>
  );
}
