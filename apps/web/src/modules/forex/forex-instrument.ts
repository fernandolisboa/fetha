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

const fields = forexInstrumentSchema.shape;

function within<T>(
  schema: { safeParse(value: unknown): { success: true; data: T } | { success: false } },
  value: unknown,
): T | undefined {
  if (value === undefined) return undefined;
  const parsed = schema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

// The instrument handed to the engine for a pair, built only here (docs/adr/0090 section 3): the
// user's own setting first, then OANDA's spec, else left out for the engine's default. Each figure
// is checked against the engine's own bounds on its own: a provider figure outside them is
// dropped, so the engine default applies and nothing here throws on provider data.
export function forexInstrumentFor(
  pair: ForexPair,
  settings: ForexStudySettings,
  spec: ForexInstrumentSpec | null,
): ForexInstrument {
  const own = spec?.pair === pair ? spec : null;
  const override = settings.pairOverrides[pair];
  const margin =
    settings.leverage !== null
      ? within(fields.margin, { kind: "leverage", ratio: settings.leverage })
      : own !== null
        ? within(fields.margin, { kind: "rate", rate: own.marginRate })
        : undefined;
  const swap =
    override?.swapPipsPerNight !== undefined
      ? within(fields.swap, { kind: "pips_per_night", ...override.swapPipsPerNight })
      : own?.financing
        ? within(fields.swap, {
            kind: "annual_rate",
            long: own.financing.longRate,
            short: own.financing.shortRate,
          })
        : undefined;
  const pipSize = within(fields.pipSize, own?.pipSize);
  const minimumTradeSize =
    own === null
      ? undefined
      : within(
          fields.minimumTradeSize,
          Decimal.max(1, new Decimal(own.minimumTradeSize).ceil()).toNumber(),
        );
  const spreadPips = within(
    fields.spreadPips,
    override?.spreadPips ?? settings.spreadPips ?? undefined,
  );
  const rolloverNights = within(
    fields.rolloverNights,
    own === null ? undefined : rolloverNightsOf(own),
  );
  return {
    pair,
    ...(pipSize === undefined ? {} : { pipSize }),
    ...(minimumTradeSize === undefined ? {} : { minimumTradeSize }),
    ...(margin === undefined ? {} : { margin }),
    ...(spreadPips === undefined ? {} : { spreadPips }),
    ...(swap === undefined ? {} : { swap }),
    ...(rolloverNights === undefined ? {} : { rolloverNights }),
  };
}
