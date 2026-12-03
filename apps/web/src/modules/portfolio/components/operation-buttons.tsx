"use client";

import { startTransition, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";

import {
  confirmAllSettlementsAction,
  groupFillsAction,
  ungroupOperationAction,
  type PortfolioActionResult,
} from "../portfolio-actions";
import { t } from "../strings";

function ActionButton({
  label,
  run,
}: {
  label: string;
  run: () => Promise<PortfolioActionResult>;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={pending}
        onClick={() => {
          setPending(true);
          setError(null);
          startTransition(() => {
            run()
              .then((result) => {
                setPending(false);
                if (result.status === "ok") router.refresh();
                else setError(t.dashboard.errors[result.error]);
              })
              .catch(() => {
                setPending(false);
                setError(t.dashboard.errors.unavailable);
              });
          });
        }}
      >
        {label}
      </Button>
      {error && (
        <span role="alert" className="text-[11px]" style={{ color: "var(--danger)" }}>
          {error}
        </span>
      )}
    </span>
  );
}

export function UngroupButton({
  portfolioId,
  operationId,
}: {
  portfolioId: string;
  operationId: string;
}) {
  return (
    <ActionButton
      label={t.dashboard.operations.ungroup}
      run={() => ungroupOperationAction({ portfolioId, id: operationId })}
    />
  );
}

export function GroupExpiredButton({
  portfolioId,
  fillIds,
}: {
  portfolioId: string;
  fillIds: string[];
}) {
  return (
    <ActionButton
      label={t.dashboard.settlements.group}
      run={() => groupFillsAction({ portfolioId, fillIds, operationId: null })}
    />
  );
}

// "Confirmar tudo" (docs/adr/0085 "Settlement"): only ever rendered for a paper portfolio.
export function SettleAllButton({ portfolioId }: { portfolioId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  return (
    <span className="inline-flex flex-col items-start gap-1">
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={pending}
        onClick={() => {
          setPending(true);
          setMessage(null);
          startTransition(() => {
            confirmAllSettlementsAction({ portfolioId })
              .then((result) => {
                setPending(false);
                if (result.status === "ok") {
                  setMessage({
                    text: t.portfolios.settleAllResult(result.settled, result.failed),
                    error: result.failed > 0,
                  });
                  router.refresh();
                } else {
                  setMessage({ text: t.dashboard.errors[result.error], error: true });
                }
              })
              .catch(() => {
                setPending(false);
                setMessage({ text: t.dashboard.errors.unavailable, error: true });
              });
          });
        }}
      >
        {t.portfolios.settleAll}
      </Button>
      {message && (
        <span
          role={message.error ? "alert" : "status"}
          className="text-[11px]"
          style={{ color: message.error ? "var(--warning)" : undefined }}
        >
          {message.text}
        </span>
      )}
    </span>
  );
}
