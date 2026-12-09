"use client";

import { startTransition, useState } from "react";
import { useRouter } from "next/navigation";

import { Button } from "@/components/ui/button";

import { ignoreRebalanceProposalAction } from "../actions";
import { t } from "../strings";

export function IgnoreProposalButton({ proposalId }: { proposalId: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        disabled={pending}
        onClick={() => {
          setPending(true);
          setError(null);
          startTransition(() => {
            ignoreRebalanceProposalAction(proposalId)
              .then((result) => {
                setPending(false);
                if (result.status === "ok") router.refresh();
                else setError(t.actions.errors[result.error]);
              })
              .catch(() => {
                setPending(false);
                setError(t.actions.errors.unavailable);
              });
          });
        }}
      >
        {pending ? t.actions.ignoring : t.actions.ignore}
      </Button>
      {error && (
        <span role="alert" className="text-[12px]" style={{ color: "var(--danger)" }}>
          {error}
        </span>
      )}
    </span>
  );
}
