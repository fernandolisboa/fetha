import { centavosSchema, type Centavos } from "@fetha/contracts";
import { z } from "zod";

export const rankingOrders = ["magic", "valor", "qualidade"] as const;
export type RankingOrder = (typeof rankingOrders)[number];

export const rankingTops = ["20", "30", "50", "todas"] as const;
export type RankingTop = (typeof rankingTops)[number];

// Reais per day; the engine reads the floor in centavos.
export const liquidityFloors = ["0", "500000", "1000000", "3000000", "10000000"] as const;
export type LiquidityFloor = (typeof liquidityFloors)[number];

export interface RankingSettings {
  order: RankingOrder;
  top: RankingTop;
  liquidity: LiquidityFloor;
  includeUtilities: boolean;
}

export const defaultRankingSettings: RankingSettings = {
  order: "magic",
  top: "30",
  liquidity: "1000000",
  includeUtilities: false,
};

const rankingParamsSchema = z.object({
  ordem: z.enum(rankingOrders).catch(defaultRankingSettings.order),
  top: z.enum(rankingTops).catch(defaultRankingSettings.top),
  liquidez: z.enum(liquidityFloors).catch(defaultRankingSettings.liquidity),
  utilidades: z.literal("incluir").optional().catch(undefined),
});

export type RankingSearchParams = Record<string, string | string[] | undefined>;

export function rankingSettingsFrom(params: RankingSearchParams): RankingSettings {
  const parsed = rankingParamsSchema.parse({
    ordem: params.ordem,
    top: params.top,
    liquidez: params.liquidez,
    utilidades: params.utilidades,
  });
  return {
    order: parsed.ordem,
    top: parsed.top,
    liquidity: parsed.liquidez,
    includeUtilities: parsed.utilidades === "incluir",
  };
}

// Defaults stay out of the URL, so the plain tab link and a link to the default view are one.
export function rankingHref(settings: RankingSettings): string {
  const params = new URLSearchParams({ aba: "fundamentos" });
  if (settings.order !== defaultRankingSettings.order) params.set("ordem", settings.order);
  if (settings.top !== defaultRankingSettings.top) params.set("top", settings.top);
  if (settings.liquidity !== defaultRankingSettings.liquidity) {
    params.set("liquidez", settings.liquidity);
  }
  if (settings.includeUtilities) params.set("utilidades", "incluir");
  return `/?${params.toString()}`;
}

export function minAverageDailyTradedValue(liquidity: LiquidityFloor): Centavos {
  return centavosSchema.parse(Number(liquidity) * 100);
}

export function topLimit(top: RankingTop): number | null {
  return top === "todas" ? null : Number(top);
}
