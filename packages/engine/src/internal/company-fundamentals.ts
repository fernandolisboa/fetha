import Decimal from "decimal.js";
import type { Centavos, DecimalString, Instant, SessionDate, Ticker } from "@fetha/contracts";
import {
  companyFundamentalsFlags,
  companyFundamentalsThresholds,
  type Candle,
  type CompanyFundamentals,
  type CompanyFundamentalsFlag,
  type CompanyFundamentalsInput,
  type CompanyFundamentalsReading,
  type CompanyFundamentalsStatus,
  type CompanyListing,
  type CompanyStatement,
  type CorporateActionFactor,
  type EngineError,
  type ListedShareCount,
  type Result,
  type ShareClass,
  type StatementBalance,
} from "../api";
import { daysBetween } from "./calendar-days";
import { isPositiveDecimal } from "./candle-series";
import { CENTAVOS_PER_REAL, toDecimalString } from "./decimal";
import { err, invalidInput } from "./errors";
import { isSafeCentavosAmount } from "./fill-pricing";
import { compareInstants, isAtOrBefore } from "./instant";
import { codeUnitCompare, sortUnique } from "./order";
import type { ProvenanceBase } from "./provenance";
import { toCentavos } from "./scalars";
import { groupBy } from "./search";
import { statementsVisibleAt, trailingEbit } from "./trailing-twelve-months";
import { validateViewIntegrity } from "./validate-view-integrity";

const thresholds = companyFundamentalsThresholds;

type PricedClass = "on" | "pn";
const pricedClasses: readonly PricedClass[] = ["on", "pn"];
const otherClass = (shareClass: PricedClass): PricedClass => (shareClass === "on" ? "pn" : "on");

type TickerTrading = { ticker: Ticker; tradedValue: Decimal; lastClose: Decimal | null };

type Context = {
  session: SessionDate;
  windowSessions: number;
  statementsByCompany: Map<string, CompanyStatement[]>;
  trading: Map<Ticker, TickerTrading>;
  counts: Map<Ticker, ListedShareCount>;
  actions: Map<Ticker, CorporateActionFactor[]>;
  at: Instant;
};

const isCount = (value: number): boolean => Number.isSafeInteger(value) && value >= 0;

function validateListings(companies: readonly CompanyListing[]): EngineError | null {
  const ids = new Set<string>();
  const tickers = new Set<Ticker>();
  for (const [index, listing] of companies.entries()) {
    const path = `companies[${String(index)}]`;
    if (ids.has(listing.company)) {
      return invalidInput(`${path}.company`, `duplicate company ${listing.company}`);
    }
    ids.add(listing.company);
    for (const [position, { ticker }] of listing.tickers.entries()) {
      if (tickers.has(ticker)) {
        return invalidInput(
          `${path}.tickers[${String(position)}].ticker`,
          `ticker ${ticker} is listed more than once`,
        );
      }
      tickers.add(ticker);
    }
  }
  return null;
}

function validateStatements(statements: readonly CompanyStatement[]): EngineError | null {
  for (const [index, statement] of statements.entries()) {
    if (statement.filedCapital === null) continue;
    for (const shareClass of pricedClasses) {
      for (const field of ["capital", "treasury"] as const) {
        if (!isCount(statement.filedCapital[shareClass][field])) {
          return invalidInput(
            `statements[${String(index)}].filedCapital.${shareClass}.${field}`,
            "a filed share count must be a non-negative integer",
          );
        }
      }
    }
  }
  const key = (s: CompanyStatement): string =>
    `${s.company}|${s.form}|${s.periodEnd}|${String(s.version)}`;
  const unique = sortUnique(statements, key, (a, b) => codeUnitCompare(key(a), key(b)));
  return unique.ok
    ? null
    : invalidInput("statements", `duplicate statement for ${unique.duplicateKey}`);
}

