import { cn } from "@/lib/utils";

import type { Quote } from "../price-quote";

const tone = { up: "text-up", down: "text-down", flat: "text-muted-foreground" } as const;

export function QuoteLine({ quote, label }: { quote: Quote; label: string }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-2" data-testid="quote-line">
      <span className="md:studio:text-[18px] font-mono text-[22px] font-semibold tabular-nums">
        {quote.price}
      </span>
      {quote.change && (
        <span className={cn("font-mono text-[13px] tabular-nums", tone[quote.change.direction])}>
          {quote.change.text}
        </span>
      )}
      <span className="text-muted-foreground text-xs">{label}</span>
    </p>
  );
}
