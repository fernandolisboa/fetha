import { Decimal } from "decimal.js";
import {
  centavosSchema,
  decimalStringSchema,
  illustrativeExampleIdSchema,
  type IllustrativeExampleId,
} from "@fetha/contracts";
import { forexDefaults } from "@fetha/engine";

import { formatAccountMoneyUSD } from "@/lib/format/account-money";
import { formatBRL, formatPriceBRL } from "@/lib/format/brl";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPercent } from "@/lib/format/percent";
import { formatQuantity } from "@/lib/format/quantity";
import { DEFAULT_RISK_PROFILE, riskLimitCentavos } from "@/modules/portfolio/client";

import { FOREX_SPREAD_ASK, FOREX_SPREAD_BID } from "./illustrative-forex-market";
import type { IllustrativeExamples } from "./illustrative-market";
import { seriesLetterOf } from "./series-code";

// The default risk profile's own declared capital and max-loss-per-operation limit
// (`modules/portfolio`'s `DEFAULT_RISK_PROFILE`, ADR-0075) — an input a user declares, not an
// engine output, but still never hand-typed into a lesson. The cap is `portfolio`'s own
// `riskLimitCentavos`, the one place this ratio turns into an absolute amount; `plans`' sizing
// reads the same function, so a lesson and the sizing it describes can never disagree.
function defaultMaxLossCapCentavos(): number {
  return riskLimitCentavos(DEFAULT_RISK_PROFILE);
}

const PLACEHOLDER_PATTERN = /\{\{([a-zA-Z0-9-]+(?:\.[a-zA-Z0-9]+)?)\}\}/g;

function isExampleId(value: string): value is IllustrativeExampleId {
  return illustrativeExampleIdSchema.safeParse(value).success;
}

