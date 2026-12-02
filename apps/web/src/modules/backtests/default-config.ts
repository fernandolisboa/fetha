import {
  B3_DEFAULT_COST_MODEL,
  type Centavos,
  type CostModel,
  type DecimalString,
  type RiskProfile,
} from "@fetha/contracts";

function decimalString(value: string): DecimalString {
  return value as DecimalString;
}

function centavos(value: number): Centavos {
  return value as Centavos;
}

// The `b3_default` preset lives in `@fetha/contracts` (docs/adr/0083): `portfolio` prices a paper
// fill's costs with it too, and `portfolio` cannot depend on this module.
export const DEFAULT_COST_MODEL: CostModel = B3_DEFAULT_COST_MODEL;

// A second preset, distinct only in brokerage: a discount broker charging
// per stock order instead of B3's zero-brokerage default, so the form has
// at least one real alternative (the ticket's "cost model" acceptance
// criterion; the B3 fee itself does not vary by broker).
export const DISCOUNT_BROKER_COST_MODEL: CostModel = {
  ...DEFAULT_COST_MODEL,
  brokerage: { stockPerOrder: centavos(490), optionPerOrder: centavos(99) },
};

export const COST_MODEL_PRESETS = {
  b3_default: DEFAULT_COST_MODEL,
  discount_broker: DISCOUNT_BROKER_COST_MODEL,
} as const;

// Walk-forward window lengths in sessions (ADR-0023): about a month, a quarter, a half-year and a
// year of B3 sessions. A quarter is the default: short enough to show several windows in a one- or
// two-year run, long enough for each window to hold a few operations.
export const walkForwardWindowOptions = [21, 63, 126, 252] as const;
export type WalkForwardWindowOption = (typeof walkForwardWindowOptions)[number];
export const DEFAULT_WALK_FORWARD_WINDOW: WalkForwardWindowOption = 63;

export type CostModelPresetId = keyof typeof COST_MODEL_PRESETS;
export const costModelPresetIds = Object.keys(COST_MODEL_PRESETS) as CostModelPresetId[];

// Test fixture only: production run creation (actions.ts) takes the run's
// RiskProfile from the user's own declaration in `portfolio`
// (`getCurrentRiskProfile()`) and refuses to create a run when none is
// declared, rather than fabricating an unconstrained one that would make
// the "Enforce / Warn only" control unable to change any outcome.
export function defaultRiskProfile(declaredCapital: Centavos): RiskProfile {
  return {
    declaredCapital,
    limits: {
      maxLossPerOperation: decimalString("1"),
      maxExposurePerOperation: decimalString("1"),
      maxOpenOperations: 50,
      maxPremiumBought: decimalString("1"),
    },
  };
}
