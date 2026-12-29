import type { core } from "zod";

import type { FieldErrors, TypedValues } from "./action-state";
import { t } from "./strings";

type Issue = core.$ZodIssue;

const messageFor: Record<string, (issue: Issue, raw: FormDataEntryValue | null) => string> = {
  name: (issue) => {
    if (issue.code === "too_big") return t.errors.nameTooLong;
    if (issue.code === "too_small" || issue.code === "invalid_type") return t.errors.nameRequired;
    return t.errors.nameInvalid;
  },
  email: () => t.errors.emailInvalid,
  password: () => t.errors.passwordRequired,
  newPassword: (issue, raw) => {
    if (!raw) return t.errors.passwordRequired;
    return issue.code === "too_big" ? t.errors.passwordTooLong : t.errors.passwordTooShort;
  },
};

export function fieldErrorsOf(issues: readonly Issue[], formData: FormData): FieldErrors {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const field = String(issue.path[0]);
    const message = messageFor[field];
    if (message && !(field in errors)) {
      errors[field] = message(issue, formData.get(field));
    }
  }
  return errors;
}

export function consentErrorsOf(formData: FormData): FieldErrors {
  return {
    ...(formData.get("termsAccepted") === "on" ? {} : { termsAccepted: t.errors.termsNotAccepted }),
    ...(formData.get("privacyAccepted") === "on"
      ? {}
      : { privacyAccepted: t.errors.privacyNotAccepted }),
  };
}

export function typedValues(formData: FormData, fields: (keyof TypedValues)[]): TypedValues {
  const values: TypedValues = {};
  for (const field of fields) {
    const value = formData.get(field);
    if (typeof value === "string") {
      values[field] = value;
    }
  }
  return values;
}
