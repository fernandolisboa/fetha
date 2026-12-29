import { notFound } from "next/navigation";
import type { Metadata } from "next";

import { getDb } from "@/db/client";
import { requirePageUser } from "@/modules/auth";
import { deletePaperPortfolioAction } from "@/modules/decisions";
import { formatDateTime } from "@/lib/format/date-time";
import { searchOptionSeriesAction } from "@/modules/market-data";
import {
  backdatedSessionBounds,
  getMyPortfolio,
  getMyPortfolios,
  isEmptyPortfolio,
  portfolioTabOf,
  t,
} from "@/modules/portfolio";
import {
  PaperMarker,
  PortfolioActionsProvider,
  PortfolioHeaderActions,
  PortfolioSwitcher,
  PortfolioTabs,
} from "@/modules/portfolio/client";
import { searchInstrumentsAction } from "@/modules/watchlist";
import { PageHeader, t as shellStrings } from "@/modules/shell";

import { bookingContext } from "./_components/booking-context";
import { PositionsTab } from "./_components/positions-tab";
import { TargetTab } from "./_components/target-tab";

export const metadata: Metadata = { title: `Fetha · ${shellStrings.destinations.portfolio}` };
export const maxDuration = 120;

// `?carteira=<id>` picks one of the user's portfolios (docs/adr/0085 "Carteira UI"); without it,
// the real one. An id the user does not own is a 404, never another user's data.
export default async function PortfolioPage({
  searchParams,
}: {
  searchParams: Promise<{ carteira?: string | string[]; aba?: string | string[] }>;
}) {
  await requirePageUser();
  const { carteira, aba } = await searchParams;
  const tab = portfolioTabOf(aba);
  const [portfolio, portfolios] = await Promise.all([
    getMyPortfolio(typeof carteira === "string" ? carteira : null),
    getMyPortfolios(),
  ]);
  if (!portfolio) notFound();

  const { id, kind, name } = portfolio.portfolio;
  const paper = kind === "paper";
  const archived = portfolio.portfolio.archivedAt !== null;
  const paperPortfolios = portfolios
    .filter((option) => option.kind === "paper" && !option.archivedAt)
    .map((option) => ({ id: option.id, name: option.name }));
  const booking = await bookingContext(portfolio);
  const { today, entryWindow, paperWindow } = booking;
  const bounds = entryWindow ? await backdatedSessionBounds(getDb(), entryWindow) : null;

  return (
    <div className="flex flex-col gap-6 px-5 py-8">
      <PortfolioActionsProvider
        key={id}
        portfolioId={id}
        kind={kind}
        archived={archived}
        tab={tab}
        empty={tab === "positions" && isEmptyPortfolio(portfolio)}
        today={today}
        record={
          !paper || (paperWindow && !archived)
            ? {
                paperSessions: paperWindow
                  ? { latestClosed: paperWindow.latestClosed.date, today: paperWindow.today }
                  : null,
              }
            : null
        }
        backdated={
          bounds && !(paper && archived)
            ? {
                search: {
                  instruments: searchInstrumentsAction,
                  optionSeries: searchOptionSeriesAction,
                },
                bounds,
                paperPortfolios,
                defaultPortfolioId: paper ? id : undefined,
              }
            : null
        }
      >
        <PageHeader
          overline={
            <>
              {shellStrings.destinations.portfolio} · {t.dashboard.markedAt}{" "}
              <span className="font-mono tabular-nums">
                {formatDateTime(new Date(portfolio.at))}
              </span>
            </>
          }
          headline={
            paper ? (
              <span className="inline-flex flex-wrap items-center gap-2">
                {name}
                <PaperMarker />
              </span>
            ) : (
              t.dashboard.title
            )
          }
          actionsWrapperClassName="flex-wrap items-end gap-3"
          actions={<PortfolioHeaderActions />}
        />

        <PortfolioSwitcher
          portfolios={portfolios.map((option) => ({
            id: option.id,
            kind: option.kind,
            name: option.name,
            startingCashCentavos: option.startingCashCentavos,
            archived: option.archivedAt !== null,
          }))}
          selectedId={id}
          tab={tab}
          deleteAction={deletePaperPortfolioAction}
        />

        <PortfolioTabs tab={tab} portfolio={{ id, kind }} />

        {tab === "target" ? (
          <TargetTab model={portfolio} />
        ) : (
          <PositionsTab model={portfolio} booking={booking} paperPortfolios={paperPortfolios} />
        )}
      </PortfolioActionsProvider>
    </div>
  );
}
