"use client";

import { Button } from "@/components/ui/button";
import { isExchangeRatePair, isMarketIndex, marketDataT } from "@/modules/market-data/client";

import { t } from "../strings";
import type { ChatSubject } from "../types";

function suggestionsFor({ kind, ticker }: ChatSubject): string[] {
  if (kind === "exchange_rate" && isExchangeRatePair(ticker)) {
    const currency = marketDataT.exchangeRate.pairLabel[ticker].toLocaleLowerCase("pt-BR");
    return t.suggestions.exchange_rate(currency);
  }
  if (kind !== "asset") return t.suggestions[kind](ticker);
  return isMarketIndex(ticker) ? t.suggestions.index(ticker) : t.suggestions.asset(ticker);
}

function disclaimerFor({ kind }: ChatSubject): string {
  switch (kind) {
    case "asset":
    case "option":
      return t.disclaimer;
    case "exchange_rate":
      return t.exchangeRateDisclaimer;
    case "held_operation":
    case "contemplated_operation":
    case "suggestion":
    case "draft_operation":
      return t.operationDisclaimer;
  }
}

export function ChatEmptyState({
  subject,
  onPick,
}: {
  subject: ChatSubject;
  onPick: (question: string) => void;
}) {
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-[11px] tracking-[0.06em] uppercase">
        {t.suggestionsTitle}
      </p>
      <ul className="flex flex-col gap-1.5">
        {suggestionsFor(subject).map((question) => (
          <li key={question}>
            <Button
              variant="outline"
              className="h-auto min-h-8 w-full justify-start py-1.5 text-left text-[13px] font-normal whitespace-normal max-md:min-h-11"
              onClick={() => {
                onPick(question);
              }}
            >
              {question}
            </Button>
          </li>
        ))}
      </ul>
      <p className="text-muted-foreground text-xs text-pretty">{disclaimerFor(subject)}</p>
    </div>
  );
}