function validateShareCounts(shareCounts: readonly ListedShareCount[]): EngineError | null {
  for (const [index, count] of shareCounts.entries()) {
    if (!isCount(count.shares)) {
      return invalidInput(
        `shareCounts[${String(index)}].shares`,
        "a registry share count must be a non-negative integer",
      );
    }
  }
  return null;
}

function validateCandles(
  candles: readonly Candle[],
  listed: ReadonlySet<Ticker>,
): EngineError | null {
  for (const [index, c] of candles.entries()) {
    if (c.timeframe !== "D1" || !listed.has(c.ticker)) continue;
    if (!isPositiveDecimal(c.close)) {
      return invalidInput(
        `view.candles[${String(index)}].close`,
        "a close must be strictly positive",
      );
    }
    if (!isCount(c.tradedQuantity)) {
      return invalidInput(
        `view.candles[${String(index)}].tradedQuantity`,
        "a traded quantity must be a non-negative integer",
      );
    }
  }
  return null;
}

function tradingByTicker(
  candles: readonly Candle[],
  listed: ReadonlySet<Ticker>,
  window: ReadonlySet<SessionDate>,
  at: Instant,
): Map<Ticker, TickerTrading> {
  const newest = new Map<string, Candle>();
  for (const c of candles) {
    if (c.timeframe !== "D1" || !listed.has(c.ticker) || !window.has(c.session)) continue;
    if (!isAtOrBefore(c.asOf, at)) continue;
    const key = `${c.ticker}|${c.session}`;
    const existing = newest.get(key);
    if (!existing || compareInstants(c.asOf, existing.asOf) > 0) newest.set(key, c);
  }
  const trading = new Map<Ticker, TickerTrading & { lastSession: SessionDate }>();
  for (const c of newest.values()) {
    const value = new Decimal(c.close).mul(c.tradedQuantity);
    const existing = trading.get(c.ticker);
    if (!existing) {
      trading.set(c.ticker, {
        ticker: c.ticker,
        tradedValue: value,
        lastClose: new Decimal(c.close),
        lastSession: c.session,
      });
      continue;
    }
    existing.tradedValue = existing.tradedValue.plus(value);
    if (c.session > existing.lastSession) {
      existing.lastSession = c.session;
      existing.lastClose = new Decimal(c.close);
    }
  }
  return trading;
}

function newestCountByTicker(
  shareCounts: readonly ListedShareCount[],
  at: Instant,
): Map<Ticker, ListedShareCount> {
  const newest = new Map<Ticker, ListedShareCount>();
  for (const count of shareCounts) {
    if (!isAtOrBefore(count.asOf, at)) continue;
    const existing = newest.get(count.ticker);
    const order = existing
      ? codeUnitCompare(count.session, existing.session) ||
        compareInstants(count.asOf, existing.asOf) ||
        count.shares - existing.shares
      : 1;
    if (order > 0) newest.set(count.ticker, count);
  }
  return newest;
}

function tradingOf(ctx: Context, ticker: Ticker): TickerTrading {
  return ctx.trading.get(ticker) ?? { ticker, tradedValue: new Decimal(0), lastClose: null };
}

const byLiquidity = (a: TickerTrading, b: TickerTrading): number =>
  b.tradedValue.comparedTo(a.tradedValue) || codeUnitCompare(a.ticker, b.ticker);

function tickersOf(listing: CompanyListing, shareClass: ShareClass): Ticker[] {
  return listing.tickers.filter((t) => t.shareClass === shareClass).map((t) => t.ticker);
}

function classPrice(
  listing: CompanyListing,
  shareClass: PricedClass,
  ctx: Context,
): Decimal | null {
  const traded = tickersOf(listing, shareClass)
    .map((ticker) => tradingOf(ctx, ticker))
    .filter((t) => t.lastClose !== null)
    .sort(byLiquidity);
  return traded[0]?.lastClose ?? null;
}

