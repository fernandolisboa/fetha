"use client";

import { useRouter } from "next/navigation";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { t } from "../strings";
import { portfolioHref, portfolioTabs, type PortfolioTab } from "../tab-links";
import type { PortfolioKind } from "../schema";

function isTab(value: unknown): value is PortfolioTab {
  return (portfolioTabs as readonly string[]).includes(value as string);
}

export function PortfolioTabs({
  tab,
  portfolio,
}: {
  tab: PortfolioTab;
  portfolio: { id: string; kind: PortfolioKind };
}) {
  const router = useRouter();

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        router.push(portfolioHref(portfolio, isTab(value) ? value : "positions"));
      }}
    >
      <div className="pb-1.5">
        <TabsList variant="line">
          <TabsTrigger value="positions">{t.tabs.positions}</TabsTrigger>
          <TabsTrigger value="target">{t.tabs.target}</TabsTrigger>
        </TabsList>
      </div>
    </Tabs>
  );
}
