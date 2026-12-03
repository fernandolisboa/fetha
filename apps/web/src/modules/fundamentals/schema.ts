import { date, jsonb, pgTable, text, timestamp } from "drizzle-orm/pg-core";

// The nightly fundamentals snapshot (docs/adr/0087): one row per company,
// the engine's reading at `session`'s close, replaced whole each night.
// Shared reference data, read-only to users.
export const companyFundamentals = pgTable("company_fundamentals", {
  cnpj: text("cnpj").primaryKey(),
  session: date("session", { mode: "string" }).notNull(),
  companyName: text("company_name").notNull(),
  tickers: text("tickers").array().notNull(),
  reading: jsonb("reading").notNull(),
  documentUrl: text("document_url"),
  computedAt: timestamp("computed_at", { withTimezone: true }).notNull().defaultNow(),
});
