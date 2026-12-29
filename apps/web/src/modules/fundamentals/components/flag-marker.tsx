"use client";

import type { CompanyFundamentalsFlag } from "@fetha/contracts";
import { Info } from "lucide-react";

import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

import { t } from "../strings";

export function FlagMarker({
  ticker,
  flags,
}: {
  ticker: string;
  flags: CompanyFundamentalsFlag[];
}) {
  if (flags.length === 0) return null;
  const explanation = flags.map((flag) => t.flags[flag]).join(" ");
  return (
    <Tooltip>
      <TooltipTrigger
        className="text-warning hover:text-foreground focus-visible:ring-ring/50 touch:size-11 inline-flex size-8 items-center justify-center rounded-sm align-middle outline-none focus-visible:ring-2"
        aria-label={`${t.ranking.flagsLabel(ticker)}: ${explanation}`}
        data-testid="fundamentals-flag"
      >
        <Info aria-hidden className="size-3.5" />
      </TooltipTrigger>
      <TooltipContent className="max-w-sm">{explanation}</TooltipContent>
    </Tooltip>
  );
}
