import { z } from "zod";
import { centavosSchema, nonNegativeDecimalSchema, rightOpenUnitIntervalSchema } from "./scalars";

const nonNegativeCentavosSchema = centavosSchema.min(0);

export const costModelSchema = z.strictObject({
  b3FeeRate: nonNegativeDecimalSchema,
  // Absent on cost models stored before ADR-0040, which charged b3FeeRate on option fills too.
  b3OptionFeeRate: nonNegativeDecimalSchema.optional(),
  brokerage: z.strictObject({
    stockPerOrder: nonNegativeCentavosSchema,
    optionPerOrder: nonNegativeCentavosSchema,
  }),
  optionSlippageRate: nonNegativeDecimalSchema,
  incomeTaxRate: rightOpenUnitIntervalSchema,
  monthlyStockSalesExemption: nonNegativeCentavosSchema,
});
export type CostModel = z.infer<typeof costModelSchema>;

// The B3 defaults ADR-0004 names, with B3's fees as ADR-0040 reads them from B3's published
// tariff pages for a retail investor, non-day-trade, per side, read 2026-09-27:
// - shares ("Ações à vista", ADTV up to R$ 3 milhões): Negociação 0,00500% + CCP 0,02240%
//   + TTA 0,0026% = 0,0300% of the traded value;
// - option premiums ("Opções de Ações", "Pessoas físicas e demais investidores"): Negociação
//   0,0370% + Liquidação 0,0275% + Registro 0,0695% = 0,1340% of the premium; an exercise is
//   charged as shares.
// Custódia is a monthly charge on the held balance, not a per-trade rate, so it is not modeled.
// Also zero stock brokerage, a flat per-order option brokerage, a small option slippage, the
// simplified 15% monthly income tax and the R$ 20.000 monthly stock-sales exemption (income-tax
// law 11.033/2004 art. 3 II). A run starts from a preset the create-run form lets the owner pick;
// nothing in v1 lets the owner edit a preset's individual fields. It lives here, not in the
// backtests, because paper fills charge it too (ADR-0085, ADR-0040 addendum).
export const B3_DEFAULT_COST_MODEL: CostModel = costModelSchema.parse({
  b3FeeRate: "0.0003",
  b3OptionFeeRate: "0.00134",
  brokerage: { stockPerOrder: 0, optionPerOrder: 99 },
  optionSlippageRate: "0.001",
  incomeTaxRate: "0.15",
  monthlyStockSalesExemption: 20_000_00,
});
