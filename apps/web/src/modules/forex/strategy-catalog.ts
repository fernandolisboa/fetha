import { forexStrategyCatalogSchema, type ForexStrategyCatalog } from "@fetha/contracts";

import strategyCatalogJson from "./strategy-catalog.json";

// docs/adr/0089 section 12: the reference catalog, shared and read-only
// like the recipe book (ADR-0064). Parsed once at module load.
export const forexStrategyCatalog: ForexStrategyCatalog =
  forexStrategyCatalogSchema.parse(strategyCatalogJson);

export function forexStrategyById(id: string): ForexStrategyCatalog[number] | null {
  return forexStrategyCatalog.find((entry) => entry.id === id) ?? null;
}
