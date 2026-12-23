import { z } from "zod";

import { indicatorKinds } from "./indicator-spec";
import { localizedTextSchema } from "./lesson-catalog";

// The analysis techniques Aprender lists, computed by Fetha or not (docs/adr/0081, its addendum
// on the list of analysis techniques).

export const techniqueGroupIds = ["trend", "reversion", "levels", "volatility", "context"] as const;
export const techniqueGroupIdSchema = z.enum(techniqueGroupIds);
export type TechniqueGroupId = z.infer<typeof techniqueGroupIdSchema>;

export const techniqueMarkets = ["stocks", "options", "exchange-rates", "forex"] as const;
export const techniqueMarketSchema = z.enum(techniqueMarkets);
export type TechniqueMarket = z.infer<typeof techniqueMarketSchema>;

const slugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/);

export const techniqueSourceSchema = z.strictObject({
  label: z.string().min(1),
  url: z.url({ protocol: /^https$/ }),
});
export type TechniqueSource = z.infer<typeof techniqueSourceSchema>;

export const techniqueSchema = z
  .strictObject({
    id: slugSchema,
    group: techniqueGroupIdSchema,
    name: localizedTextSchema,
    howItWorks: localizedTextSchema,
    coverage: z
      .array(techniqueMarketSchema)
      .refine((markets) => new Set(markets).size === markets.length, {
        error: "coverage markets must be unique",
      }),
    planned: z.boolean(),
    where: localizedTextSchema.optional(),
    evidence: localizedTextSchema,
    sources: z.array(techniqueSourceSchema),
    lessonId: slugSchema.optional(),
    indicators: z.array(z.enum(indicatorKinds)),
    // The engine owns the reading kinds; contracts does not know them.
    chartReadings: z.array(z.string().min(1)),
  })
  .refine((technique) => !technique.planned || technique.coverage.length === 0, {
    error: "a planned technique has no coverage yet",
    path: ["planned"],
  })
  .refine((technique) => technique.coverage.length > 0 === (technique.where !== undefined), {
    error: "a technique says where it is computed exactly when it has coverage",
    path: ["where"],
  })
  .refine(
    (technique) =>
      technique.coverage.length > 0 ||
      (technique.indicators.length === 0 && technique.chartReadings.length === 0),
    { error: "a technique with no coverage claims no indicator or reading", path: ["coverage"] },
  );
export type Technique = z.infer<typeof techniqueSchema>;

export const techniqueGroupEntrySchema = z.strictObject({
  id: techniqueGroupIdSchema,
  title: localizedTextSchema,
});
export type TechniqueGroupEntry = z.infer<typeof techniqueGroupEntrySchema>;

const uniqueIds = (entries: readonly { id: string }[]): boolean =>
  new Set(entries.map((entry) => entry.id)).size === entries.length;

export const techniqueCatalogSchema = z
  .strictObject({
    groups: z.array(techniqueGroupEntrySchema).min(1),
    techniques: z.array(techniqueSchema).min(1),
  })
  .refine((catalog) => uniqueIds(catalog.groups), {
    error: "group ids must be unique",
    path: ["groups"],
  })
  .refine((catalog) => uniqueIds(catalog.techniques), {
    error: "technique ids must be unique",
    path: ["techniques"],
  })
  .refine(
    (catalog) => {
      const groups = new Set(catalog.groups.map((group) => group.id));
      return catalog.techniques.every((technique) => groups.has(technique.group));
    },
    { error: "every technique's group must be listed in groups", path: ["techniques"] },
  )
  .refine(
    (catalog) => {
      const used = new Set(catalog.techniques.map((technique) => technique.group));
      return catalog.groups.every((group) => used.has(group.id));
    },
    { error: "every group needs at least one technique", path: ["groups"] },
  );
export type TechniqueCatalog = z.infer<typeof techniqueCatalogSchema>;

export type TechniqueState = "computed" | "planned" | "not_computed";

export function techniqueState(technique: Technique): TechniqueState {
  if (technique.coverage.length > 0) return "computed";
  return technique.planned ? "planned" : "not_computed";
}
