"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";

import { getDb } from "@/db/client";

import type { ActionState, FieldErrors, TypedValues } from "./action-state";
import { hasPassword } from "./credential";
import { consentErrorsOf, fieldErrorsOf, typedValues } from "./field-errors";
import { parseReturnPath, RETURN_PATH_PARAM } from "./return-path";
import { requireUser, withAuthenticatedAction } from "./session";
import {
  deleteAccount,
  requestPasswordReset,
  resendVerification,
  resetPassword,
  setInitialPassword,
  signIn,
  signInMagicLink,
  signOut,
  signUp,
} from "./service";
import { t } from "./strings";
import { acceptTerms } from "./terms-consent";
import {
  acceptTermsFormSchema,
  deleteAccountFormSchema,
  magicLinkFormSchema,
  requestPasswordResetFormSchema,
  resendVerificationFormSchema,
  resetPasswordFormSchema,
  setPasswordFormSchema,
  signInFormSchema,
  signUpFormSchema,
} from "./validation";

type Refusal = Extract<ActionState, { status: "error" }>;

function refusal(message: string, values?: TypedValues): Refusal {
  return { status: "error", message, ...(values ? { values } : {}) };
}

function refusedFields(fieldErrors: FieldErrors, values?: TypedValues): ActionState {
  return { ...refusal(t.errors.invalidInput, values), fieldErrors };
}

export async function signUpAction(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const errors = t.errors;
  const values = typedValues(formData, ["name", "email"]);

  const parsed = signUpFormSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    termsAccepted: formData.get("termsAccepted") === "on",
    privacyAccepted: formData.get("privacyAccepted") === "on",
  });
  const consentErrors = consentErrorsOf(formData);

  if (!parsed.success || Object.keys(consentErrors).length > 0) {
    const issues = parsed.success ? [] : parsed.error.issues;
    return refusedFields({ ...fieldErrorsOf(issues, formData), ...consentErrors }, values);
  }

  const requestHeaders = await headers();
  const outcome = await signUp(
    {
      name: parsed.data.name,
      email: parsed.data.email,
      termsAccepted: true,
      privacyAccepted: true,
    },
    requestHeaders,
  );

  switch (outcome.status) {
    case "ok":
      redirect(`/verificar-email?email=${encodeURIComponent(parsed.data.email)}`);
    case "terms_not_accepted":
      return refusal(errors.termsRequired, values);
    case "registration_closed":
      return refusal(errors.registrationClosed, values);
    case "rate_limited":
      return refusal(errors.rateLimited, values);
    case "sign_up_failed":
      return refusal(errors.signUpFailed, values);
  }
}

export async function signInAction(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const errors = t.errors;
  const values = typedValues(formData, ["email"]);

  const parsed = signInFormSchema.safeParse({
    email: formData.get("email"),
    password: formData.get("password"),
  });

  if (!parsed.success) {
    return refusedFields(fieldErrorsOf(parsed.error.issues, formData), values);
  }

  const requestHeaders = await headers();
  const outcome = await signIn(parsed.data, requestHeaders);

  switch (outcome.status) {
    case "ok":
      redirect(parseReturnPath(formData.get(RETURN_PATH_PARAM)) ?? "/");
    case "invalid_credentials":
      return refusal(errors.invalidCredentials, values);
    case "email_not_verified":
      return refusal(errors.emailNotVerified, values);
    case "rate_limited":
      return refusal(errors.rateLimited, values);
    case "failed":
      return refusal(errors.signInFailed, values);
  }
}

export async function resendVerificationAction(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const errors = t.errors;
  const values = typedValues(formData, ["email"]);
  const parsed = resendVerificationFormSchema.safeParse({ email: formData.get("email") });

  if (!parsed.success) {
    return refusedFields(fieldErrorsOf(parsed.error.issues, formData), values);
  }

  const requestHeaders = await headers();
  const outcome = await resendVerification(parsed.data.email, requestHeaders);

  switch (outcome.status) {
    case "ok":
      return { status: "success", message: t.verifyEmail.resent };
    case "rate_limited":
      return refusal(errors.rateLimited, values);
    case "failed":
      return refusal(errors.resendFailed, values);
  }
}

export async function signInMagicLinkAction(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const errors = t.errors;
  const values = typedValues(formData, ["email"]);
  const parsed = magicLinkFormSchema.safeParse({ email: formData.get("email") });

  if (!parsed.success) {
    return refusedFields(fieldErrorsOf(parsed.error.issues, formData), values);
  }

  const requestHeaders = await headers();
  const outcome = await signInMagicLink(
    { email: parsed.data.email, callbackURL: parseReturnPath(formData.get(RETURN_PATH_PARAM)) },
    requestHeaders,
  );

  switch (outcome.status) {
    case "ok":
      redirect(`/link-magico/verifique?email=${encodeURIComponent(parsed.data.email)}`);
    case "rate_limited":
      return refusal(errors.rateLimited, values);
    case "failed":
      return refusal(errors.magicLinkFailed, values);
  }
}

