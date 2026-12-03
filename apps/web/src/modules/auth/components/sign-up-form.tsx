"use client";

import Link from "next/link";
import { useActionState } from "react";

import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { ConsentCheckbox } from "./consent-checkbox";
import { initialActionState } from "../action-state";
import { signUpAction } from "../actions";
import { t } from "../strings";

export function SignUpForm() {
  const [state, formAction, isPending] = useActionState(signUpAction, initialActionState);

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {state.status === "error" ? <ErrorNotice>{state.message}</ErrorNotice> : null}

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="name">{t.signUp.nameLabel}</Label>
        <Input id="name" name="name" autoComplete="name" required />
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email">{t.signUp.emailLabel}</Label>
        <Input id="email" name="email" type="email" autoComplete="email" required />
      </div>

      <ConsentCheckbox
        name="termsAccepted"
        label={t.signUp.termsLabel}
        href="/termos"
        linkText={t.terms.title}
      />

      <ConsentCheckbox
        name="privacyAccepted"
        label={t.signUp.privacyLabel}
        href="/privacidade"
        linkText={t.privacy.title}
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
