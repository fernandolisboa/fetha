import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { Badge } from "@/components/ui/badge";
import { requirePageUser } from "@/modules/auth";
import {
  ForexIdeaRecord,
  ForexStrategyEvidence,
  ForexStrategySummaries,
  ForexStrategyView,
  forexCatalogEntry,
  getMyForexRecord,
  getMyForexSettings,
  getMyForexSummaries,
  t,
} from "@/modules/forex";
import { PageHeader } from "@/modules/shell";

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const found = forexCatalogEntry(id);
  return { title: found ? `Fetha · ${found.entry.definition.name}` : "Fetha · Forex" };
}

export default async function ForexStrategyPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser();
  const { id } = await params;
  const found = forexCatalogEntry(id);
  if (!found) {
    notFound();
  }
  const { entry } = found;
  const [record, settings] = await Promise.all([getMyForexRecord(), getMyForexSettings()]);
  const summaries =
    settings.source === null ? [] : await getMyForexSummaries(settings.pairs, [found.id]);

  return (
    <div className="flex min-w-0 flex-col gap-[14px] px-5 py-4">
      <Link href="/forex" className={cn(standaloneLink, "text-muted-foreground w-fit text-[12px]")}>
        {t.strategyPage.back}
      </Link>
      <PageHeader overline={t.strategyPage.overline} headline={entry.definition.name} />
      <ul className="flex flex-wrap gap-2">
        <li>
          <Badge variant="secondary">{t.strategyPage.timeframe[entry.definition.timeframe]}</Badge>
        </li>
        <li>
          <ForexStrategyEvidence evidence={entry.evidence} />
        </li>
      </ul>
      <ForexStrategyView id={found.id} entry={entry} />
      <ForexStrategySummaries entry={entry} summaries={summaries} />
      <ForexIdeaRecord record={record} strategyId={found.id} />
    </div>
  );
}
