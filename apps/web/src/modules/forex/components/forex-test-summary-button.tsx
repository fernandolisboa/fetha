"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";

import { forexPairLabel, type ForexPair } from "../forex-types";
import { forexSummaryResponseSchema } from "../forex-summary-response";
import { t } from "../strings";

type ButtonState = { kind: "idle" } | { kind: "loading" } | { kind: "failed" };

// docs/adr/0090 section 10, "Testar em <par>": a pair with no summary yet gets its own button on
// the strategy page, same fixed copy as the summaries loop's own failures (never the engine's
// `message`). Not part of `ForexRefreshProvider`'s queue: the strategy page is reached on its
// own, outside `/forex`'s click loop.
export function ForexTestSummaryButton({
  strategyId,
  pair,
}: {
  strategyId: string;
  pair: ForexPair;
}) {
  const router = useRouter();
  const [state, setState] = useState<ButtonState>({ kind: "idle" });

  const run = useCallback(() => {
    setState({ kind: "loading" });
    fetch("/api/forex/summaries", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ strategyId, pair }),
    })
      .then(async (response) => {
        if (response.status !== 200) {
          setState({ kind: "failed" });
          return;
        }
        const body: unknown = await response.json();
        const parsed = forexSummaryResponseSchema.safeParse(body);
        if (!parsed.success) {
          setState({ kind: "failed" });
          return;
        }
        setState({ kind: "idle" });
        router.refresh();
      })
      .catch(() => {
        setState({ kind: "failed" });
      });
  }, [strategyId, pair, router]);

  return (
    <div className="flex flex-col gap-1">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={run}
        disabled={state.kind === "loading"}
        className="max-md:min-h-11"
      >
        {t.summaries.testButton(forexPairLabel(pair))}
      </Button>
      {state.kind === "failed" ? (
        <p className="text-destructive text-xs">{t.summaries.failed}</p>
      ) : null}
    </div>
  );
}
