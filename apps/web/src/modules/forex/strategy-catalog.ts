import { forexStrategyCatalogSchema, type ForexStrategyCatalog } from "@fetha/contracts";

import strategyCatalogJson from "./strategy-catalog.json";

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const child of Object.values(value)) deepFreeze(child);
    Object.freeze(value);
  }
  return value;
}

// docs/adr/0089 section 12: the reference catalog, shared and read-only
// like the recipe book (ADR-0064). Parsed once at module load and frozen,
// since every request of every user reads this one instance.
export const forexStrategyCatalog: ForexStrategyCatalog = deepFreeze(
  forexStrategyCatalogSchema.parse(strategyCatalogJson),
);

export function forexStrategyById(id: string): ForexStrategyCatalog[number] | null {
  return forexStrategyCatalog.find((entry) => entry.id === id) ?? null;
}

// The catalog's ids as a type, so prose keyed by id is an exhaustive record; a test holds this
// list equal to the JSON's.
export const forexCatalogIds = [
  "fx-trend-sma-50-200",
  "fx-donchian-20-10",
  "fx-bollinger-rsi-revert",
] as const;
export type ForexCatalogId = (typeof forexCatalogIds)[number];

export function isForexCatalogId(id: string): id is ForexCatalogId {
  return (forexCatalogIds as readonly string[]).includes(id);
}

// The strategy page's lookup: an id from the URL resolves against the shared, read-only catalog
// only, and anything else is a 404.
export function forexCatalogEntry(
  id: string,
): { id: ForexCatalogId; entry: ForexStrategyCatalog[number] } | null {
  if (!isForexCatalogId(id)) return null;
  const entry = forexStrategyById(id);
  return entry === null ? null : { id, entry };
}
