// The client-safe entry point: the tab links, which a client component (the fundamentals
// ranking controls) needs without pulling in the session and Drizzle through the main index.
export { watchlistTabHref, watchlistTabOf, watchlistTabs, type WatchlistTab } from "./tab-links";
