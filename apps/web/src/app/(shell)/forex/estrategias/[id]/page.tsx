import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { Badge } from "@/components/ui/badge";
import { requireUser } from "@/modules/auth";
import {
  ForexIdeaRecord,
  ForexStrategyEvidence,
  ForexStrategyView,
  forexCatalogEntry,
  getMyForexIdeasAndRecord,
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
  await requireUser();
  const { id } = await params;
  const found = forexCatalogEntry(id);
  if (!found) {
    notFound();
  }
  const { entry } = found;
  const { record } = await getMyForexIdeasAndRecord();

  return (
    <div className="flex min-w-0 flex-col gap-[14px] px-5 py-4">
      <Link
        href="/forex"
        className="text-muted-foreground inline-flex min-h-8 w-fit items-center text-[12px] underline-offset-4 hover:underline max-md:min-h-11"
      >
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
      <ForexIdeaRecord record={record} strategyId={found.id} />
    </div>
  );
}
