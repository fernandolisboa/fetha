"use client";

import Link from "next/link";
import { useActionState } from "react";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { initialActionState } from "../action-state";
import { requestPasswordResetAction } from "../actions";
import { t } from "../strings";

export function RequestPasswordResetForm() {
  const [state, formAction, isPending] = useActionState(
    requestPasswordResetAction,
    initialActionState,
  );

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {state.status === "error" ? <ErrorNotice>{state.message}</ErrorNotice> : null}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reset-request-email">{t.passwordReset.emailLabel}</Label>
        <Input id="reset-request-email" name="email" type="email" autoComplete="email" required />
      </div>

      <Button type="submit" disabled={isPending}>
        {t.passwordReset.requestSubmit}
      </Button>

      <p className="text-muted-foreground text-sm">
        <Link href="/entrar" className={cn(standaloneLink, "text-foreground underline")}>
          {t.shared.signInWithPasswordLink}
        </Link>
      </p>
    </form>
  );
}
