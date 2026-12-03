import { z } from "zod";

import {
  centavosSchema,
  decimalStringSchema,
  instantSchema,
  sessionDateSchema,
  tickerSchema,
} from "./scalars";

// Mirror `@fetha/engine`'s `companySectors`, `statementForms`, `statementBases`,
// `companyFundamentalsStatuses` and `companyFundamentalsFlags` by value (contracts cannot import
// the engine, ADR-0013); the engine's company-fundamentals.contracts.test.ts pins both sides.
export const companySectorSchema = z.enum(["financial", "utility", "other"]);
export type CompanySector = z.infer<typeof companySectorSchema>;

export const statementFormSchema = z.enum(["quarterly", "annual"]);
export type StatementForm = z.infer<typeof statementFormSchema>;

export const statementBasisSchema = z.enum(["consolidated", "individual"]);
export type StatementBasis = z.infer<typeof statementBasisSchema>;

export const companyFundamentalsStatusSchema = z.enum([
  "computed",
  "financial",
  "no_statement",
  "stale_statement",
  "incomplete_statement",
  "no_price",
  "no_share_count",
]);
export type CompanyFundamentalsStatus = z.infer<typeof companyFundamentalsStatusSchema>;

export const companyFundamentalsFlagSchema = z.enum([
  "priced_at_other_class",
  "unlisted_class_estimated",
  "share_count_unconfirmed",
]);
export type CompanyFundamentalsFlag = z.infer<typeof companyFundamentalsFlagSchema>;

// One company of the engine's `CompanyFundamentalsReading`, stored as `jsonb` in the nightly
// snapshot (ADR-0087). `z.object` drops a key a newer engine added rather than rejecting the row.
export const companyFundamentalsSchema = z.object({
  company: z.string().min(1),
  sector: companySectorSchema,
  status: companyFundamentalsStatusSchema,
  ticker: tickerSchema.nullable(),
  statement: z
    .object({
      form: statementFormSchema,
      periodEnd: sessionDateSchema,
      version: z.int(),
      basis: statementBasisSchema,
      asOf: instantSchema,
    })
    .nullable(),
  ebit: centavosSchema.nullable(),
  marketCap: centavosSchema.nullable(),
  enterpriseValue: centavosSchema.nullable(),
  capitalEmployed: centavosSchema.nullable(),
  earningsYield: decimalStringSchema.nullable(),
  returnOnCapital: decimalStringSchema.nullable(),
  evToEbit: decimalStringSchema.nullable(),
  averageDailyTradedValue: centavosSchema,
  flags: z.array(companyFundamentalsFlagSchema),
});
export type CompanyFundamentals = z.infer<typeof companyFundamentalsSchema>;
