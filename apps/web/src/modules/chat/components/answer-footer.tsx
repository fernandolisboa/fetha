import { Decimal } from "decimal.js";
import Link from "next/link";
import type { ReactNode } from "react";
import type { DecimalString } from "@fetha/contracts";

import { buttonVariants } from "@/components/ui/button";
import { formatSessionDate } from "@/lib/format/date-time";
import { formatDecimal } from "@/lib/format/decimal";
import { formatPriceBRL } from "@/lib/format/brl";
import { modelDisplayName } from "@/modules/ai-models/client";
import { isMarketIndex } from "@/modules/market-data/client";

import { t } from "../strings";
import type { ChatAssumedPrice, ChatExchangeState, ChatReadLabel, ChatReadSession } from "../types";

function readsText(reads: ChatReadLabel[]): string {
  return [...new Set(reads.map(({ tool, ticker }) => t.reads[tool](ticker)))].join(", ");
}

function sessionsText(sessions: ChatReadSession[]): string | null {
  const [first] = sessions;
  if (!first) return null;
  if (sessions.every(({ session }) => session === first.session)) {
    return t.session(formatSessionDate(first.session));
  }
  return [
    ...new Set(
      sessions.map(({ ticker, session }) => t.tickerSession(ticker, formatSessionDate(session))),
    ),
  ].join(" · ");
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
        <p>{t.answeredBy(modelDisplayName(state.model))}</p>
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
