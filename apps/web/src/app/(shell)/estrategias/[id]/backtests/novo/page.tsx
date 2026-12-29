import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { textAction } from "@/components/text-link";
import { requirePageUser } from "@/modules/auth";
import { t } from "@/modules/backtests";
import { CreateRunForm } from "@/modules/backtests/client";
import {
  getMyStrategy,
  missingExitWarning,
  StrategyNotFoundError,
  t as strategiesT,
} from "@/modules/strategies";
import { PageHeader, Panel } from "@/modules/shell";
import { getMyWatchlist } from "@/modules/watchlist";

export const metadata: Metadata = { title: `Fetha · ${t.create.title}` };

export default async function NewBacktestRunPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePageUser();
  const { id } = await params;

  const [strategy, watchlist] = await Promise.all([
    getMyStrategy(id).catch((error: unknown) => {
      if (error instanceof StrategyNotFoundError) return null;
      throw error;
    }),
    getMyWatchlist(),
  ]);

  if (!strategy) {
    notFound();
  }
  const latestVersion = strategy.versions[strategy.versions.length - 1];
  if (!latestVersion) {
    notFound();
  }

  const exitWarning = strategy.archivedAt
    ? null
    : missingExitWarning({
        exitRules: latestVersion.definition.exit.length,
        strikes: latestVersion.definition.strikes.length,
        adjustments: latestVersion.definition.adjustments.length,
      });

  return (
    <div className="flex flex-col gap-6 px-5 py-8">
      <PageHeader overline={t.create.overline} headline={strategy.name} />

      {exitWarning ? (
        <div role="status" className="flex flex-col items-start">
          <p className="text-warning text-sm">{exitWarning}</p>
          <Link href={`/estrategias/${strategy.id}`} className={textAction}>
            {strategiesT.editor.openStrategy}
          </Link>
        </div>
      ) : null}

      <Panel>
        {strategy.archivedAt ? (
          <p className="text-muted-foreground text-sm">{t.create.archived}</p>
        ) : watchlist.length === 0 ? (
          <p className="text-muted-foreground text-sm">{t.create.empty}</p>
        ) : (
          <CreateRunForm
            strategyId={strategy.id}
            strategyVersionId={latestVersion.id}
            watchlistTickers={watchlist.map((item) => item.ticker)}
          />
        )}
      </Panel>
    </div>
  );
}
