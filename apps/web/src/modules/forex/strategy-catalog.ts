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
