export const watchlistTabs = ["watchlist", "radar", "fundamentals", "relativeStrength"] as const;
export type WatchlistTab = (typeof watchlistTabs)[number];

const abaByTab: Record<WatchlistTab, string | undefined> = {
  watchlist: undefined,
  radar: "radar",
  fundamentals: "fundamentos",
  relativeStrength: "forca-relativa",
};

// The single owner of the `aba=` tab slug: the watchlist tabs, the "Fundamentos" ranking link
// and the page that reads `searchParams` all read or write through these two functions.
export function watchlistTabHref(tab: WatchlistTab): string {
  const aba = abaByTab[tab];
  return aba === undefined ? "/" : `/?aba=${aba}`;
}

export function watchlistTabOf(aba: string | string[] | undefined): WatchlistTab {
  const found = watchlistTabs.find((tab) => abaByTab[tab] === aba);
  return found ?? "watchlist";
}
