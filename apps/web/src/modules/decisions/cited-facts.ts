import { factAt, type AnalysisFacts, type AnalysisInputs } from "@fetha/contracts";

import { marketDataT } from "@/modules/market-data/client";
import { t as portfolioT } from "@/modules/portfolio";
import { t as sentimentT } from "@/modules/sentiment";
import { catalog } from "@/modules/strategies";

import { t as cited } from "./cited-facts-strings";
import { LIMIT_BREACH_ALERT_PREFIX } from "./limit-alert";
import { t } from "./strings";

export interface CitedFact {
  label: string;
  value: string | null;
}

const INDEX = /^(0|[1-9]\d*)$/;
const CODE = /^([a-z][a-z0-9]*([_:-][A-Za-z0-9]+)*|[a-z]+([A-Z][a-z0-9]*)+)$/;

function known(dictionary: Record<string, string>, key: string): string | undefined {
  return Object.hasOwn(dictionary, key) ? dictionary[key] : undefined;
}

export function citedFactLabel(path: string): string {
  const segments = path.split(".");
  const rest =
    segments[0] === "ideas" && INDEX.test(segments[1] ?? "") ? segments.slice(2) : segments;
  const parts = rest.flatMap((segment) => {
    if (INDEX.test(segment)) return [`#${String(Number(segment) + 1)}`];
    const label = known(cited.labels, segment);
    return label === undefined ? [] : [label];
  });
  return parts.some((part) => !part.startsWith("#")) ? parts.join(" · ") : cited.generic;
}

const limits: Record<string, string> = portfolioT.builder.riskNotice.limits;
const legs = portfolioT.builder.legsTable;
const reading = marketDataT.reading;

const structureNames = Object.fromEntries(
  catalog.map((entry) => [entry.structure.id, entry.structure.name]),
);

const valueDictionaries: Record<string, Record<string, string>> = {
  role: { stock: legs.stock, call: legs.call, put: legs.put },
  side: { buy: legs.buy, sell: legs.sell },
  priceSource: cited.priceSources,
  notes: cited.notes,
  limitBreaches: limits,
  engineAlerts: {
    rule_no_longer_holds: t.research.aiAlerts.rule_no_longer_holds,
    near_expiry: t.research.aiAlerts.near_expiry,
  },
  trend: reading.trend.label,
  momentum: reading.momentum.label,
  range: reading.range.label,
  impliedVolatility: reading.impliedVolatility.label,
  options: reading.options.label,
  kind: cited.kinds,
  field: cited.priceFields,
  comparator: cited.comparators,
  timeframe: cited.timeframes,
  expectedMove: cited.expectedMoves,
  ivRegime: cited.ivRegimes,
  structure: structureNames,
  structureId: structureNames,
  ruleHolds: cited.yesNo,
  topic: sentimentT.filings.topic,
  tone: sentimentT.filings.tone,
};

function citedValue(path: string, value: string): string | null {
  const key = path.split(".").findLast((segment) => !INDEX.test(segment)) ?? "";
  const dictionary = valueDictionaries[key];
  if (!dictionary) return value;
  if (key === "engineAlerts" && value.startsWith(LIMIT_BREACH_ALERT_PREFIX)) {
    const limit = known(limits, value.slice(LIMIT_BREACH_ALERT_PREFIX.length));
    return limit === undefined ? null : cited.limitBreached(limit);
  }
  return known(dictionary, value) ?? (CODE.test(value) ? null : value);
}

export function citedFact(facts: AnalysisFacts, path: string): CitedFact {
  const value = factAt(facts, path);
  return {
    label: citedFactLabel(path),
    value: typeof value === "string" ? citedValue(path, value) : null,
  };
}

export function withCitedFacts<
  T extends { output: { inputsCited: readonly string[] }; inputs: AnalysisInputs },
>(analysis: T): T & { cited: CitedFact[] } {
  return {
    ...analysis,
    cited: [...new Set(analysis.output.inputsCited)].map((path) =>
      citedFact(analysis.inputs.facts, path),
    ),
  };
}
