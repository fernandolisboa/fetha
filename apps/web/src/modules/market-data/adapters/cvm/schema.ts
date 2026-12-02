import { sessionDateSchema, tickerSchema } from "@fetha/contracts";
import { z } from "zod";

import {
  companyFilingCategoryValues,
  shareCountScaleValues,
  statementBasisValues,
  statementChartValues,
  statementDocumentValues,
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

export const statementDocumentSchema = z.enum(statementDocumentValues);

const decimalStringSchema = z.string().regex(/^-?\d+(\.\d+)?$/);
const shareCountSchema = z.string().regex(/^\d{1,20}$/);

// One line of a BPA, BPP or DRE entry, with the fields this ingestion reads
// (docs/adr/0083). Balance-sheet entries carry no period start.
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

// The document index entry (`<doc>_cia_aberta_<year>.csv`): one row per
// delivered version, with its delivery date and RAD link.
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
  document: statementDocumentSchema,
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
  sharesOn: shareCountSchema.nullable(),
  sharesPn: shareCountSchema.nullable(),
  shareCountScale: z.enum(shareCountScaleValues),
  documentUrl: radDocumentUrlSchema.nullable(),
});
export type CompanyStatement = z.infer<typeof companyStatementSchema>;