// Every placeholder a lesson may use, resolved only from engine output over
// the fixed illustrative market (CLAUDE.md principle 1: no hand-written
// price, break-even or max gain/loss). Unknown or unresolvable tokens throw,
// so a typo or an example priced "unbounded" where a lesson expects a number
// fails the content check instead of shipping a broken placeholder.
export function resolvePlaceholder(token: string, examples: IllustrativeExamples): string {
  if (token === "spot") return formatPriceBRL(examples.spot);
  if (token === "lowestStrike") return formatPriceBRL(examples.lowestStrike);
  if (token === "lowerStrike") return formatPriceBRL(examples.lowerStrike);
  if (token === "lowerMidStrike") return formatPriceBRL(examples.lowerMidStrike);
  if (token === "upperMidStrike") return formatPriceBRL(examples.upperMidStrike);
  if (token === "higherStrike") return formatPriceBRL(examples.higherStrike);
  if (token === "underlying") return examples.underlying;
  if (token === "defaultDeclaredCapitalAbs") {
    return formatBRL(centavosSchema.parse(DEFAULT_RISK_PROFILE.declaredCapital));
  }
  if (token === "defaultMaxLossPerOperationPercent") {
    return formatPercent(DEFAULT_RISK_PROFILE.limits.maxLossPerOperation);
  }
  if (token === "defaultMaxLossCapAbs") {
    return formatBRL(centavosSchema.parse(defaultMaxLossCapCentavos()));
  }
  if (token.startsWith("forex.")) {
    return resolveForexPlaceholder(token.slice("forex.".length), examples, token);
  }

  const [exampleId, field] = token.split(".");
  if (exampleId === undefined || field === undefined || !isExampleId(exampleId)) {
    throw new Error(`unknown placeholder token "${token}"`);
  }
  const pricing = examples[exampleId];

  if (field === "premiumAbs") {
    return formatBRL(centavosSchema.parse(Math.abs(pricing.netPremium)));
  }
  if (field === "maxLossAbs") {
    if (pricing.maxLoss === "unbounded") {
      throw new Error(`placeholder "${token}" resolves to an unbounded max loss`);
    }
    return formatBRL(centavosSchema.parse(Math.abs(pricing.maxLoss)));
  }
  if (field === "maxGainAbs") {
    if (pricing.maxGain === "unbounded") {
      throw new Error(`placeholder "${token}" resolves to an unbounded max gain`);
    }
    return formatBRL(centavosSchema.parse(Math.abs(pricing.maxGain)));
  }
  if (field === "maxLossPerLotAbs" || field === "maxLossLotsAtDefaultCap") {
    if (pricing.maxLoss === "unbounded") {
      throw new Error(`placeholder "${token}" resolves to an unbounded max loss`);
    }
    // A lot is 100 options (CLAUDE.md money rule), so a lot's own worst case is the per-share
    // max loss ×100 — the same per-lot convention `thetaAbs` already uses.
    const perLotCentavos = Math.abs(pricing.maxLoss) * 100;
    if (perLotCentavos <= 0) {
      throw new Error(`placeholder "${token}" has no positive per-lot max loss to size against`);
    }
    if (field === "maxLossPerLotAbs") {
      return formatBRL(centavosSchema.parse(perLotCentavos));
    }
    const lots = Math.floor(defaultMaxLossCapCentavos() / perLotCentavos);
    if (lots < 1) {
      throw new Error(`placeholder "${token}" resolves to fewer than one lot at the default cap`);
    }
    return formatQuantity(lots);
  }
  const breakEvenMatch = /^breakEven(\d+)$/.exec(field);
  if (breakEvenMatch) {
    const index = Number(breakEvenMatch[1]);
    const breakEven = pricing.breakEvens[index];
    if (breakEven === undefined) {
      throw new Error(`placeholder "${token}" has no break-even to resolve`);
    }
    return formatPriceBRL(breakEven);
  }
  if (field === "delta" || field === "gamma") {
    // Delta and gamma are shown as a bare ratio to four decimals, aggregated as integers per
    // operation (DESIGN.md "Greeks"), unlike theta and vega, which DESIGN.md states as money.
    return formatDecimal(pricing.greeks[field], 4);
  }
  if (field === "deltaShares" || field === "gammaShares") {
    // The suggestion card's own "shares equivalent" reading (`sharesText`,
    // radar/components/greek-notes.tsx), reproduced here rather than imported: `learning` has no
    // dependency on `radar` (ARCHITECTURE.md), and the function is a handful of lines. ×100 for
    // the lot (CLAUDE.md money rule), rounded to a whole share unless that would erase a nonzero
    // value, in which case one decimal survives instead.
    // `.abs()` below resolves the magnitude only; the lesson's own sentence carries the sign.
    const perLotShares = new Decimal(pricing.greeks[field === "deltaShares" ? "delta" : "gamma"])
      .mul(100)
      .abs();
    let decimals = 0;
    let rounded = perLotShares.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
    if (rounded.isZero() && !perLotShares.isZero()) {
      decimals = 1;
      rounded = perLotShares.toDecimalPlaces(1, Decimal.ROUND_HALF_UP);
    }
    return formatDecimal(decimalStringSchema.parse(rounded.toString()), decimals);
  }
  if (field === "vega") {
    // Vega is money: the fair-value change per volatility point (DESIGN.md "Greeks": "vega in
    // R$ / ponto"). The engine returns it per share; a B3 lot is 100 options, one per share
    // (CLAUDE.md money rule), so this is the per-lot magnitude, scaled in Decimal before
    // formatting the same way `thetaAbs` is — a per-share value rounded to the centavo first and
    // then ×100 would compound the rounding error well past a single cent. Sign kept, unlike
    // `thetaAbs`: a lesson's own prose says whether a lot is long or short volatility from this
    // sign directly, never instructing the reader to multiply.
    const perLot = new Decimal(pricing.greeks.vega).mul(100).toFixed(6);
    return formatPriceBRL(decimalStringSchema.parse(perLot));
  }
  if (field === "thetaAbs") {
    // Theta is per share; a B3 lot is 100 options, one per share (CLAUDE.md money rule: never
    // show a per-share greek as if it were the position's own size), so this is the per-lot
    // magnitude — also keeps it from rounding away to R$0,00 for a cheap, far-dated option.
    const perLot = new Decimal(pricing.greeks.theta).abs().mul(100).toFixed(6);
    return formatPriceBRL(decimalStringSchema.parse(perLot));
  }
  if (field === "ticker" || field === "tickerLetter") {
    if (pricing.legs.length !== 1) {
      throw new Error(`placeholder "${token}" needs a single-leg example to name one ticker`);
    }
    const ticker = pricing.legs[0]?.leg.ticker ?? "";
    return field === "ticker" ? ticker : seriesLetterOf(ticker);
  }

  throw new Error(`unknown placeholder token "${token}"`);
}

