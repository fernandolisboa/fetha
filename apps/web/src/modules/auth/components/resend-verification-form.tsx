"use client";

import { useActionState } from "react";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";

import { AuthField } from "./auth-field";
import { useRefusedForm } from "./use-refused-form";
import { initialActionState } from "../action-state";
import { resendVerificationAction } from "../actions";
import { t } from "../strings";

export function ResendVerificationForm({ email }: { email?: string }) {
  const [state, formAction, isPending] = useActionState(
    resendVerificationAction,
    initialActionState,
  );
  const { formRef, fieldErrors, values } = useRefusedForm(state);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-3">
      <AuthField
        id="resend-email"
        name="email"
        label={t.signIn.emailLabel}
        type="email"
        autoComplete="email"
        defaultValue={values.email ?? email}
        error={fieldErrors.email}
        required
      />

      {state.status === "error" ? <ErrorNotice>{state.message}</ErrorNotice> : null}

      {state.status === "success" ? (
        <Alert>
          <AlertDescription>{state.message}</AlertDescription>
        </Alert>
      ) : null}

      <Button type="submit" variant="outline" disabled={isPending}>
        {t.verifyEmail.resend}
      </Button>
    </form>
  );
}
