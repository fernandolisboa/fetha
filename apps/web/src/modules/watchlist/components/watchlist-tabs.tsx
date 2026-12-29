"use client";

import { useRouter } from "next/navigation";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";

import { watchlistTabHref, watchlistTabs, type WatchlistTab } from "../tab-links";
import { t } from "../strings";

function isTab(value: unknown): value is WatchlistTab {
  return (watchlistTabs as readonly string[]).includes(value as string);
}

// The four tabs fit one row at 360px.
const narrow = "max-[389px]:px-0.5 max-[389px]:text-[13px]";

export function WatchlistTabs({ tab }: { tab: WatchlistTab }) {
  const router = useRouter();

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        router.push(watchlistTabHref(isTab(value) ? value : "watchlist"));
      }}
    >
      <div className="pb-1.5">
        <TabsList variant="line" className="max-[389px]:gap-x-0">
          <TabsTrigger value="watchlist" className={narrow}>
            {t.tabs.watchlist}
          </TabsTrigger>
          <TabsTrigger value="radar" className={narrow}>
            {t.tabs.radar}
          </TabsTrigger>
          <TabsTrigger value="fundamentals" className={narrow}>
            {t.tabs.fundamentals}
          </TabsTrigger>
          <TabsTrigger value="relativeStrength" className={narrow}>
            {t.tabs.relativeStrength}
          </TabsTrigger>
        </TabsList>
      </div>
    </Tabs>
  );
}
