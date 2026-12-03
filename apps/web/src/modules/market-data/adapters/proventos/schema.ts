import { z } from "zod";

// One row per announced cash event (docs/adr/0091): `rate` is B3's own
// Brazilian number format, `paymentDate` empty when announced without one
// yet, every date dd/mm/yyyy. Unknown fields (`relatedTo`, `remarks`,
// `assetIssued`) are never read; `isinCode` is the one B3 publishes
// alongside `assetIssued` and is what the ISIN decode rule reads.
export const cashDividendRowSchema = z.object({
  isinCode: z.string(),
  label: z.string(),
  rate: z.string(),
  lastDatePrior: z.string(),
  paymentDate: z.string(),
  approvedOn: z.string(),
});
export type CashDividendRow = z.infer<typeof cashDividendRowSchema>;

// `GetListedSupplementCompany` answers an array of one company (docs/adr/0091): an unknown
// issuer code still answers 200 with that one company's `cashDividends` empty, never a 404 or an
// empty array, so this schema reads it as a known-empty answer, not a provider error.
export const listedCompanySchema = z.object({
  code: z.string().optional(),
  cashDividends: z.array(cashDividendRowSchema).optional().default([]),
});
export type ListedCompany = z.infer<typeof listedCompanySchema>;

export const listedSupplementCompanyResponseSchema = z.array(listedCompanySchema);
export type ListedSupplementCompanyResponse = z.infer<typeof listedSupplementCompanyResponseSchema>;

export const cashDistributionKindValues = ["dividend", "jcp", "income"] as const;
export type CashDistributionKind = (typeof cashDistributionKindValues)[number];

export const cashDividendLabelToKind: Record<string, CashDistributionKind> = {
  DIVIDENDO: "dividend",
  "JRS CAP PROPRIO": "jcp",
  RENDIMENTO: "income",
};
