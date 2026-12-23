import Link from "next/link";
import type { DecimalString, SessionDate, Ticker } from "@fetha/contracts";

import { Skeleton } from "@/components/ui/skeleton";
import { getDb } from "@/db/client";
import { formatPriceBRL, keepCurrencyTogether } from "@/lib/format/brl";
import { formatSessionDate } from "@/lib/format/date-time";

import { loadClosingChain, openingExpiry } from "../closing-chain";
import { t } from "../strings";
import { ClosingChainLadder } from "./closing-chain-ladder";

const labels = t.closingChain;

export async function ClosingChainPanel({
  ticker,
  lastClose,
  minSessionsAhead,
}: {
  ticker: Ticker;
  lastClose: { session: SessionDate; close: DecimalString };
  minSessionsAhead: number;
}) {
  const chain = await loadClosingChain(getDb(), ticker, lastClose);
  const session = formatSessionDate(lastClose.session);
  const behind = chain.registryBehindSince;
  if (!chain.listed && !behind) {
    return <p className="text-muted-foreground text-[13px]">{labels.notListed(ticker)}</p>;
  }
  const opening = openingExpiry(chain.expiries, minSessionsAhead);
  return (
    <div className="flex flex-col gap-3 text-[13px]">
      {opening ? (
        <>
          <p className="text-muted-foreground">
            {keepCurrencyTogether(
              labels.subtitle(ticker, formatPriceBRL(lastClose.close), session),
            )}
          </p>
          <ClosingChainLadder
            expiries={chain.expiries}
            opening={opening}
            session={lastClose.session}
            dash={behind ? labels.noTradeOrUnlisted : labels.noTrade}
          />
        </>
      ) : (
        <p className="text-muted-foreground">
          {chain.listed ? labels.noTrades(ticker, session) : labels.notOnList(ticker)}
        </p>
      )}
      {behind && (
        <p className="text-muted-foreground text-xs">
          {t.optionRegistryBehind(formatSessionDate(behind))}
        </p>
      )}
      <Link
        href={`/carteira/nova-operacao?ticker=${encodeURIComponent(ticker)}`}
        className="text-primary inline-flex min-h-8 items-center self-start underline-offset-4 hover:underline max-md:min-h-11"
      >
        {labels.fullList}
      </Link>
    </div>
  );
}

export function ClosingChainSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-3">
      <Skeleton className="h-10 w-full" />
      <Skeleton className="h-8 w-3/4" />
      <Skeleton className="h-80 w-full" />
    </div>
  );
}
