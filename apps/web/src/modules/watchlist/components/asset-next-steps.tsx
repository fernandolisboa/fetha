import Link from "next/link";

import { standaloneLink } from "@/components/text-link";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { t } from "../strings";
import { AddToWatchlistButton } from "./add-to-watchlist-button";

const strings = t.nextSteps;

export function AssetNextSteps({
  ticker,
  onWatchlist,
  hasActiveStrategy,
  isIndex = false,
}: {
  ticker: string;
  onWatchlist: boolean;
  hasActiveStrategy: boolean;
  isIndex?: boolean;
}) {
  const strategySentence = !hasActiveStrategy
    ? strings.strategy.none
    : onWatchlist
      ? strings.strategy.active
      : strings.strategy.notWatched;

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[13px]">
        {onWatchlist ? strings.follow.onWatchlist : strings.follow.notOnWatchlist}
      </p>
      {!onWatchlist && <AddToWatchlistButton ticker={ticker} variant="outline" />}
      {isIndex ? (
        <Link
          href={`/carteira/nova-operacao?ticker=${encodeURIComponent(ticker)}`}
          className={cn(buttonVariants({ variant: "outline", size: "sm" }), "w-fit")}
        >
          {strings.openBuilder}
        </Link>
      ) : (
        <div className="border-line-soft flex flex-col gap-2 border-t pt-3">
          <p className="text-muted-foreground text-[13px]">{strategySentence}</p>
          <Link
            href="/estrategias"
            className={cn(standaloneLink, "text-primary w-fit text-[13px]")}
          >
            {strings.strategy.action}
          </Link>
        </div>
      )}
    </div>
  );
}