// ADR-0087: a count is on the old scale once any of the company's tickers went ex a corporate
// action after the count's session, so it is unusable until the registry publishes a new one.
function registryIssued(
  listing: CompanyListing,
  shareClass: PricedClass,
  ctx: Context,
): Decimal | null {
  const actions = listing.tickers.flatMap((t) => ctx.actions.get(t.ticker) ?? []);
  let issued: Decimal | null = null;
  for (const ticker of tickersOf(listing, shareClass)) {
    const count = ctx.counts.get(ticker);
    if (!count) continue;
    if (daysBetween(count.session, ctx.session) > thresholds.maxShareCountAgeDays) continue;
    const rescaled = actions.some((a) => a.exDate > count.session && a.exDate <= ctx.session);
    if (rescaled) continue;
    const shares = new Decimal(count.shares);
    if (issued === null || shares.gt(issued)) issued = shares;
  }
  return issued;
}

const agreementLow = new Decimal(thresholds.shareCountAgreementLow);
const agreementHigh = new Decimal(thresholds.shareCountAgreementHigh);
const FILED_IN_THOUSANDS = 1000;

function countConfirmed(issued: Decimal, filedCapital: number): boolean {
  if (filedCapital === 0) return false;
  const ratio = issued.div(filedCapital);
  const within = (scale: number): boolean =>
    ratio.gte(agreementLow.mul(scale)) && ratio.lte(agreementHigh.mul(scale));
  return within(1) || within(FILED_IN_THOUSANDS);
}

type MarketCap =
  | { status: "no_price" | "no_share_count" }
  | { status: null; value: Decimal; flags: CompanyFundamentalsFlag[] };

type ClassReading = {
  shareClass: PricedClass;
  issued: Decimal | null;
  price: Decimal | null;
  flags: CompanyFundamentalsFlag[];
};

function readClasses(
  listing: CompanyListing,
  filedCapital: CompanyStatement["filedCapital"],
  ctx: Context,
): ClassReading[] {
  const ownPrice = {
    on: classPrice(listing, "on", ctx),
    pn: classPrice(listing, "pn", ctx),
  };
  const registry = {
    on: registryIssued(listing, "on", ctx),
    pn: registryIssued(listing, "pn", ctx),
  };
  const filedOf = (shareClass: PricedClass): number => filedCapital?.[shareClass].capital ?? 0;

  const classes: ClassReading[] = [];
  for (const shareClass of pricedClasses) {
    const other = otherClass(shareClass);
    if (tickersOf(listing, shareClass).length > 0) {
      const issued = registry[shareClass];
      const flags: CompanyFundamentalsFlag[] = [];
      if (ownPrice[shareClass] === null && ownPrice[other] !== null) {
        flags.push("priced_at_other_class");
      }
      if (issued !== null && !countConfirmed(issued, filedOf(shareClass))) {
        flags.push("share_count_unconfirmed");
      }
      classes.push({ shareClass, issued, price: ownPrice[shareClass] ?? ownPrice[other], flags });
      continue;
    }
    const otherIssued = registry[other];
    if (otherIssued !== null && filedOf(shareClass) > 0 && filedOf(other) > 0) {
      classes.push({
        shareClass,
        issued: otherIssued.mul(filedOf(shareClass)).div(filedOf(other)),
        price: ownPrice[other],
        flags: ["unlisted_class_estimated"],
      });
    }
  }
  return classes;
}

function outstanding(
  issued: Decimal,
  filedCapital: CompanyStatement["filedCapital"],
  shareClass: PricedClass,
): Decimal {
  const filed = filedCapital?.[shareClass];
  if (!filed || filed.capital === 0 || filed.treasury > filed.capital) return issued;
  return issued.mul(filed.capital - filed.treasury).div(filed.capital);
}

