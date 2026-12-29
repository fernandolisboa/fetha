"use client";

import { startTransition, useState } from "react";
import Link from "next/link";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { ErrorNotice } from "@/components/error-notice";
import { Switch } from "@/components/ui/switch";
import { Panel } from "@/modules/shell/client";

import { setForexStudySettingsAction } from "../actions";
import { t } from "../strings";

export interface ForexStrategySummary {
  id: string;
  name: string;
  timeframe: "60m" | "240m" | "D1";
  evidence: "documented" | "weak";
}

// `enabled` null is the default: every catalog strategy (docs/adr/0090 section 3).
export function ForexStrategySwitches({
  strategies,
  enabled: initial,
}: {
  strategies: readonly ForexStrategySummary[];
  enabled: readonly string[] | null;
}) {
  const [enabled, setEnabled] = useState<readonly string[]>(
    () => initial ?? strategies.map((strategy) => strategy.id),
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function toggle(id: string, on: boolean) {
    const previous = enabled;
    const next = strategies
      .map((strategy) => strategy.id)
      .filter((candidate) => (candidate === id ? on : previous.includes(candidate)));
    setEnabled(next);
    setError(null);
    setPending(true);
    startTransition(() => {
      setForexStudySettingsAction({ enabledStrategies: next })
        .then((result) => {
          setPending(false);
          if (result.status !== "ok") {
            setEnabled(previous);
            setError(t.strategies.saveError);
          }
        })
        .catch(() => {
          setPending(false);
          setEnabled(previous);
          setError(t.strategies.saveError);
        });
    });
  }

  return (
    <Panel title={t.strategies.title}>
      <ul className="flex flex-col">
        {strategies.map((strategy) => (
          <li
            key={strategy.id}
            className="border-border flex items-center gap-3 border-b py-2 last:border-b-0"
          >
            <Switch
              checked={enabled.includes(strategy.id)}
              disabled={pending}
              aria-label={t.strategies.toggle(strategy.name)}
              onCheckedChange={(on) => {
                toggle(strategy.id, on);
              }}
            />
            <div className="flex min-w-0 flex-col">
              <Link
                href={`/forex/estrategias/${strategy.id}`}
                className={cn(standaloneLink, "text-[13px]")}
              >
                {strategy.name}
              </Link>
              <span className="text-muted-foreground text-[11px]">
                {t.strategyPage.timeframe[strategy.timeframe]} ·{" "}
                {t.strategyPage.evidence[strategy.evidence]}
              </span>
            </div>
          </li>
        ))}
      </ul>
      {error ? <ErrorNotice>{error}</ErrorNotice> : null}
    </Panel>
  );
}
