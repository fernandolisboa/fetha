"use client";

import { useActionState } from "react";

import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { ConsentCheckbox } from "./consent-checkbox";
import { initialActionState } from "../action-state";
import { acceptTermsAction } from "../actions";
import { t } from "../strings";

export function AcceptTermsForm({ showNameField }: { showNameField: boolean }) {
  const [state, formAction, isPending] = useActionState(acceptTermsAction, initialActionState);
  const labels = t.acceptTerms;

  return (
    <form action={formAction} className="flex flex-col gap-4">
      {state.status === "error" ? <ErrorNotice>{state.message}</ErrorNotice> : null}

      {showNameField ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="name">{labels.nameLabel}</Label>
          {/* Left empty on purpose: the name on file at this state is the
              unproven registrant's, not the mailbox owner's (docs/adr/0036). */}
          <Input id="name" name="name" autoComplete="name" required />
        </div>
      ) : null}

      <ConsentCheckbox
        name="termsAccepted"
        label={labels.termsLabel}
        href="/termos"
        linkText={t.terms.title}
      />

      <ConsentCheckbox
        name="privacyAccepted"
        label={labels.privacyLabel}
        href="/privacidade"
        linkText={t.privacy.title}
      />

      <Button type="submit" disabled={isPending}>
        {labels.submit}
      </Button>
    </form>
  );
}
