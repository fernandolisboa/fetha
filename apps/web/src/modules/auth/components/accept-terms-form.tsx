"use client";

import { useActionState } from "react";

import { ErrorNotice } from "@/components/error-notice";
import { Button } from "@/components/ui/button";

import { ConsentCheckbox } from "./consent-checkbox";
import { AuthField } from "./auth-field";
import { useRefusedForm } from "./use-refused-form";
import { initialActionState } from "../action-state";
import { acceptTermsAction } from "../actions";
import { RETURN_PATH_PARAM } from "../return-path";
import { t } from "../strings";

export function AcceptTermsForm({
  showNameField,
  returnPath,
}: {
  showNameField: boolean;
  returnPath?: string;
}) {
  const [state, formAction, isPending] = useActionState(acceptTermsAction, initialActionState);
  const { formRef, refusals, fieldErrors, values } = useRefusedForm(state);
  const labels = t.acceptTerms;

  return (
    <form ref={formRef} action={formAction} className="flex flex-col gap-4">
      {state.status === "error" ? <ErrorNotice>{state.message}</ErrorNotice> : null}

      {returnPath ? <input type="hidden" name={RETURN_PATH_PARAM} value={returnPath} /> : null}

      {showNameField ? (
        // Left empty on purpose: the name on file at this state is the
        // unproven registrant's, not the mailbox owner's (docs/adr/0036).
        <AuthField
          id="name"
          name="name"
          label={labels.nameLabel}
          autoComplete="name"
          defaultValue={values.name}
          error={fieldErrors.name}
          required
        />
      ) : null}

      <ConsentCheckbox
        name="termsAccepted"
        label={labels.termsLabel}
        href="/termos"
        linkText={t.terms.title}
        error={fieldErrors.termsAccepted}
        refusals={refusals}
      />

      <ConsentCheckbox
        name="privacyAccepted"
        label={labels.privacyLabel}
        href="/privacidade"
        linkText={t.privacy.title}
        error={fieldErrors.privacyAccepted}
        refusals={refusals}
      />

      <Button type="submit" disabled={isPending}>
        {labels.submit}
      </Button>
    </form>
  );
}
