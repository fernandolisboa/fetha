"use client";

import { useRouter } from "next/navigation";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { watchlistTabHref, watchlistTabs, type WatchlistTab } from "../tab-links";
import { t } from "../strings";

function isTab(value: unknown): value is WatchlistTab {
  return (watchlistTabs as readonly string[]).includes(value as string);
}

export function WatchlistTabs({ tab }: { tab: WatchlistTab }) {
  const router = useRouter();

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        router.push(watchlistTabHref(isTab(value) ? value : "watchlist"));
      }}
    >
      <div className="overflow-x-auto pb-1.5">
        <TabsList variant="line">
          <TabsTrigger value="watchlist">{t.tabs.watchlist}</TabsTrigger>
          <TabsTrigger value="radar">{t.tabs.radar}</TabsTrigger>
          <TabsTrigger value="fundamentals">{t.tabs.fundamentals}</TabsTrigger>
          <TabsTrigger value="relativeStrength">{t.tabs.relativeStrength}</TabsTrigger>
        </TabsList>
      </div>
    </Tabs>
  );
}
