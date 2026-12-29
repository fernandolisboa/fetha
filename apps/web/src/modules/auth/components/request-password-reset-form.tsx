"use client";

import Link from "next/link";
import { useActionState } from "react";

import { cn } from "@/lib/utils";
import { standaloneLink } from "@/components/text-link";
import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";

import { AuthField } from "./auth-field";
import { useRefusedForm } from "./use-refused-form";
import { initialActionState } from "../action-state";
import { requestPasswordResetAction } from "../actions";
import { t } from "../strings";

export function RequestPasswordResetForm() {
  const [state, formAction, isPending] = useActionState(
    requestPasswordResetAction,
    initialActionState,
  );
  const { formRef, fieldErrors, values } = useRefusedForm(state);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-4">
      {state.status === "error" ? <ErrorNotice>{state.message}</ErrorNotice> : null}

      <AuthField
        id="reset-request-email"
        name="email"
        label={t.passwordReset.emailLabel}
        type="email"
        autoComplete="email"
        defaultValue={values.email}
        error={fieldErrors.email}
        required
      />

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
