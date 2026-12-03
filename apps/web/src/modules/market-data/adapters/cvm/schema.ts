import { sessionDateSchema, tickerSchema } from "@fetha/contracts";
import { z } from "zod";

import {
  companyFilingCategoryValues,
  companySectorValues,
  shareCountScaleValues,
  statementBasisValues,
  statementChartValues,
  statementFormValues,
} from "../../schema";

export const companyFilingCategorySchema = z.enum(companyFilingCategoryValues);

export const cnpjSchema = z.string().regex(/^\d{14}$/);

// The document link is rendered as an anchor on the asset page, so it is
// pinned to CVM's own RAD host over https: a malformed or tampered file can
// never turn it into a `javascript:` or third-party link (docs/adr/0060).
export const radDocumentUrlSchema = z.url({
  protocol: /^https$/,
  hostname: /^www\.rad\.cvm\.gov\.br$/,
});

export const companyFilingSchema = z.object({
  protocol: z.string().regex(/^[0-9A-Z-]{1,40}$/),
  version: z.number().int().positive(),
  cnpj: cnpjSchema,
  companyName: z.string().min(1).max(200),
  category: companyFilingCategorySchema,
  kind: z.string().min(1).max(500).nullable(),
  subject: z.string().max(10_000),
  deliveredOn: sessionDateSchema,
  documentUrl: radDocumentUrlSchema,
});
export type CompanyFiling = z.infer<typeof companyFilingSchema>;

export const companyTickerSchema = z.object({
  ticker: tickerSchema.regex(/^[A-Z0-9]{4}\d{1,2}$/),
  cnpj: cnpjSchema,
  referenceDate: sessionDateSchema,
});
export type CompanyTicker = z.infer<typeof companyTickerSchema>;

// A company's activity from the FCA's general table (docs/adr/0087).
export const companySectorSchema = z.object({
  cnpj: cnpjSchema,
  activity: z.string().min(1).max(200).nullable(),
  sector: z.enum(companySectorValues),
  referenceDate: sessionDateSchema,
});
export type CompanySectorEntry = z.infer<typeof companySectorSchema>;

export const statementFormSchema = z.enum(statementFormValues);

const decimalStringSchema = z.string().regex(/^-?\d+(\.\d+)?$/);
const shareCountSchema = z.string().regex(/^\d{1,20}$/);

// Balance-sheet entries (BPA, BPP) carry no period start.
export const statementRowSchema = z.object({
  cnpj: cnpjSchema,
  referenceDate: sessionDateSchema,
  version: z.number().int().positive(),
  companyName: z.string().min(1).max(200),
  currency: z.literal("REAL"),
  scale: z.enum(["MIL", "UNIDADE"]),
  order: z.enum(["ÚLTIMO", "PENÚLTIMO"]),
  periodStart: sessionDateSchema.nullable(),
  periodEnd: sessionDateSchema,
  account: z.string().regex(/^\d+(\.\d{2})*$/),
  description: z.string().max(500),
  amount: decimalStringSchema,
});
export type StatementRow = z.infer<typeof statementRowSchema>;

// The index lists every delivered version; the statement entries only the
// newest (docs/adr/0083).
export const statementIndexRowSchema = z.object({
  cnpj: cnpjSchema,
  referenceDate: sessionDateSchema,
  version: z.number().int().positive(),
  companyName: z.string().min(1).max(200),
  deliveredOn: sessionDateSchema,
  documentUrl: radDocumentUrlSchema.nullable(),
});
export type StatementIndexRow = z.infer<typeof statementIndexRowSchema>;

export const capitalRowSchema = z.object({
  cnpj: cnpjSchema,
  referenceDate: sessionDateSchema,
  version: z.number().int().positive(),
  onCapital: shareCountSchema,
  pnCapital: shareCountSchema,
  onTreasury: shareCountSchema,
  pnTreasury: shareCountSchema,
});
export type CapitalRow = z.infer<typeof capitalRowSchema>;

export const companyStatementSchema = z.object({
  cnpj: cnpjSchema,
  form: statementFormSchema,
  periodEnd: sessionDateSchema,
  version: z.number().int().positive(),
  deliveredOn: sessionDateSchema,
  companyName: z.string().min(1).max(200),
  basis: z.enum(statementBasisValues),
  chart: z.enum(statementChartValues),
  fiscalYearStart: sessionDateSchema.nullable(),
  quarterStart: sessionDateSchema.nullable(),
  revenueQuarter: decimalStringSchema.nullable(),
  ebitQuarter: decimalStringSchema.nullable(),
  netIncomeQuarter: decimalStringSchema.nullable(),
  revenueYearToDate: decimalStringSchema.nullable(),
  ebitYearToDate: decimalStringSchema.nullable(),
  netIncomeYearToDate: decimalStringSchema.nullable(),
  totalAssets: decimalStringSchema.nullable(),
  currentAssets: decimalStringSchema.nullable(),
  cash: decimalStringSchema.nullable(),
  shortTermInvestments: decimalStringSchema.nullable(),
  propertyPlantEquipment: decimalStringSchema.nullable(),
  currentLiabilities: decimalStringSchema.nullable(),
  shortTermDebt: decimalStringSchema.nullable(),
  longTermDebt: decimalStringSchema.nullable(),
  equity: decimalStringSchema.nullable(),
  equityMethodIncomeQuarter: decimalStringSchema.nullable(),
  equityMethodIncomeYearToDate: decimalStringSchema.nullable(),
  nonControllingInterest: decimalStringSchema.nullable(),
  longTermReceivables: decimalStringSchema.nullable(),
  longTermInventories: decimalStringSchema.nullable(),
  longTermBiologicalAssets: decimalStringSchema.nullable(),
  investmentProperty: decimalStringSchema.nullable(),
  intangibles: decimalStringSchema.nullable(),
  goodwill: decimalStringSchema.nullable(),
  sharesOn: shareCountSchema.nullable(),
  sharesPn: shareCountSchema.nullable(),
  shareCountScale: z.enum(shareCountScaleValues),
  filedOnCapital: shareCountSchema.nullable(),
  filedPnCapital: shareCountSchema.nullable(),
  filedOnTreasury: shareCountSchema.nullable(),
  filedPnTreasury: shareCountSchema.nullable(),
  documentUrl: radDocumentUrlSchema.nullable(),
});
export type CompanyStatement = z.infer<typeof companyStatementSchema>;