function marketCapOf(
  listing: CompanyListing,
  filedCapital: CompanyStatement["filedCapital"],
  ctx: Context,
): MarketCap {
  const classes = readClasses(listing, filedCapital, ctx);
  if (!classes.some((c) => c.price !== null)) return { status: "no_price" };
  let value = new Decimal(0);
  for (const c of classes) {
    if (c.issued === null || c.price === null) return { status: "no_share_count" };
    value = value.plus(outstanding(c.issued, filedCapital, c.shareClass).mul(c.price));
  }
  const raised = new Set(classes.flatMap((c) => c.flags));
  return { status: null, value, flags: companyFundamentalsFlags.filter((f) => raised.has(f)) };
}

type Lines<K extends keyof StatementBalance> = Record<K, Decimal>;

function linesOf<K extends keyof StatementBalance>(
  balance: StatementBalance,
  keys: readonly K[],
): Lines<K> | null {
  const lines = {} as Lines<K>;
  for (const key of keys) {
    const value = balance[key];
    if (value === null) return null;
    lines[key] = new Decimal(value);
  }
  return lines;
}

const enterpriseValueLines = [
  "shortTermDebt",
  "longTermDebt",
  "cash",
  "shortTermInvestments",
] as const;

const capitalLines = [
  "currentAssets",
  "cash",
  "shortTermInvestments",
  "currentLiabilities",
  "shortTermDebt",
  "longTermReceivables",
  "longTermInventories",
  "longTermBiologicalAssets",
  "investmentProperty",
  "propertyPlantEquipment",
  "intangibles",
] as const;

// ADR-0087: `2.03.09` and `1.02.04.02` exist only on a consolidated statement and count as zero on
// an individual one, whose chart keeps goodwill inside investments.
function consolidatedOnly(
  statement: CompanyStatement,
  key: "nonControllingInterest" | "goodwill",
): Decimal | null {
  if (statement.basis === "individual") return new Decimal(0);
  const value = statement.balance[key];
  return value === null ? null : new Decimal(value);
}

function capitalEmployedOf(statement: CompanyStatement): Decimal | null {
  const l = linesOf(statement.balance, capitalLines);
  const goodwill = consolidatedOnly(statement, "goodwill");
  if (l === null || goodwill === null) return null;
  const workingCapital = l.currentAssets
    .minus(l.cash)
    .minus(l.shortTermInvestments)
    .minus(l.currentLiabilities.minus(l.shortTermDebt));
  return workingCapital
    .plus(l.longTermReceivables)
    .plus(l.longTermInventories)
    .plus(l.longTermBiologicalAssets)
    .plus(l.investmentProperty)
    .plus(l.propertyPlantEquipment)
    .plus(l.intangibles.minus(goodwill));
}

function enterpriseValueOf(marketCap: Decimal | null, statement: CompanyStatement): Decimal | null {
  const l = linesOf(statement.balance, enterpriseValueLines);
  const minority = consolidatedOnly(statement, "nonControllingInterest");
  if (marketCap === null || l === null || minority === null) return null;
  return marketCap
    .plus(l.shortTermDebt)
    .plus(l.longTermDebt)
    .plus(minority)
    .minus(l.cash)
    .minus(l.shortTermInvestments);
}

function isComplete(statement: CompanyStatement, ebit: Decimal | null): boolean {
  const { totalAssets } = statement.balance;
  return (
    ebit !== null &&
    totalAssets !== null &&
    !new Decimal(totalAssets).isZero() &&
    linesOf(statement.balance, enterpriseValueLines) !== null &&
    consolidatedOnly(statement, "nonControllingInterest") !== null &&
    capitalEmployedOf(statement) !== null
  );
}

function ratio(numerator: Decimal, denominator: Decimal): DecimalString {
  const places = thresholds.ratioDecimalPlaces;
  return toDecimalString(
    numerator.div(denominator).toDecimalPlaces(places, Decimal.ROUND_HALF_EVEN),
    places,
  );
}

