import type { Metadata } from "next";
import Link from "next/link";

import { standaloneLink } from "@/components/text-link";
import { buttonVariants } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { requirePageUser } from "@/modules/auth";
import { getMyActiveBacktestRuns, t as backtestsStrings } from "@/modules/backtests";
import { DiscardRunButton } from "@/modules/backtests/client";
import { EmptyState, PageHeader, Panel, t as shellStrings } from "@/modules/shell";
import {
  getMyArchivedStrategies,
  getMyStrategies,
  getSharedStrategies,
  t,
} from "@/modules/strategies";
import {
  ArchiveStrategyButton,
  CopyStrategyButton,
  ShareToggleButton,
  UnarchiveStrategyButton,
} from "@/modules/strategies/client";

// Inside a wide enough table every column but the name takes only its content;
// in the stacked phone layout the cells are grid items and keep their own width.
const shrink = "@min-[36rem]/table:w-px";

export const metadata: Metadata = { title: `Fetha · ${shellStrings.destinations.strategies}` };

export default async function StrategiesPage() {
  await requirePageUser();
  const [mine, shared, active, archived] = await Promise.all([
    getMyStrategies(),
    getSharedStrategies(),
    getMyActiveBacktestRuns(),
    getMyArchivedStrategies(),
  ]);

  if (mine.length === 0 && shared.length === 0 && archived.length === 0) {
    const { title, sentence, action } = shellStrings.emptyStates.strategies;
    return (
      <div className="flex flex-col gap-8 px-5 py-8">
        <PageHeader
          overline={t.list.overline}
          headline={t.list.title}
          actions={
            <Link href="/estrategias/nova" className={buttonVariants({ variant: "outline" })}>
              {t.list.newStrategy}
            </Link>
          }
        />
        <EmptyState
          title={title}
          sentence={sentence}
          action={{ label: action, href: "/?aba=radar" }}
        />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-8 px-5 py-8">
      <PageHeader
        overline={t.list.overline}
        headline={t.list.title}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/estrategias/comparar" className={buttonVariants({ variant: "outline" })}>
              {backtestsStrings.compare.link}
            </Link>
            <Link href="/estrategias/nova" className={buttonVariants()}>
              {t.list.newStrategy}
            </Link>
          </div>
        }
      />

      <div className="@container">
        <div className="grid items-start gap-[14px] @min-[80rem]:grid-cols-2">
          <div className="min-w-0">
            <Panel title={t.list.mine.title}>
              {mine.length === 0 ? (
                <p className="text-muted-foreground text-sm">{t.list.mine.empty}</p>
              ) : (
                <Table stacked>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.list.mine.columns.name}</TableHead>
                      <TableHead className={shrink}>{t.list.mine.columns.visibility}</TableHead>
                      <TableHead className={cn(shrink, "text-right")}>
                        {t.list.mine.columns.version}
                      </TableHead>
                      <TableHead className={shrink}>
                        <span className="sr-only">{shellStrings.tableActions}</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {mine.map((strategy) => (
                      <TableRow key={strategy.id}>
                        <TableCell data-stack="title" className="whitespace-normal">
                          <Link href={`/estrategias/${strategy.id}`} className={standaloneLink}>
                            {strategy.name}
                          </Link>
                        </TableCell>
                        <TableCell data-label={t.list.mine.columns.visibility}>
                          {t.list.visibility[strategy.visibility]}
                        </TableCell>
                        <TableCell
                          data-label={t.list.mine.columns.version}
                          className="text-right font-mono tabular-nums"
                        >
                          v{strategy.latestVersionNumber}
                        </TableCell>
                        <TableCell data-stack="full" className="text-right">
                          <div className="flex flex-wrap justify-end gap-2 @min-[36rem]/table:flex-nowrap">
                            <ShareToggleButton
                              strategyId={strategy.id}
                              strategyName={strategy.name}
                              visibility={strategy.visibility}
                            />
                            <ArchiveStrategyButton
                              strategyId={strategy.id}
                              strategyName={strategy.name}
                            />
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Panel>
          </div>
          <div className="flex min-w-0 flex-col gap-[14px]">
            <div id="em-andamento">
              <Panel title={backtestsStrings.inProgress.title}>
                {active.length === 0 ? (
                  <p className="text-muted-foreground text-sm">
                    {backtestsStrings.inProgress.empty}
                  </p>
                ) : (
                  <Table stacked>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{backtestsStrings.inProgress.columns.strategy}</TableHead>
                        <TableHead className={shrink}>
                          {backtestsStrings.inProgress.columns.period}
                        </TableHead>
                        <TableHead className={shrink}>
                          {backtestsStrings.inProgress.columns.status}
                        </TableHead>
                        <TableHead className={shrink}>
                          <span className="sr-only">{shellStrings.tableActions}</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {active.map((run) => (
                        <TableRow key={run.id}>
                          <TableCell data-stack="title" className="whitespace-normal">
                            <Link
                              href={`/estrategias/${run.strategyId}/backtests/${run.id}`}
                              className={standaloneLink}
                            >
                              {run.strategyName}
                            </Link>
                          </TableCell>
                          <TableCell
                            data-label={backtestsStrings.inProgress.columns.period}
                            className="font-mono tabular-nums"
                          >
                            {run.period}
                          </TableCell>
                          <TableCell data-label={backtestsStrings.inProgress.columns.status}>
                            {backtestsStrings.inProgress.statusLabels[run.status]}
                            {run.sessionsDone !== null && run.sessionsTotal !== null ? (
                              <span className="text-muted-foreground block font-mono text-xs tabular-nums">
                                {backtestsStrings.inProgress.sessions(
                                  run.sessionsDone,
                                  run.sessionsTotal,
                                )}
                              </span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-right">
                            <DiscardRunButton
                              runId={run.id}
                              runLabel={
                                run.strategyName
                                  ? `${run.strategyName} (${run.period})`
                                  : run.period
                              }
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Panel>
            </div>

            <Panel title={t.list.archived.title}>
              {archived.length === 0 ? (
                <p className="text-muted-foreground text-sm">{t.list.archived.empty}</p>
              ) : (
                <Table stacked>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.list.mine.columns.name}</TableHead>
                      <TableHead className={cn(shrink, "text-right")}>
                        {t.list.mine.columns.version}
                      </TableHead>
                      <TableHead className={shrink}>
                        <span className="sr-only">{shellStrings.tableActions}</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {archived.map((strategy) => (
                      <TableRow key={strategy.id}>
                        <TableCell data-stack="title" className="whitespace-normal">
                          <Link href={`/estrategias/${strategy.id}`} className={standaloneLink}>
                            {strategy.name}
                          </Link>
                        </TableCell>
                        <TableCell
                          data-label={t.list.mine.columns.version}
                          className="text-right font-mono tabular-nums"
                        >
                          v{strategy.latestVersionNumber}
                        </TableCell>
                        <TableCell className="text-right">
                          <UnarchiveStrategyButton
                            strategyId={strategy.id}
                            strategyName={strategy.name}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Panel>

            <Panel title={t.list.shared.title}>
              {shared.length === 0 ? (
                <p className="text-muted-foreground text-sm">{t.list.shared.empty}</p>
              ) : (
                <Table stacked>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{t.list.mine.columns.name}</TableHead>
                      <TableHead className={cn(shrink, "text-right")}>
                        {t.list.mine.columns.version}
                      </TableHead>
                      <TableHead className={shrink}>
                        <span className="sr-only">{shellStrings.tableActions}</span>
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {shared.map((strategy) => (
                      <TableRow key={strategy.id}>
                        <TableCell data-stack="title" className="whitespace-normal">
                          {strategy.name}
                        </TableCell>
                        <TableCell
                          data-label={t.list.mine.columns.version}
                          className="text-right font-mono tabular-nums"
                        >
                          v{strategy.latestVersionNumber}
                        </TableCell>
                        <TableCell className="text-right">
                          <CopyStrategyButton
                            sourceStrategyId={strategy.id}
                            strategyName={strategy.name}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}
