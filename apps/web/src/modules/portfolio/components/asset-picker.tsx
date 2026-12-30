"use client";

import { useEffect, useState } from "react";
import { ChevronDownIcon } from "lucide-react";
import type { DecimalString, OptionRight } from "@fetha/contracts";

import { Button } from "@/components/ui/button";
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandLoading,
  CommandStatus,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { formatDecimal } from "@/lib/format/decimal";
import { formatSessionDate } from "@/lib/format/date-time";
import { deriveSearchMessage, deriveSearchStatusText } from "@/lib/search-status";

import { t } from "../strings";

const labels = t.backdated;
const SEARCH_DEBOUNCE_MS = 200;

type Outcome<Hit> = { status: "ok"; results: Hit[] } | { status: "error"; error: "rate_limited" };

export interface SeriesHit {
  ticker: string;
  underlying: string;
  right: OptionRight;
  strike: DecimalString;
  expiry: string;
}

// The searches the shell's command palette already uses, passed in by the page: portfolio does
// not import the watchlist or market-data actions itself.
export interface AssetSearch {
  instruments: (input: { query: string }) => Promise<Outcome<{ ticker: string }>>;
  optionSeries: (input: { query: string; session?: string }) => Promise<Outcome<SeriesHit>>;
}

type SearchState =
  | { query: string; kind: "ok"; tickers: string[]; series: SeriesHit[] }
  | { query: string; kind: "rate_limited" | "failed" };

export function AssetPicker({
  id,
  value,
  onChange,
  search,
  session,
}: {
  id: string;
  value: string;
  onChange: (ticker: string) => void;
  search: AssetSearch;
  session: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [state, setState] = useState<SearchState | null>(null);
  const trimmed = query.trim();

  useEffect(() => {
    if (!open || trimmed.length === 0) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      Promise.all([
        search.instruments({ query: trimmed }),
        search.optionSeries({ query: trimmed, ...(session ? { session } : {}) }),
      ])
        .then(([instruments, series]) => {
          if (cancelled) return;
          if (instruments.status === "error" && series.status === "error") {
            setState({ query: trimmed, kind: "rate_limited" });
            return;
          }
          setState({
            query: trimmed,
            kind: "ok",
            tickers:
              instruments.status === "ok" ? instruments.results.map((hit) => hit.ticker) : [],
            series: series.status === "ok" ? series.results : [],
          });
        })
        .catch(() => {
          if (!cancelled) setState({ query: trimmed, kind: "failed" });
        });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, trimmed, search, session]);

  const current = open && state?.query === trimmed ? state : null;
  const pending = trimmed.length > 0 && current === null;
  const tickers = current?.kind === "ok" ? current.tickers : [];
  const series = current?.kind === "ok" ? current.series : [];
  const hasResults = tickers.length + series.length > 0;
  const message = deriveSearchMessage(
    {
      pending,
      rateLimited: current?.kind === "rate_limited",
      searchFailed: current?.kind === "failed",
    },
    {
      searching: labels.searching,
      rateLimited: labels.searchRateLimited,
      searchError: labels.searchError,
      empty: labels.searchEmpty,
    },
  );

  function pick(ticker: string) {
    onChange(ticker);
    setOpen(false);
    setQuery("");
    setState(null);
  }

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) {
          setQuery("");
          setState(null);
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            id={id}
            type="button"
            variant="outline"
            className="w-full justify-between font-normal"
          />
        }
      >
        {value ? (
          <span className="font-mono uppercase">{value}</span>
        ) : (
          <span className="text-muted-foreground">{labels.assetPlaceholder}</span>
        )}
        <ChevronDownIcon aria-hidden className="text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent className="w-(--anchor-width) min-w-64 p-0" align="start">
        <Command label={labels.assetSearch} shouldFilter={false}>
          <CommandInput placeholder={labels.assetSearch} value={query} onValueChange={setQuery} />
          <CommandStatus>
            {deriveSearchStatusText(message, { trimmedQueryLength: trimmed.length, hasResults })}
          </CommandStatus>
          <CommandList label={labels.assetSearch}>
            {trimmed.length > 0 &&
              !hasResults &&
              (pending ? (
                <CommandLoading label={message}>{message}</CommandLoading>
              ) : (
                <CommandEmpty>{message}</CommandEmpty>
              ))}
            {tickers.length > 0 && (
              <CommandGroup heading={labels.stocks}>
                {tickers.map((ticker) => (
                  <CommandItem
                    key={ticker}
                    value={ticker}
                    onSelect={() => {
                      pick(ticker);
                    }}
                  >
                    <span className="font-mono uppercase">{ticker}</span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
            {series.length > 0 && (
              <CommandGroup heading={labels.options}>
                {series.map((hit) => (
                  <CommandItem
                    key={hit.ticker}
                    value={hit.ticker}
                    onSelect={() => {
                      pick(hit.ticker);
                    }}
                  >
                    <span className="flex w-full items-baseline justify-between gap-3">
                      <span className="font-mono uppercase">{hit.ticker}</span>
                      <span className="text-muted-foreground font-mono text-[11px] tabular-nums">
                        {t.dashboard.positions[hit.right]} {formatDecimal(hit.strike)} ·{" "}
                        {formatSessionDate(hit.expiry)}
                      </span>
                    </span>
                  </CommandItem>
                ))}
              </CommandGroup>
            )}
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
