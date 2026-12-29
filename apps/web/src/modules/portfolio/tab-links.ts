import type { PortfolioKind } from "./schema";

export const portfolioTabs = ["positions", "target"] as const;
export type PortfolioTab = (typeof portfolioTabs)[number];

const abaByTab: Record<PortfolioTab, string | undefined> = {
  positions: undefined,
  target: "alvo",
};

function href(portfolioId: string | null, tab: PortfolioTab): string {
  const query = new URLSearchParams();
  if (portfolioId !== null) query.set("carteira", portfolioId);
  const aba = abaByTab[tab];
  if (aba !== undefined) query.set("aba", aba);
  const search = query.toString();
  return search === "" ? "/carteira" : `/carteira?${search}`;
}

export function portfolioHref(
  option: { id: string; kind: PortfolioKind },
  tab: PortfolioTab = "positions",
): string {
  return href(option.kind === "real" ? null : option.id, tab);
}

export function portfolioTargetHref(portfolioId: string): string {
  return href(portfolioId, "target");
}

export function portfolioTabOf(aba: string | string[] | undefined): PortfolioTab {
  return portfolioTabs.find((tab) => abaByTab[tab] === aba) ?? "positions";
}