const positiveOrNull = (value: Decimal | null): Decimal | null =>
  value !== null && value.gt(0) ? value : null;

type Money = {
  ebit: Decimal | null;
  marketCap: Decimal | null;
  enterpriseValue: Decimal | null;
  capitalEmployed: Decimal | null;
  averageDailyTradedValue: Decimal;
};

type Reading = Omit<CompanyFundamentals, keyof Money> & { money: Money };

const toCentavosAmount = (reais: Decimal): Decimal => reais.mul(CENTAVOS_PER_REAL);

const fitsCentavos = (reais: Decimal | null): boolean =>
  reais === null || isSafeCentavosAmount(toCentavosAmount(reais));

// ADR-0013's #344 addendum: an amount past a safe integer of centavos is never thrown out of
// `toCentavos`. Only the traded value can still be out of range here; it comes from the shared
// candles, not from one company's filings, so the caller refuses the whole reading for it.
function inCentavos(reading: Reading): CompanyFundamentals | null {
  const { money, ...rest } = reading;
  const amounts = [
    money.ebit,
    money.marketCap,
    money.enterpriseValue,
    money.capitalEmployed,
    money.averageDailyTradedValue,
  ];
  if (amounts.some((a) => a !== null && !isSafeCentavosAmount(toCentavosAmount(a)))) return null;
  const centavos = (reais: Decimal | null): Centavos | null =>
    reais === null ? null : toCentavos(toCentavosAmount(reais).round().toNumber());
  return {
    ...rest,
    ebit: centavos(money.ebit),
    marketCap: centavos(money.marketCap),
    enterpriseValue: centavos(money.enterpriseValue),
    capitalEmployed: centavos(money.capitalEmployed),
    averageDailyTradedValue: toCentavos(
      toCentavosAmount(money.averageDailyTradedValue).round().toNumber(),
    ),
  };
}

type Base = Pick<Reading, "company" | "sector" | "ticker" | "statement"> & {
  averageDailyTradedValue: Decimal;
};

function withoutFigures(base: Base, status: CompanyFundamentalsStatus): Reading {
  const { averageDailyTradedValue, ...identity } = base;
  return {
    ...identity,
    status,
    earningsYield: null,
    returnOnCapital: null,
    evToEbit: null,
    flags: [],
    money: {
      ebit: null,
      marketCap: null,
      enterpriseValue: null,
      capitalEmployed: null,
      averageDailyTradedValue,
    },
  };
}

