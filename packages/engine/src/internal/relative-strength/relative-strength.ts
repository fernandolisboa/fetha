import type { SessionDate } from "@fetha/contracts";
import {
  relativeStrengthThresholds,
  type Candle,
  type CorporateActionFactor,
  type RelativeStrength,
  type RelativeStrengthInput,
  type Result,
  type TradingSession,
  type TruncationReport,
} from "../../api";
import { unlistedTickerReports } from "../batch-truncation";
import { positivePriceError } from "../candle-series";
import { buildChartSeries, calendarPositions } from "../chart/chart-series";
import { tradingCalendar } from "../data-window";
import { err, invalidInput } from "../errors";
import { isAtOrBefore } from "../instant";
import { codeUnitCompare } from "../order";
import type { ProvenanceBase } from "../provenance";
import { validateViewIntegrity } from "../validate-view-integrity";
import { rowsWithKey } from "../view-index";
import { momentumAt, rankMomentums, type TickerMomentum } from "./momentum";

const { formationSessions, skippedSessions } = relativeStrengthThresholds;

const tickerOf = (row: Candle | CorporateActionFactor): string => row.ticker;

// ADR-0103: the tickers given, ranked among themselves by momentum at the last closed session.
export function computeRelativeStrength(
  { view, tickers, at }: RelativeStrengthInput,
  provenanceBase: ProvenanceBase,
): Result<RelativeStrength> {
  const integrityError = validateViewIntegrity(view);
  if (integrityError) return err(integrityError);
  const priceError = positivePriceError(view.candles, view.corporateActions);
  if (priceError) return err(invalidInput(priceError.path, priceError.message));
  const repeated = tickers.findIndex((ticker, i) => tickers.indexOf(ticker) !== i);
  if (repeated !== -1)
    return err(invalidInput(`tickers[${String(repeated)}]`, "a ticker must be listed once"));

  const { sessions } = tradingCalendar(view.calendar);
  const positions = calendarPositions(sessions);
  const session = lastClosed(sessions, at);
  const dateAt = (position: number): SessionDate | null => sessions[position]?.date ?? null;
  const long = session >= formationSessions;

  const momentums: TickerMomentum[] = [];
  const excluded: RelativeStrength["excluded"] = [];
  const truncated: TruncationReport[] = [];
  for (const ticker of [...tickers].sort(codeUnitCompare)) {
    const series = buildChartSeries({
      candles: rowsWithKey(view.candles, tickerOf, ticker),
      corporateActions: rowsWithKey(view.corporateActions, tickerOf, ticker),
      positions,
      ticker,
      at,
    });
    if (!series.ok) return series;
    truncated.push(...series.value.truncated);
    const momentum = momentumAt(series.value.segments, session);
    if ("reason" in momentum) excluded.push({ ticker, reason: momentum.reason });
    else momentums.push({ ticker, momentum: momentum.momentum });
  }
  truncated.push(...unlistedTickerReports(view, tickers, at));
  const { ranked, median } = rankMomentums(momentums);

  return {
    ok: true,
    value: {
      session: dateAt(session),
      from: long ? dateAt(session - formationSessions) : null,
      to: long ? dateAt(session - skippedSessions) : null,
      ranked,
      excluded,
      median,
      thresholds: relativeStrengthThresholds,
      notes: [],
      provenance: { ...provenanceBase, truncated },
    },
  };
}

// -1 when no session had closed at `at`.
function lastClosed(sessions: readonly TradingSession[], at: string): number {
  let position = sessions.length - 1;
  while (position >= 0 && !isAtOrBefore(sessions[position]?.close ?? at, at)) position -= 1;
  return position;
}
