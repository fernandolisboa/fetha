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
import { signInMagicLinkAction } from "../actions";
import { RETURN_PATH_PARAM, signInHref } from "../return-path";
import { t } from "../strings";

export function MagicLinkForm({ returnPath }: { returnPath?: string }) {
  const [state, formAction, isPending] = useActionState(signInMagicLinkAction, initialActionState);
  const { formRef, fieldErrors, values } = useRefusedForm(state);

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-4">
      {state.status === "error" ? <ErrorNotice>{state.message}</ErrorNotice> : null}

      {returnPath ? <input type="hidden" name={RETURN_PATH_PARAM} value={returnPath} /> : null}

      <AuthField
        id="magic-link-email"
        name="email"
        label={t.magicLink.emailLabel}
        type="email"
        autoComplete="email"
        defaultValue={values.email}
        error={fieldErrors.email}
        required
      />

      <Button type="submit" disabled={isPending}>
        {t.magicLink.submit}
      </Button>

      <p className="text-muted-foreground text-sm">
        <Link
          href={signInHref(returnPath)}
          className={cn(standaloneLink, "text-foreground underline")}
        >
          {t.shared.signInWithPasswordLink}
        </Link>
      </p>
    </form>
  );
}
