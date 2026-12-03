"use client";

import { useRouter } from "next/navigation";

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { t } from "../strings";

export type WatchlistTab = "watchlist" | "radar" | "fundamentals";

const hrefs: Record<WatchlistTab, string> = {
  watchlist: "/",
  radar: "/?aba=radar",
  fundamentals: "/?aba=fundamentos",
};

function isTab(value: unknown): value is WatchlistTab {
  return value === "watchlist" || value === "radar" || value === "fundamentals";
}

export function WatchlistTabs({ tab }: { tab: WatchlistTab }) {
  const router = useRouter();

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        router.push(isTab(value) ? hrefs[value] : hrefs.watchlist);
      }}
    >
      <TabsList variant="line">
        <TabsTrigger value="watchlist">{t.tabs.watchlist}</TabsTrigger>
        <TabsTrigger value="radar">{t.tabs.radar}</TabsTrigger>
        <TabsTrigger value="fundamentals">{t.tabs.fundamentals}</TabsTrigger>
      </TabsList>
    </Tabs>
  );
}
