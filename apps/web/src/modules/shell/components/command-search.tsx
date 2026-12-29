"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";

import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandLoading,
  CommandStatus,
} from "@/components/ui/command";
import { deriveSearchMessage, deriveSearchStatusText } from "@/lib/search-status";
import { exchangeRateHref, marketDataT, matchExchangeRates } from "@/modules/market-data/client";

import {
  instrumentHref,
  matchForexModule,
  mergeSearchOutcomes,
  optionSeriesHref,
  optionSeriesSummary,
  strategyHref,
  type InstrumentSearchHit,
  type OptionSeriesSearchHit,
  type SearchSources,
  type StrategySearchHit,
} from "../search";
import { t } from "../strings";

const SEARCH_DEBOUNCE_MS = 200;

type SearchOutcome =
  | {
      query: string;
      kind: "ok";
      instruments: InstrumentSearchHit[];
      optionSeries: OptionSeriesSearchHit[];
      strategies: StrategySearchHit[];
      throttled: boolean;
    }
  | { query: string; kind: "rate_limited" }
  | { query: string; kind: "failed" };

export function CommandSearch({
  search,
  forexPairs,
}: {
  search: SearchSources;
  forexPairs: readonly string[];
}) {
  const {
    instruments: searchInstruments,
    optionSeries: searchOptionSeries,
    strategies: searchStrategies,
  } = search;
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [outcome, setOutcome] = useState<SearchOutcome | null>(null);

  const trimmedQuery = query.trim();

  useEffect(() => {
    if (!open || trimmedQuery.length === 0) {
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      Promise.all([
        searchInstruments({ query: trimmedQuery }),
        searchOptionSeries({ query: trimmedQuery }),
        searchStrategies({ query: trimmedQuery }),
      ])
        .then(([instruments, optionSeries, strategies]) => {
          if (cancelled) {
            return;
          }
          const merged = mergeSearchOutcomes({ instruments, optionSeries, strategies });
          setOutcome(
            merged.kind === "rate_limited"
              ? { query: trimmedQuery, kind: "rate_limited" }
              : { query: trimmedQuery, ...merged },
          );
        })
        .catch(() => {
          if (!cancelled) {
            setOutcome({ query: trimmedQuery, kind: "failed" });
          }
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, trimmedQuery, searchInstruments, searchOptionSeries, searchStrategies]);

  const closeAndReset = useCallback(() => {
    setOpen(false);
    setQuery("");
    setOutcome(null);
  }, []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // Caps Lock turns the key into "K"; Ctrl+Shift+K stays the browser's.
      if ((event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (open) {
          closeAndReset();
        } else {
          setOpen(true);
        }
      }
    }
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, closeAndReset]);

  // Scoped to the query it answers, the same guard the watchlist combobox
  // uses (#74): a query that changed or was cleared while a search was in
  // flight never shows a superseded query's results, so a fast Enter
  // cannot navigate to a result the current query never matched.
  const currentOutcome = open && outcome?.query === trimmedQuery ? outcome : null;
  const pending = trimmedQuery.length > 0 && currentOutcome === null;
  const instrumentResults =
    trimmedQuery.length > 0 && currentOutcome?.kind === "ok" ? currentOutcome.instruments : [];
  const optionSeriesResults =
    trimmedQuery.length > 0 && currentOutcome?.kind === "ok" ? currentOutcome.optionSeries : [];
  const strategyResults =
    trimmedQuery.length > 0 && currentOutcome?.kind === "ok" ? currentOutcome.strategies : [];
  // Pure and local (#305), unlike the three above: no server action, no
  // debounce, no "in flight" state of its own, so it is never gated on
  // `pending`/`searchFailed`/`rateLimited` the way the async ones are.
  const exchangeRateResults = matchExchangeRates(trimmedQuery);
  const moduleResults = matchForexModule(trimmedQuery, forexPairs);
  const searchFailed = trimmedQuery.length > 0 && currentOutcome?.kind === "failed";
  const hasServerResults =
    instrumentResults.length > 0 || optionSeriesResults.length > 0 || strategyResults.length > 0;
  const hasResults = hasServerResults || exchangeRateResults.length > 0 || moduleResults.length > 0;
  const rateLimited =
    trimmedQuery.length > 0 &&
    (currentOutcome?.kind === "rate_limited" ||
      (currentOutcome?.kind === "ok" && currentOutcome.throttled && !hasServerResults));

  const message = deriveSearchMessage(
    { pending, rateLimited, searchFailed },
    {
      searching: t.search.searching,
      rateLimited: t.search.rateLimited,
      searchError: t.search.searchError,
      empty: t.search.empty,
    },
  );
  // A local exchange-rate hit must not silence the server search's own
  // state: "Buscando…" while it is in flight, and the rate-limit or failure
  // notice once it answers, are still announced next to a Câmbio row.
  const serverSearchUnsettled = pending || rateLimited || searchFailed;
  const statusText = deriveSearchStatusText(message, {
    trimmedQueryLength: trimmedQuery.length,
    hasResults: !serverSearchUnsettled && hasResults,
  });

  function navigate(href: string) {
    router.push(href);
    closeAndReset();
  }

  const showResults = !pending && !searchFailed && !rateLimited;

  return (
    <>
      <button
        type="button"
        data-tour="command-search"
        onClick={() => {
          setOpen(true);
        }}
        aria-label={t.search.placeholder}
        className="border-border bg-background text-muted-foreground touch:h-11 flex size-11 shrink-0 items-center justify-center gap-2 rounded-[var(--radius)] border px-0 text-[13px] md:h-8 md:w-[360px] md:min-w-0 md:shrink md:justify-start md:px-2.5"
      >
        <Search className="size-3.5" aria-hidden />
        <span className="hidden min-w-0 truncate md:inline">{t.search.placeholder}</span>
        <span className="text-faint ml-auto hidden font-mono text-[11px] md:inline">
          {t.search.shortcut}
        </span>
      </button>
      <CommandDialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (nextOpen) {
            setOpen(true);
          } else {
            closeAndReset();
          }
        }}
        title={t.search.placeholder}
        shouldFilter={false}
      >
        <CommandInput placeholder={t.search.placeholder} value={query} onValueChange={setQuery} />
        <CommandStatus>{statusText}</CommandStatus>
        <CommandList>
          {trimmedQuery.length > 0 &&
            (pending ? (
              <CommandLoading label={message}>{message}</CommandLoading>
            ) : rateLimited || searchFailed ? (
              // Not CommandEmpty: cmdk hides it as soon as any item (a
              // Câmbio row) is mounted, which would hide this notice too.
              <p className="py-6 text-center text-sm">{message}</p>
            ) : (
              <CommandEmpty>{message}</CommandEmpty>
            ))}
          {exchangeRateResults.length > 0 && (
            <CommandGroup heading={t.search.groups.exchangeRates}>
              {exchangeRateResults.map((result) => (
                <CommandItem
                  key={result.pair}
                  value={`exchange-rate:${result.pair}`}
                  onSelect={() => {
                    navigate(exchangeRateHref(result.pair));
                  }}
                >
                  <span className="font-mono uppercase">{result.pair}</span>
                  <span className="text-muted-foreground ml-auto min-w-0 truncate font-mono text-[12px]">
                    {marketDataT.exchangeRate.pairLabel[result.pair]}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {moduleResults.length > 0 && (
            <CommandGroup heading={t.search.groups.modules}>
              {moduleResults.map((result) => (
                <CommandItem
                  key={result.href}
                  value={`module:${result.href}`}
                  onSelect={() => {
                    navigate(result.href);
                  }}
                >
                  <span>{t.destinations.forex}</span>
                  <span className="text-muted-foreground ml-auto min-w-0 truncate text-[12px]">
                    {t.search.forexModule}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {showResults && instrumentResults.length > 0 && (
            <CommandGroup heading={t.search.groups.instruments}>
              {instrumentResults.map((result) => (
                <CommandItem
                  key={result.ticker}
                  value={`instrument:${result.ticker}`}
                  onSelect={() => {
                    navigate(instrumentHref(result.ticker));
                  }}
                >
                  <span className="font-mono uppercase">{result.ticker}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {showResults && strategyResults.length > 0 && (
            <CommandGroup heading={t.search.groups.strategies}>
              {strategyResults.map((result) => (
                <CommandItem
                  key={result.id}
                  value={`strategy:${result.id}`}
                  onSelect={() => {
                    navigate(strategyHref(result.id));
                  }}
                >
                  {result.name}
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {showResults && optionSeriesResults.length > 0 && (
            <CommandGroup heading={t.search.groups.optionSeries}>
              {optionSeriesResults.map((result) => (
                <CommandItem
                  key={result.ticker}
                  value={`series:${result.ticker}`}
                  onSelect={() => {
                    navigate(optionSeriesHref(result.ticker));
                  }}
                >
                  <span className="font-mono uppercase">{result.ticker}</span>
                  <span className="text-muted-foreground ml-auto min-w-0 truncate font-mono text-[12px] tabular-nums">
                    {optionSeriesSummary(result)}
                  </span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>
    </>
  );
}