export async function requestPasswordResetAction(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const errors = t.errors;
  const values = typedValues(formData, ["email"]);
  const parsed = requestPasswordResetFormSchema.safeParse({ email: formData.get("email") });

  if (!parsed.success) {
    return refusedFields(fieldErrorsOf(parsed.error.issues, formData), values);
  }

  const requestHeaders = await headers();
  const outcome = await requestPasswordReset({ email: parsed.data.email }, requestHeaders);

  switch (outcome.status) {
    case "ok":
      redirect(`/redefinir-senha/verifique?email=${encodeURIComponent(parsed.data.email)}`);
    case "rate_limited":
      return refusal(errors.rateLimited, values);
    case "failed":
      return refusal(errors.passwordResetRequestFailed, values);
  }
}

export async function resetPasswordAction(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const errors = t.errors;

  const parsed = resetPasswordFormSchema.safeParse({
    token: formData.get("token"),
    newPassword: formData.get("newPassword"),
  });

  if (!parsed.success) {
    const fieldErrors = fieldErrorsOf(parsed.error.issues, formData);
    return fieldErrors.newPassword ? refusedFields(fieldErrors) : refusal(errors.invalidResetToken);
  }

  const requestHeaders = await headers();
  const outcome = await resetPassword(parsed.data, requestHeaders);

  switch (outcome.status) {
    case "ok":
      redirect("/entrar");
    case "invalid_token":
      return { status: "error", message: errors.invalidResetToken };
    case "rate_limited":
      return { status: "error", message: errors.rateLimited };
    case "failed":
      return { status: "error", message: errors.passwordResetFailed };
  }
}

export async function setPasswordAction(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const errors = t.errors;

  const parsed = setPasswordFormSchema.safeParse({ newPassword: formData.get("newPassword") });
  if (!parsed.success) {
    return refusedFields(fieldErrorsOf(parsed.error.issues, formData));
  }

  const outcome = await withAuthenticatedAction(async () => {
    const currentUser = await requireUser();
    if (await hasPassword(getDb(), currentUser)) {
      return { status: "already_set" } as const;
    }
    return setInitialPassword(parsed.data.newPassword, await headers());
  });

  switch (outcome.status) {
    case "ok":
    case "already_set":
      redirect("/");
    case "failed":
      return { status: "error", message: errors.setPasswordFailed };
  }
}

export async function signOutAction(): Promise<void> {
  const requestHeaders = await headers();
  await signOut(requestHeaders);
  redirect("/entrar");
}

export async function deleteAccountAction(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const errors = t.errors;

  const parsed = deleteAccountFormSchema.safeParse({ password: formData.get("password") });
  if (!parsed.success) {
    return refusedFields({ password: errors.passwordRequired });
  }

  const outcome = await withAuthenticatedAction(async () => {
    await requireUser();
    return deleteAccount(parsed.data.password, await headers());
  });

  switch (outcome.status) {
    case "ok":
      redirect("/conta-excluida");
    case "invalid_password":
      return refusedFields({ password: errors.invalidPassword });
    case "rate_limited":
      return { status: "error", message: errors.rateLimited };
    case "failed":
      return { status: "error", message: errors.deleteAccountFailed };
  }
}

export async function acceptTermsAction(
  _prevState: ActionState,
  formData: FormData,
): Promise<ActionState> {
  const errors = t.errors;
  const values = typedValues(formData, ["name"]);

  const rawName = formData.get("name");
  const parsed = acceptTermsFormSchema.safeParse({
    name: typeof rawName === "string" && rawName.length > 0 ? rawName : undefined,
    termsAccepted: formData.get("termsAccepted") === "on",
    privacyAccepted: formData.get("privacyAccepted") === "on",
  });
  const consentErrors = consentErrorsOf(formData);

  if (!parsed.success || Object.keys(consentErrors).length > 0) {
    const issues = parsed.success ? [] : parsed.error.issues;
    // Only marks an empty name field the form showed; whether a name is
    // required is still decided against the database (docs/adr/0036).
    const emptyName: FieldErrors = rawName === "" ? { name: errors.nameRequired } : {};
    return refusedFields(
      { ...emptyName, ...fieldErrorsOf(issues, formData), ...consentErrors },
      values,
    );
  }

  const outcome = await withAuthenticatedAction(async () => {
    const currentUser = await requireUser();
    return acceptTerms(getDb(), currentUser, { name: parsed.data.name });
  });

  switch (outcome.status) {
    case "ok":
    case "already_current":
      redirect(parseReturnPath(formData.get(RETURN_PATH_PARAM)) ?? "/");
    case "name_required":
      return refusedFields({ name: errors.nameRequired }, values);
    case "unauthenticated":
      redirect("/entrar");
  }
}
