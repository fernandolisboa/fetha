import { decimalStringSchema, sessionDateSchema, tickerSchema } from "@fetha/contracts";
import Decimal from "decimal.js";
import { z } from "zod";

import type { Database, Transaction } from "@/db/client";

import { sharesRatioToFactor } from "./corporate-action-factor";
import { recordCorporateActionFactor } from "./record-corporate-action-factor";
import { lockSources } from "./repositories/advisory-lock";
import { sessionOpensByDate } from "./repositories/calendar-repository";
import { dailyPricesAround, type DailyPricesAroundDate } from "./repositories/candle-repository";
import {
  corporateActionsForTickers,
  lockCorporateActionFactors,
} from "./repositories/corporate-action-repository";
import { hasStrikeEpochBefore } from "./repositories/option-repository";

const RATIO_TOLERANCE = 0.15;

const sharesSchema = decimalStringSchema.refine((value) => new Decimal(value).gt(0), {
  error: "shares must be positive",
});

const corporateActionSchema = z
  .object({
    ticker: tickerSchema,
    exDate: sessionDateSchema,
    sharesBefore: sharesSchema,
    sharesAfter: sharesSchema,
    event: z.string().min(1),
    source: z.enum(["b3-listed-companies", "issuer-notice", "inferred-from-cotahist"]),
  })
  .strict()
  .refine(
    ({ sharesBefore, sharesAfter }) => {
      const factor = new Decimal(sharesRatioToFactor(sharesBefore, sharesAfter));
      return factor.gt(0) && !factor.equals(1);
    },
    {
      error: "the factor must be positive and different from 1",
      when: (p) => p.issues.length === 0,
    },
  );

function keyOf({ ticker, exDate }: { ticker: string; exDate: string }): string {
  return `${ticker} ${exDate}`;
}

export const corporateActionHistorySchema = z
  .array(corporateActionSchema)
  .refine((rows) => new Set(rows.map(keyOf)).size === rows.length, {
    error: "two rows for the same ticker and ex-date",
  });

export type CorporateActionHistory = z.output<typeof corporateActionHistorySchema>;

export interface CorporateActionHistorySummary {
  rows: number;
  // In a dry run, the rows a real run would insert and the least tickers it would mark: a moved
  // strike bound can add some.
  inserted: number;
  alreadyStored: number;
  keptDifferent: number;
  ivIndexTickersMarked: number;
}

export interface CorporateActionHistoryOptions {
  dryRun: boolean;
  log?: (line: string) => void;
}

async function compareWithStored(db: Database | Transaction, rows: CorporateActionHistory) {
  const stored = await corporateActionsForTickers(db, [...new Set(rows.map((row) => row.ticker))]);
  const storedFactors = new Map(stored.map((row) => [keyOf(row), row.factor]));

  const missing: CorporateActionHistory = [];
  const different: string[] = [];
  let alreadyStored = 0;
  for (const row of rows) {
    const factor = sharesRatioToFactor(row.sharesBefore, row.sharesAfter);
    const current = storedFactors.get(keyOf(row));
    if (current === undefined) {
      missing.push(row);
    } else if (new Decimal(current).equals(factor)) {
      alreadyStored += 1;
    } else {
      different.push(`${keyOf(row)}: kept the stored factor ${current}, table has ${factor}`);
    }
  }
  return { missing, different, alreadyStored };
}

function newRowLine(
  row: CorporateActionHistory[number],
  prices: DailyPricesAroundDate | undefined,
): string {
  const factor = sharesRatioToFactor(row.sharesBefore, row.sharesAfter);
  const line = `${keyOf(row)} factor ${factor} (${row.event}): `;
  if (!prices?.closeBefore || !prices.openOnOrAfter) {
    return `${line}no candle on one side`;
  }
  const ratio = new Decimal(prices.openOnOrAfter).dividedBy(prices.closeBefore);
  const far = ratio.dividedBy(factor).minus(1).abs().gt(RATIO_TOLERANCE);
  return `${line}price ratio ${ratio.toDecimalPlaces(4).toString()}${far ? ", over 15% from the factor" : ""}`;
}

export async function loadCorporateActionHistory(
  db: Database,
  rows: CorporateActionHistory,
  { dryRun, log = console.log }: CorporateActionHistoryOptions,
): Promise<CorporateActionHistorySummary> {
  const opens = await sessionOpensByDate(db, [...new Set(rows.map((row) => row.exDate))]);
  const prices = new Map(
    (
      await dailyPricesAround(
        db,
        rows.map((row) => ({ ticker: row.ticker, date: row.exDate })),
      )
    ).map((around) => [keyOf({ ticker: around.ticker, exDate: around.date }), around]),
  );

  const problems = rows.flatMap((row) => {
    const around = prices.get(keyOf(row));
    return [
      ...(opens.has(row.exDate) ? [] : [`${keyOf(row)}: not a trading session`]),
      ...(around?.closeBefore || around?.openOnOrAfter
        ? []
        : [`${keyOf(row)}: no stored daily candle`]),
    ];
  });
  if (problems.length > 0) {
    throw new Error(`refusing to load:\n${problems.join("\n")}`);
  }

  const sessionOf = (date: string) => {
    const open = opens.get(date);
    if (!open) {
      throw new Error(`no session opens on ${date}`);
    }
    return { date, open };
  };

  const outcome = dryRun
    ? await (async () => {
        const compared = await compareWithStored(db, rows);
        const marked = new Set<string>();
        for (const row of compared.missing) {
          if (await hasStrikeEpochBefore(db, row.ticker, sessionOf(row.exDate).open)) {
            marked.add(row.ticker);
          }
        }
        return { ...compared, marked };
      })()
    : await db.transaction(async (tx) => {
        // A strike epoch or an IV index point written by the nightly run meanwhile would miss the
        // factor and its stale mark.
        await lockSources(tx, ["instruments", "cotahist", "iv_index"]);
        await lockCorporateActionFactors(tx);
        const compared = await compareWithStored(tx, rows);
        const marked = new Set<string>();
        for (const row of compared.missing) {
          const { ivIndexMarkedStale } = await recordCorporateActionFactor(tx, {
            ticker: row.ticker,
            session: sessionOf(row.exDate),
            factor: sharesRatioToFactor(row.sharesBefore, row.sharesAfter),
          });
          if (ivIndexMarkedStale) {
            marked.add(row.ticker);
          }
        }
        return { ...compared, marked };
      });

  for (const row of outcome.missing) {
    log(newRowLine(row, prices.get(keyOf(row))));
  }
  outcome.different.forEach((line) => {
    log(line);
  });

  return {
    rows: rows.length,
    inserted: outcome.missing.length,
    alreadyStored: outcome.alreadyStored,
    keptDifferent: outcome.different.length,
    ivIndexTickersMarked: outcome.marked.size,
  };
}