function need<T>(value: T | null | undefined, token: string): T {
  if (value === null || value === undefined) {
    throw new Error(`placeholder "${token}" resolves to no value in the forex fixture`);
  }
  return value;
}

// The forex illustrative market's own placeholder family (ADR-0081 addendum, PR 4 part 2):
// `forex.<field>`, resolved only from `priceForexOperation`/`markForexAccount` output over the
// fixed forex fixture (`illustrative-forex-market.ts`), or from that fixture's own fixed input
// constants (never a second, hand-typed copy of them). Every amount is a USD `AccountMoney`
// (ADR-0088 defers a BRL equivalent), formatted by `formatAccountMoneyUSD`, never `formatBRL`.
function resolveForexPlaceholder(
  field: string,
  examples: IllustrativeExamples,
  token: string,
): string {
  const forex = examples.forex;
  if (field === "pipSizeStandard") return formatDecimal(forex.eurusdStandard.pipSize, 4);
  if (field === "pipetteSizeStandard") {
    return formatDecimal(
      decimalStringSchema.parse(new Decimal(forex.eurusdStandard.pipSize).div(10).toFixed(5)),
      5,
    );
  }
  if (field === "pipSizeJpy") return formatDecimal(forex.usdjpyStandard.pipSize, 2);
  if (field === "pipetteSizeJpy") {
    return formatDecimal(
      decimalStringSchema.parse(new Decimal(forex.usdjpyStandard.pipSize).div(10).toFixed(3)),
      3,
    );
  }
  if (field === "eurusdEntry") return formatDecimal(forex.eurusdStandard.entry, 5);
  if (field === "eurusdEntryPip") return formatDecimal(forex.eurusdStandard.entry, 4);
  if (field === "eurusdEntryPlusOnePip") {
    const plusOnePip = new Decimal(forex.eurusdStandard.entry)
      .plus(forex.eurusdStandard.pipSize)
      .toFixed(4);
    return formatDecimal(decimalStringSchema.parse(plusOnePip), 4);
  }
  if (field === "usdjpyEntry") return formatDecimal(forex.usdjpyStandard.entry, 3);
  if (field === "audusdEntry") return formatDecimal(forex.audusdStandard.entry, 5);

  if (field === "standardLotUnits") return formatQuantity(forex.eurusdStandard.units);
  if (field === "miniLotUnits") return formatQuantity(forex.eurusdMini.units);
  if (field === "microLotUnits") return formatQuantity(forex.eurusdMicro.units);
  if (field === "standardLotLots") return formatDecimal(forex.eurusdStandard.lots, 2);
  if (field === "miniLotLots") return formatDecimal(forex.eurusdMini.lots, 2);
  if (field === "microLotLots") return formatDecimal(forex.eurusdMicro.lots, 2);

  if (field === "bidEurUsd") return formatDecimal(FOREX_SPREAD_BID, 5);
  if (field === "askEurUsd") return formatDecimal(FOREX_SPREAD_ASK, 5);
  if (field === "midEntryEurUsd") return formatDecimal(forex.eurusdSpread.entry, 5);
  if (field === "spreadPipsEurUsd") {
    return formatDecimal(need(forex.eurusdSpread.spread, token).pips, 1);
  }
  if (field === "spreadCostEurUsdStandard") {
    return formatAccountMoneyUSD(need(forex.eurusdSpread.spread, token).cost);
  }

  if (field === "pipValueEurUsdStandard")
    return formatAccountMoneyUSD(forex.eurusdStandard.pipValue);
  if (field === "pipValueEurUsdMini") return formatAccountMoneyUSD(forex.eurusdMini.pipValue);
  if (field === "pipValueEurUsdMicro") return formatAccountMoneyUSD(forex.eurusdMicro.pipValue);
  if (field === "pipValueUsdJpyStandard")
    return formatAccountMoneyUSD(forex.usdjpyStandard.pipValue);
  if (field === "pipValueEurJpyStandard")
    return formatAccountMoneyUSD(forex.eurjpyStandard.pipValue);

  if (field === "eurjpyEntry") return formatDecimal(forex.eurjpyStandard.entry, 3);
  if (field === "eurjpyConversionPair") {
    return need(forex.eurjpyStandard.conversion[0], token).pair;
  }
  if (field === "eurjpyConversionPrice") {
    return formatDecimal(need(forex.eurjpyStandard.conversion[0], token).price, 3);
  }

  if (field === "leverageMajor") return formatDecimal(forex.eurusdStandard.margin.leverage, 0);
  if (field === "marginRateMajor") return formatPercent(forex.eurusdStandard.margin.rate);
  if (field === "marginRequiredEurUsdStandard") {
    return formatAccountMoneyUSD(forex.eurusdStandard.margin.required);
  }
  if (field === "leverageOther") return formatDecimal(forex.audusdStandard.margin.leverage, 0);
  if (field === "marginRateOther") return formatPercent(forex.audusdStandard.margin.rate);
  if (field === "marginRequiredAudUsdStandard") {
    return formatAccountMoneyUSD(forex.audusdStandard.margin.required);
  }

  const marginOperation = (): NonNullable<(typeof forex.marginScenario.operations)[number]> =>
    need(forex.marginScenario.operations[0], token);
  if (field === "marginAccountCash") {
    return formatAccountMoneyUSD(forex.marginScenario.totals.cash);
  }
  if (field === "marginEntryPrice") return formatDecimal(marginOperation().entry, 5);
  if (field === "marginAdverseLast") {
    return formatDecimal(need(marginOperation().price, token), 5);
  }
  if (field === "marginUnits") return formatQuantity(marginOperation().units);
  if (field === "marginEntryNotional") {
    return formatAccountMoneyUSD(need(forex.marginScenarioAtEntry.notional, token));
  }
  if (field === "marginEntryUsed") {
    return formatAccountMoneyUSD(need(forex.marginScenarioAtEntry.margin, token).required);
  }
  if (field === "marginAdversePipsAbs") {
    const pips = new Decimal(need(marginOperation().pips, token)).abs().toFixed(1);
    return formatDecimal(decimalStringSchema.parse(pips), 1);
  }
  if (field === "marginNotional") {
    return formatAccountMoneyUSD(need(marginOperation().notional, token));
  }
  if (field === "marginUsed") {
    return formatAccountMoneyUSD(need(marginOperation().margin, token).required);
  }
  if (field === "marginPnl") return formatAccountMoneyUSD(need(marginOperation().pricePnl, token));
  if (field === "marginEquity") {
    return formatAccountMoneyUSD(need(forex.marginScenario.totals.equity, token));
  }
  if (field === "marginLevelPercent") {
    return formatPercent(need(forex.marginScenario.totals.marginLevel, token));
  }
  if (field === "stopOutLevelPercent") return formatPercent(forex.marginScenario.stopOutLevel);

  if (field === "swapPerNightStandard") {
    return formatAccountMoneyUSD(need(forex.eurusdSwapOneNight.swapPerNight, token));
  }
  if (field === "swapOneNightStandard") {
    const operation = need(forex.swapOneNightTuesday.operations[0], token);
    return formatAccountMoneyUSD(need(need(operation.swap, token).amount, token));
  }
  if (field === "swapTripleNightStandard") {
    const operation = need(forex.swapTripleWednesday.operations[0], token);
    return formatAccountMoneyUSD(need(need(operation.swap, token).amount, token));
  }
  if (field === "rolloverNightsWednesday") {
    return formatQuantity(forexDefaults.rolloverNights.wednesday);
  }

  if (field === "sizingCapital")
    return formatAccountMoneyUSD(need(forex.sizingByRisk.sizing, token).capital);
  if (field === "sizingFraction")
    return formatPercent(need(forex.sizingByRisk.sizing, token).fraction);
  if (field === "sizingStopPips") return formatDecimal(need(forex.sizingByRisk.stopPips, token), 1);
  if (field === "sizingUnits") return formatQuantity(forex.sizingByRisk.units);
  if (field === "sizingLots") return formatDecimal(forex.sizingByRisk.lots, 2);
  if (field === "sizingRiskAmount")
    return formatAccountMoneyUSD(need(forex.sizingByRisk.risk, token));
  if (field === "sizingSpreadPips") {
    return formatDecimal(need(forex.sizingByRisk.spread, token).pips, 1);
  }

  throw new Error(`unknown placeholder token "${token}"`);
}

export function placeholderTokens(text: string): string[] {
  return [...text.matchAll(PLACEHOLDER_PATTERN)].map((match) => match[1] ?? "");
}

export function resolveText(text: string, examples: IllustrativeExamples): string {
  return text.replace(PLACEHOLDER_PATTERN, (_match, token: string) =>
    resolvePlaceholder(token, examples),
  );
}
