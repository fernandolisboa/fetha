import { Decimal } from "decimal.js";
import Link from "next/link";
import type { ReactNode } from "react";
import type { DecimalString } from "@fetha/contracts";

import { buttonVariants } from "@/components/ui/button";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPriceBRL } from "@/lib/format/brl";
import { modelDisplayName } from "@/modules/ai-models/client";
import { isExchangeRatePair, isMarketIndex } from "@/modules/market-data/client";

import { t } from "../strings";
import type {
  ChatAssumedPrice,
  ChatExchangeState,
  ChatReadLabel,
  ChatReadSession,
  ChatWebSource,
} from "../types";
import { WebSourceLink } from "./web-source-link";

function readsText(reads: ChatReadLabel[]): string {
  return [...new Set(reads.map(({ tool, ticker }) => t.reads[tool](ticker)))].join(", ");
}

function sessionsText(sessions: ChatReadSession[]): string | null {
  const [first] = sessions;
  if (!first) return null;
  // A PTAX is not a trading session, so a pair's date never shares a line with a ticker's.
  const pairs = sessions.filter(({ ticker }) => isExchangeRatePair(ticker)).length;
  if (
    (pairs === 0 || pairs === sessions.length) &&
    sessions.every(({ session }) => session === first.session)
  ) {
    const date = formatSessionDate(first.session);
    return pairs === 0 ? t.session(date) : t.ptaxDate(date);
  }
  return [
    ...new Set(
      sessions.map(({ ticker, session }) => {
        const line = isExchangeRatePair(ticker) ? t.pairPtaxDate : t.tickerSession;
        return line(ticker, formatSessionDate(session));
      }),
    ),
  ].join(" · ");
}

export function SearchedLine({ queries, className }: { queries: string[]; className?: string }) {
  if (queries.length === 0) return null;
  return (
    <p className={className}>
      {t.web.searched(queries.map((query) => t.web.quoted(query)).join(", "))}
    </p>
  );
}

function WebSearched({ queries, sources }: { queries: string[]; sources: ChatWebSource[] }) {
  return (
    <>
      <SearchedLine queries={queries} />
      {sources.length > 0 ? (
        <div className="mt-2">
          <p>{t.web.sources}</p>
          <ul className="divide-line-soft flex flex-col divide-y">
            {sources.map((source) => (
              <li key={source.id} className="flex flex-wrap items-baseline gap-x-1.5 py-1">
                {source.title !== source.site ? (
                  <span className="min-w-0 wrap-anywhere">{source.title}</span>
                ) : null}
                <WebSourceLink
                  source={source}
                  label={source.site}
                  className="inline-flex min-h-8 items-center max-md:min-h-11"
                />
              </li>
            ))}
          </ul>
        </div>
      ) : queries.length > 0 ? (
        <p>{t.web.unused}</p>
      ) : null}
    </>
  );
}

// A typed price may carry up to four decimals, which rounding to centavos would rewrite. An
// index level is in points, as in the facts. Non-breaking, so a figure never leaves its unit.
function priceText(ticker: string, price: DecimalString): string {
  if (isMarketIndex(ticker)) return t.points(formatDecimal(price)).replaceAll(" ", "\u00a0");
  const value = new Decimal(price);
  const reais =
    value.decimalPlaces() <= 2
      ? formatPriceBRL(price)
      : `R$ ${value.toFixed(Math.min(value.decimalPlaces(), 4)).replace(".", ",")}`;
  return reais.replaceAll(" ", "\u00a0");
}

function assumedText(prices: ChatAssumedPrice[]): string {
  return prices
    .map(({ ticker, price, close }) =>
      t.assumedPrice(
        ticker,
        priceText(ticker, price),
        close
          ? t.closeOf(formatSessionDate(close.session), priceText(ticker, close.price))
          : t.noClose,
      ),
    )
    .join("; ");
}

export function AnswerFooter({
  state,
  decision = null,
}: {
  state: Extract<ChatExchangeState, { status: "answered" }>;
  decision?: ReactNode;
}) {
  const typed = state.assumedPrices.filter((price) => price.origin === "typed");
  const estimated = state.assumedPrices.filter((price) => price.origin === "estimated");
  const assumed = new Set(state.assumedPrices.map(({ ticker }) => ticker));
  const sessions = sessionsText(state.sessions.filter(({ ticker }) => !assumed.has(ticker)));
  return (
    <>
      <footer className="border-line-soft text-muted-foreground flex w-full flex-col gap-0.5 border-t pt-2 text-xs">
        {typed.length > 0 ? (
          <p className="tabular-nums">{t.typedPrices(typed.length, assumedText(typed))}</p>
        ) : null}
        {estimated.length > 0 ? (
          <p className="tabular-nums">
            {t.estimatedPrices(estimated.length, assumedText(estimated))}
          </p>
        ) : null}
        {sessions !== null ? <p className="tabular-nums">{sessions}</p> : null}
        {state.reads.length > 0 ? <p>{t.read(readsText(state.reads))}</p> : null}
        <WebSearched queries={state.web.queries} sources={state.web.sources} />
        <p>{t.answeredBy(modelDisplayName(state.model), state.effort)}</p>
      </footer>
      {state.builder !== null || decision ? (
        <div className="flex flex-wrap items-center gap-2 [&>button]:max-md:h-11">
          {state.builder !== null ? (
            <Link
              href={state.builder.href}
              className={buttonVariants({
                variant: "outline",
                className: "h-auto min-h-8 py-1 text-left whitespace-normal max-md:min-h-11",
              })}
            >
              {t.openBuilder(state.builder.structure)}
            </Link>
          ) : null}
          {decision}
        </div>
      ) : null}
    </>
  );
}
