import type { StartBacktestRunError } from "./start-run";
import { t } from "./strings";

export function createRunErrorMessage(error: StartBacktestRunError): string {
  switch (error) {
    case "too_many_active":
      return t.tooManyActive;
    case "no_risk_profile":
      return t.create.noRiskProfile;
    case "archived":
      return t.create.archived;
    case "index_in_universe":
      return t.create.indexInUniverse;
    case "invalid":
    case "period_order":
    case "no_data":
    case "too_large":
    case "not_in_watchlist":
    case "not_found":
    case "rate_limited":
      return t.create.errors[error];
  }
}

export function createRunFieldsMessage(fields: {
  universeSize: number;
  from: string;
  to: string;
  capitalCentavos: number | null;
}): string | null {
  if (fields.universeSize === 0) return t.create.noInstrument;
  if (!fields.from || !fields.to) return t.create.missingDates;
  if (fields.from >= fields.to) return t.create.errors.period_order;
  if (fields.capitalCentavos === null || fields.capitalCentavos <= 0)
    return t.create.invalidCapital;
  return null;
}
