"use client";

import Link from "next/link";
import { useActionState } from "react";

import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";

import { ConsentCheckbox } from "./consent-checkbox";
import { AuthField } from "./auth-field";
import { useRefusedForm } from "./use-refused-form";
import { initialActionState } from "../action-state";
import { signUpAction } from "../actions";
import { t } from "../strings";

export function SignUpForm() {
  const [state, formAction, isPending] = useActionState(signUpAction, initialActionState);
  const { formRef, refusals, fieldErrors, values } = useRefusedForm(state);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-4">
      {state.status === "error" ? <ErrorNotice>{state.message}</ErrorNotice> : null}

      <AuthField
        id="name"
        name="name"
        label={t.signUp.nameLabel}
        autoComplete="name"
        defaultValue={values.name}
        error={fieldErrors.name}
        required
      />

      <AuthField
        id="email"
        name="email"
        label={t.signUp.emailLabel}
        type="email"
        autoComplete="email"
        defaultValue={values.email}
        error={fieldErrors.email}
        required
      />

      <ConsentCheckbox
        name="termsAccepted"
        label={t.signUp.termsLabel}
        href="/termos"
        linkText={t.terms.title}
        error={fieldErrors.termsAccepted}
        refusals={refusals}
      />

      <ConsentCheckbox
        name="privacyAccepted"
        label={t.signUp.privacyLabel}
        href="/privacidade"
        linkText={t.privacy.title}
        error={fieldErrors.privacyAccepted}
        refusals={refusals}
      />

      <Button type="submit" disabled={isPending}>
        {t.signUp.submit}
      </Button>

      <p className="text-muted-foreground text-sm">
        {t.signUp.alreadyHaveAccount}{" "}
        <Link href="/entrar" className="text-foreground underline underline-offset-4">
          {t.signUp.signInLink}
        </Link>
      </p>
    </form>
  );
}
