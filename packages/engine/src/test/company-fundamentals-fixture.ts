import type { Instant, SessionDate, Ticker } from "@fetha/contracts";
import type {
  Candle,
  CompanyFundamentals,
  CompanyListing,
  CompanyStatement,
  CorporateActionFactor,
  ListedShareCount,
  MarketView,
  ShareClass,
  StatementBalance,
  StatementIncome,
  TradingSession,
} from "../api";
import { addDays } from "../internal/calendar-days";
import { centavos, decimalString } from "./support";

export const READING_DAY = "2026-12-02";
export const READING_AT: Instant = "2026-12-02T21:00:00.000Z";

export const closeOf = (date: SessionDate): Instant => `${date}T21:00:00.000Z`;

// The end of a CVM delivery day in Sao Paulo, the instant ADR-0087 makes a statement visible from.
export const deliveredOn = (day: SessionDate): Instant => `${addDays(day, 1)}T03:00:00.000Z`;

export function dailySessions(from: SessionDate, to: SessionDate): TradingSession[] {
  const sessions: TradingSession[] = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    sessions.push({ date, open: `${date}T13:00:00.000Z`, close: closeOf(date) });
  }
  return sessions;
}

export const fundamentalsCalendar = dailySessions("2026-10-19", READING_DAY);

export function candle(
  ticker: Ticker,
  session: SessionDate,
  close: string,
  tradedQuantity: number,
  asOf: Instant = closeOf(session),
): Candle {
  const price = decimalString(close);
  return {
    ticker,
    timeframe: "D1",
    session,
    asOf,
    open: price,
    high: price,
    low: price,
    close: price,
    tradedQuantity,
  };
}

export function corporateAction(
  ticker: Ticker,
  exDate: SessionDate,
  asOf: Instant = closeOf(addDays(exDate, -1)),
): CorporateActionFactor {
  return { ticker, exDate, asOf, factor: decimalString("0.5") };
}

export function marketView(
  candles: Candle[] = [],
  corporateActions: CorporateActionFactor[] = [],
  calendar: TradingSession[] = fundamentalsCalendar,
): MarketView {
  return {
    calendar,
    candles,
    corporateActions,
    optionSeries: [],
    optionPrices: [],
    quotes: [],
    macro: [],
    dividendYields: [],
    impliedVolatilityIndex: [],
  };
}

export function income(
  ebit: string | null,
  equityMethodIncome: string | null = "0",
): StatementIncome {
  return {
    ebit: ebit === null ? null : decimalString(ebit),
    equityMethodIncome: equityMethodIncome === null ? null : decimalString(equityMethodIncome),
  };
}

type BalanceLines = { [K in keyof StatementBalance]?: string | null };

export function balance(lines: BalanceLines = {}): StatementBalance {
  const line = (key: keyof StatementBalance, fallback: string): StatementBalance[typeof key] => {
    const value = key in lines ? lines[key] : fallback;
    return value === null || value === undefined ? null : decimalString(value);
  };
  return {
    totalAssets: line("totalAssets", "1000"),
    currentAssets: line("currentAssets", "0"),
    cash: line("cash", "0"),
    shortTermInvestments: line("shortTermInvestments", "0"),
    longTermReceivables: line("longTermReceivables", "0"),
    longTermInventories: line("longTermInventories", "0"),
    longTermBiologicalAssets: line("longTermBiologicalAssets", "0"),
    investmentProperty: line("investmentProperty", "0"),
    propertyPlantEquipment: line("propertyPlantEquipment", "0"),
    intangibles: line("intangibles", "0"),
    goodwill: line("goodwill", "0"),
    currentLiabilities: line("currentLiabilities", "0"),
    shortTermDebt: line("shortTermDebt", "0"),
    longTermDebt: line("longTermDebt", "0"),
    nonControllingInterest: line("nonControllingInterest", "0"),
  };
}

export function annualStatement(
  company: string,
  overrides: Partial<CompanyStatement> = {},
): CompanyStatement {
  return {
    company,
    form: "annual",
    periodEnd: "2026-06-30",
    version: 1,
    asOf: deliveredOn("2026-09-25"),
    basis: "consolidated",
    chart: "standard",
    fiscalYearStart: "2025-07-01",
    quarterStart: null,
    quarter: null,
    yearToDate: income("100"),
    balance: balance(),
    filedCapital: null,
    ...overrides,
  };
}

export function quarterlyStatement(
  company: string,
  periodEnd: SessionDate,
  quarterStart: SessionDate,
  quarter: StatementIncome,
  yearToDate: StatementIncome,
  overrides: Partial<CompanyStatement> = {},
): CompanyStatement {
  return {
    company,
    form: "quarterly",
    periodEnd,
    version: 1,
    asOf: deliveredOn(addDays(periodEnd, 41)),
    basis: "consolidated",
    chart: "standard",
    fiscalYearStart: `${periodEnd.slice(0, 4)}-01-01`,
    quarterStart,
    quarter,
    yearToDate,
    balance: balance(),
    filedCapital: null,
    ...overrides,
  };
}

export function filed(
  on: [number, number],
  pn: [number, number],
): CompanyStatement["filedCapital"] {
  return {
    on: { capital: on[0], treasury: on[1] },
    pn: { capital: pn[0], treasury: pn[1] },
  };
}

export const COUNT_SESSION = "2026-11-12";

export function shareCount(
  ticker: Ticker,
  shares: number,
  session: SessionDate = COUNT_SESSION,
  asOf: Instant = deliveredOn(session),
): ListedShareCount {
  return { ticker, shares, session, asOf };
}

export function listing(
  company: string,
  tickers: [Ticker, ShareClass][],
  sector: CompanyListing["sector"] = "other",
): CompanyListing {
  return {
    company,
    sector,
    tickers: tickers.map(([ticker, shareClass]) => ({ ticker, shareClass })),
  };
}

export function fundamentals(overrides: Partial<CompanyFundamentals>): CompanyFundamentals {
  return {
    company: "c",
    sector: "other",
    status: "computed",
    ticker: "TICK3",
    statement: null,
    ebit: centavos(100),
    marketCap: centavos(1000),
    enterpriseValue: centavos(1000),
    capitalEmployed: centavos(1000),
    earningsYield: decimalString("0.100000"),
    returnOnCapital: decimalString("0.100000"),
    evToEbit: decimalString("10.000000"),
    averageDailyTradedValue: centavos(0),
    flags: [],
    ...overrides,
  };
}
