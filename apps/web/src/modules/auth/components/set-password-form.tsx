"use client";

import { useActionState } from "react";

import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";

import { AuthField } from "./auth-field";
import { useRefusedForm } from "./use-refused-form";
import { initialActionState } from "../action-state";
import { setPasswordAction } from "../actions";
import { t } from "../strings";

export function SetPasswordForm() {
  const [state, formAction, isPending] = useActionState(setPasswordAction, initialActionState);
  const { formRef, fieldErrors } = useRefusedForm(state);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-4">
      {state.status === "error" ? <ErrorNotice>{state.message}</ErrorNotice> : null}

      <AuthField
        id="new-password"
        name="newPassword"
        label={t.setPassword.newPasswordLabel}
        type="password"
        autoComplete="new-password"
        minLength={8}
        maxLength={128}
        error={fieldErrors.newPassword}
        required
      />

      <Button type="submit" disabled={isPending}>
        {t.setPassword.submit}
      </Button>
    </form>
  );
}
