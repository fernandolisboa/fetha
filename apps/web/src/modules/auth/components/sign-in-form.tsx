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
import { signInAction } from "../actions";
import { RETURN_PATH_PARAM, withReturnPath } from "../return-path";
import { t } from "../strings";

export function SignInForm({ returnPath }: { returnPath?: string }) {
  const [state, formAction, isPending] = useActionState(signInAction, initialActionState);
  const { formRef, fieldErrors, values } = useRefusedForm(state);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-4">
      {state.status === "error" ? <ErrorNotice>{state.message}</ErrorNotice> : null}

      {returnPath ? <input type="hidden" name={RETURN_PATH_PARAM} value={returnPath} /> : null}

      <AuthField
        id="email"
        name="email"
        label={t.signIn.emailLabel}
        type="email"
        autoComplete="email"
        defaultValue={values.email}
        error={fieldErrors.email}
        required
      />

      <AuthField
        id="password"
        name="password"
        label={t.signIn.passwordLabel}
        type="password"
        autoComplete="current-password"
        error={fieldErrors.password}
        required
      />

      <Button type="submit" disabled={isPending}>
        {t.signIn.submit}
      </Button>

      <p className="text-muted-foreground text-sm">
        <Link href="/redefinir-senha" className={cn(standaloneLink, "text-foreground underline")}>
          {t.signIn.forgotPasswordLink}
        </Link>
      </p>

      <p className="text-muted-foreground text-sm">
        <Link
          href={withReturnPath("/link-magico", returnPath)}
          className={cn(standaloneLink, "text-foreground underline")}
        >
          {t.signIn.magicLinkLink}
        </Link>
      </p>

      <p className="text-muted-foreground text-sm">
        {t.signIn.noAccount}{" "}
        <Link href="/cadastro" className="text-foreground underline underline-offset-4">
          {t.signIn.signUpLink}
        </Link>
      </p>
    </form>
  );
}