function readCompany(listing: CompanyListing, ctx: Context): Reading {
  const representative = listing.tickers.map((t) => tradingOf(ctx, t.ticker)).sort(byLiquidity)[0];
  const visible = statementsVisibleAt(
    ctx.statementsByCompany.get(listing.company) ?? [],
    listing.company,
    ctx.at,
  );
  const newest = visible.at(-1) ?? null;
  const base: Base = {
    company: listing.company,
    sector: listing.sector,
    ticker: representative?.ticker ?? null,
    statement:
      newest === null
        ? null
        : {
            form: newest.form,
            periodEnd: newest.periodEnd,
            version: newest.version,
            basis: newest.basis,
            asOf: newest.asOf,
          },
    averageDailyTradedValue: (representative?.tradedValue ?? new Decimal(0)).div(
      ctx.windowSessions,
    ),
  };

  if (listing.sector === "financial" || newest?.chart === "financial") {
    return withoutFigures(base, "financial");
  }
  if (newest === null) return withoutFigures(base, "no_statement");
  if (daysBetween(newest.periodEnd, ctx.session) > thresholds.maxStatementAgeDays) {
    return withoutFigures(base, "stale_statement");
  }

  const trailing = trailingEbit(visible);
  const capital = capitalEmployedOf(newest);
  const marketCap = marketCapOf(listing, newest.filedCapital, ctx);
  const computedCap = marketCap.status === null ? marketCap.value : null;
  // ADR-0087: one company's bad source data never costs the others their reading. A statement
  // filed in the wrong scale reads incomplete, a garbage share count reads no_share_count.
  const capOverflow = !fitsCentavos(computedCap);
  const capValue = capOverflow ? null : computedCap;
  const value = enterpriseValueOf(capValue, newest);
  const statementOverflow =
    !fitsCentavos(trailing) || !fitsCentavos(capital) || !fitsCentavos(value);
  const ebit = fitsCentavos(trailing) ? trailing : null;
  const capitalEmployed = fitsCentavos(capital) ? capital : null;
  const enterpriseValue = fitsCentavos(value) ? value : null;
  const status: CompanyFundamentalsStatus =
    !isComplete(newest, trailing) || statementOverflow
      ? "incomplete_statement"
      : (marketCap.status ?? (capOverflow ? "no_share_count" : "computed"));

  const positiveEv = positiveOrNull(enterpriseValue);
  const positiveCapital = positiveOrNull(capitalEmployed);
  const positiveEbit = positiveOrNull(ebit);

  const { averageDailyTradedValue, ...identity } = base;
  return {
    ...identity,
    status,
    earningsYield: ebit && positiveEv ? ratio(ebit, positiveEv) : null,
    returnOnCapital: ebit && positiveCapital ? ratio(ebit, positiveCapital) : null,
    evToEbit: positiveEv && positiveEbit ? ratio(positiveEv, positiveEbit) : null,
    flags: marketCap.status === null && !capOverflow ? marketCap.flags : [],
    money: {
      ebit,
      marketCap: capValue,
      enterpriseValue,
      capitalEmployed,
      averageDailyTradedValue,
    },
  };
}

function closedSessions(view: CompanyFundamentalsInput["view"], at: Instant): SessionDate[] {
  return view.calendar
    .filter((s) => isAtOrBefore(s.close, at))
    .map((s) => s.date)
    .sort(codeUnitCompare);
}

export function computeCompanyFundamentals(
  input: CompanyFundamentalsInput,
  provenanceBase: ProvenanceBase,
): Result<CompanyFundamentalsReading> {
  const listed = new Set(input.companies.flatMap((c) => c.tickers.map((t) => t.ticker)));
  const invalid =
    validateViewIntegrity(input.view) ??
    validateListings(input.companies) ??
    validateStatements(input.statements) ??
    validateShareCounts(input.shareCounts) ??
    validateCandles(input.view.candles, listed);
  if (invalid) return err(invalid);

  const closed = closedSessions(input.view, input.at);
  const session = closed.at(-1);
  if (session === undefined) {
    return err(invalidInput("at", "no calendar session has closed by `at`"));
  }
  const window = new Set(closed.slice(-thresholds.liquidityWindowSessions));

  const ctx: Context = {
    session,
    windowSessions: window.size,
    at: input.at,
    statementsByCompany: groupBy(input.statements, (s) => s.company),
    trading: tradingByTicker(input.view.candles, listed, window, input.at),
    counts: newestCountByTicker(input.shareCounts, input.at),
    actions: groupBy(
      input.view.corporateActions.filter((a) => isAtOrBefore(a.asOf, input.at)),
      (a) => a.ticker,
    ),
  };

  const ordered = [...input.companies.entries()].sort(([, a], [, b]) =>
    codeUnitCompare(a.company, b.company),
  );
  const companies: CompanyFundamentals[] = [];
  for (const [index, listing] of ordered) {
    const read = inCentavos(readCompany(listing, ctx));
    if (read === null) {
      return err(
        invalidInput(
          `companies[${String(index)}]`,
          `the traded value of ${listing.company} overflows a safe integer of centavos`,
        ),
      );
    }
    companies.push(read);
  }

  return {
    ok: true,
    value: {
      session,
      companies,
      thresholds,
      notes: [],
      provenance: { ...provenanceBase, truncated: [] },
    },
  };
}
