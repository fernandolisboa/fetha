import { Decimal } from "decimal.js";
import { forexInstrumentSchema, type ForexInstrument } from "@fetha/contracts";

import type { ForexInstrumentSpec, ForexPair } from "./forex-types";
import type { ForexStudySettings } from "./study-settings";

function daysCharged(spec: ForexInstrumentSpec, day: string): number | undefined {
  return spec.financing?.daysOfWeek.find((entry) => entry.day === day)?.daysCharged;
}

function rolloverNightsOf(spec: ForexInstrumentSpec): ForexInstrument["rolloverNights"] {
  const monday = daysCharged(spec, "MONDAY");
  const tuesday = daysCharged(spec, "TUESDAY");
  const wednesday = daysCharged(spec, "WEDNESDAY");
  const thursday = daysCharged(spec, "THURSDAY");
  const friday = daysCharged(spec, "FRIDAY");
  if (
    monday === undefined ||
    tuesday === undefined ||
    wednesday === undefined ||
    thursday === undefined ||
    friday === undefined
  ) {
    return undefined;
  }
  return { monday, tuesday, wednesday, thursday, friday };
}

// The instrument handed to the engine for a pair, built only here (docs/adr/0090 section 3): the
// user's own setting first, then OANDA's spec, else left out for the engine's default.
export function forexInstrumentFor(
  pair: ForexPair,
  settings: ForexStudySettings,
  spec: ForexInstrumentSpec | null,
): ForexInstrument {
  const own = spec?.pair === pair ? spec : null;
  const override = settings.pairOverrides[pair];
  const spreadPips = override?.spreadPips ?? settings.spreadPips;
  const margin =
    settings.leverage !== null
      ? { kind: "leverage" as const, ratio: settings.leverage }
      : own !== null
        ? { kind: "rate" as const, rate: own.marginRate }
        : undefined;
  const swap =
    override?.swapPipsPerNight !== undefined
      ? { kind: "pips_per_night" as const, ...override.swapPipsPerNight }
      : own?.financing
        ? {
            kind: "annual_rate" as const,
            long: own.financing.longRate,
            short: own.financing.shortRate,
          }
        : undefined;
  const rolloverNights = own === null ? undefined : rolloverNightsOf(own);
  return forexInstrumentSchema.parse({
    pair,
    ...(own === null
      ? {}
      : {
          pipSize: own.pipSize,
          minimumTradeSize: Decimal.max(1, new Decimal(own.minimumTradeSize).ceil()).toNumber(),
        }),
    ...(margin === undefined ? {} : { margin }),
    ...(spreadPips === null ? {} : { spreadPips }),
    ...(swap === undefined ? {} : { swap }),
    ...(rolloverNights === undefined ? {} : { rolloverNights }),
  });
}
