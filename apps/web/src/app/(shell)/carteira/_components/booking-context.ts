import { getDb } from "@/db/client";
import { todaySaoPauloDate } from "@/lib/today-sao-paulo";
import { sessionBefore, tradingSessionForDate } from "@/modules/market-data";
import {
  paperBookingSession,
  paperEntryWindow,
  resolveRollSessionDefault,
  type PortfolioReadModel,
} from "@/modules/portfolio";

// The sessions the forms that book fills start from, for one portfolio.
export async function bookingContext(model: PortfolioReadModel) {
  const db = getDb();
  const today = todaySaoPauloDate();
  const [entryWindow, todaySession, latestOpenedSession] = await Promise.all([
    paperEntryWindow(db),
    tradingSessionForDate(db, today),
    sessionBefore(db, today),
  ]);
  const paperWindow = model.portfolio.kind === "paper" ? entryWindow : null;
  return {
    today,
    entryWindow,
    paperWindow,
    paperSession: paperWindow ? paperBookingSession(paperWindow) : null,
    rollSessionDefault: resolveRollSessionDefault(
      today,
      todaySession ? { open: new Date(todaySession.open) } : null,
      new Date(),
      latestOpenedSession?.date ?? null,
    ),
  };
}
