import { beforeEach, describe, expect, it, vi } from "vitest";

const service = vi.hoisted(() => ({
  signUp: vi.fn(),
  signIn: vi.fn(),
  signInMagicLink: vi.fn(),
  requestPasswordReset: vi.fn(),
  resendVerification: vi.fn(),
  resetPassword: vi.fn(),
  deleteAccount: vi.fn(),
  signOut: vi.fn(),
  setInitialPassword: vi.fn(),
}));
const acceptTerms = vi.hoisted(() => vi.fn());
const redirect = vi.hoisted(() =>
  vi.fn((href: string): never => {
    throw new Error(`redirect ${href}`);
  }),
);

vi.mock("next/headers", () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock("next/navigation", () => ({ redirect }));
vi.mock("@/db/client", () => ({ getDb: () => ({}) }));
vi.mock("./service", () => service);
vi.mock("./terms-consent", () => ({ acceptTerms }));
vi.mock("./session", () => ({
  requireUser: () => Promise.resolve({ id: "u1" }),
  withAuthenticatedAction: <T>(run: () => Promise<T>) => run(),
}));

import { initialActionState } from "./action-state";
import {
  acceptTermsAction,
  deleteAccountAction,
  requestPasswordResetAction,
  resendVerificationAction,
  resetPasswordAction,
  setPasswordAction,
  signInAction,
  signInMagicLinkAction,
  signUpAction,
} from "./actions";
import { t } from "./strings";

const errors = t.errors;

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    data.set(name, value);
  }
  return data;
}

const consent = { termsAccepted: "on", privacyAccepted: "on" };

beforeEach(() => {
  vi.clearAllMocks();
});

describe("signUpAction", () => {
  it("marks every refused field at once and keeps what was typed", async () => {
    const state = await signUpAction(
      initialActionState,
      form({ name: "https://x.com", email: "nope" }),
    );

    expect(state).toEqual({
      status: "error",
      message: errors.invalidInput,
      fieldErrors: {
        name: errors.nameInvalid,
        email: errors.emailInvalid,
        termsAccepted: errors.termsNotAccepted,
        privacyAccepted: errors.privacyNotAccepted,
      },
      values: { name: "https://x.com", email: "nope" },
    });
    expect(service.signUp).not.toHaveBeenCalled();
  });

  it.each([
    ["an empty name", "   ", errors.nameRequired],
    ["a long name", "a".repeat(121), errors.nameTooLong],
    ["a name with a line break", "a\nb", errors.nameInvalid],
  ])("says why it refuses %s", async (_label, name, message) => {
    const state = await signUpAction(
      initialActionState,
      form({ name, email: "nova@example.com", ...consent }),
    );

    expect(state).toMatchObject({ fieldErrors: { name: message } });
    expect(state).not.toHaveProperty("fieldErrors.email");
  });

  it.each([
    ["rate_limited", errors.rateLimited],
    ["registration_closed", errors.registrationClosed],
  ])("keeps the typed values and marks no field when %s", async (status, message) => {
    service.signUp.mockResolvedValue({ status });
    const fields = { name: "Nova", email: "nova@example.com" };

    const state = await signUpAction(initialActionState, form({ ...fields, ...consent }));

    expect(state).toEqual({ status: "error", message, values: fields });
  });
});

describe("signInAction", () => {
  const credentials = { email: "nova@example.com", password: "secret-password" };

  it("marks a missing password and an invalid email", async () => {
    const state = await signInAction(initialActionState, form({ email: "x", password: "" }));

    expect(state).toMatchObject({
      fieldErrors: { email: errors.emailInvalid, password: errors.passwordRequired },
    });
  });

  it("never echoes the password nor says which credential was wrong", async () => {
    service.signIn.mockResolvedValue({ status: "invalid_credentials" });

    const state = await signInAction(initialActionState, form(credentials));

    expect(state).toEqual({
      status: "error",
      message: errors.invalidCredentials,
      values: { email: credentials.email },
    });
  });

  it.each([
    ["/carteira?carteira=1", "/carteira?carteira=1"],
    ["//evil.example", "/"],
    ["https://evil.example", "/"],
  ])("after signing in with voltar=%s goes to %s", async (voltar, target) => {
    service.signIn.mockResolvedValue({ status: "ok" });

    await expect(
      signInAction(initialActionState, form({ ...credentials, voltar })),
    ).rejects.toThrow(`redirect ${target}`);
    expect(redirect).toHaveBeenCalledWith(target);
  });
});

describe("signInMagicLinkAction", () => {
  it.each([
    ["/carteira", "/carteira"],
    ["//evil.example", undefined],
  ])("sends voltar=%s to the link as %s", async (voltar, callbackURL) => {
    service.signInMagicLink.mockResolvedValue({ status: "rate_limited" });

    const state = await signInMagicLinkAction(
      initialActionState,
      form({ email: "nova@example.com", voltar }),
    );

    expect(service.signInMagicLink).toHaveBeenCalledWith(
      { email: "nova@example.com", callbackURL },
      expect.any(Headers),
    );
    expect(state).toMatchObject({ values: { email: "nova@example.com" } });
  });
});

describe("the email-only forms", () => {
  it.each([
    ["magic link", signInMagicLinkAction],
    ["password reset request", requestPasswordResetAction],
    ["resend", resendVerificationAction],
  ])("mark the email on the %s form", async (_label, action) => {
    const state = await action(initialActionState, form({ email: "nope" }));

    expect(state).toEqual({
      status: "error",
      message: errors.invalidInput,
      fieldErrors: { email: errors.emailInvalid },
      values: { email: "nope" },
    });
  });
});

describe("the new password forms", () => {
  it.each([
    ["", errors.passwordRequired],
    ["short", errors.passwordTooShort],
    ["x".repeat(129), errors.passwordTooLong],
  ])("mark %j without echoing it", async (newPassword, message) => {
    const expected = {
      status: "error",
      message: errors.invalidInput,
      fieldErrors: { newPassword: message },
    };

    await expect(
      resetPasswordAction(initialActionState, form({ token: "abc", newPassword })),
    ).resolves.toEqual(expected);
    await expect(setPasswordAction(initialActionState, form({ newPassword }))).resolves.toEqual(
      expected,
    );
  });

  it("reports a missing reset token on the form", async () => {
    await expect(
      resetPasswordAction(
        initialActionState,
        form({ token: "", newPassword: "long-enough-password" }),
      ),
    ).resolves.toEqual({ status: "error", message: errors.invalidResetToken });
  });
});

describe("deleteAccountAction", () => {
  it.each([
    ["", errors.passwordRequired],
    ["wrong", errors.invalidPassword],
  ])("marks the password field for %j", async (password, message) => {
    service.deleteAccount.mockResolvedValue({ status: "invalid_password" });

    await expect(deleteAccountAction(initialActionState, form({ password }))).resolves.toEqual({
      status: "error",
      message: errors.invalidInput,
      fieldErrors: { password: message },
    });
  });
});

describe("acceptTermsAction", () => {
  it("shows an empty name and the unticked consent together", async () => {
    const state = await acceptTermsAction(initialActionState, form({ name: "" }));

    expect(state).toMatchObject({
      fieldErrors: {
        name: errors.nameRequired,
        termsAccepted: errors.termsNotAccepted,
        privacyAccepted: errors.privacyNotAccepted,
      },
    });
  });

  it("marks no name on the form that shows no name field", async () => {
    const state = await acceptTermsAction(initialActionState, form({}));

    expect(state).not.toHaveProperty("fieldErrors.name");
  });

  it.each(["ok", "already_current"])(
    "goes back to the page the user was on when the outcome is %s",
    async (status) => {
      acceptTerms.mockResolvedValue({ status });

      await expect(
        acceptTermsAction(initialActionState, form({ ...consent, voltar: "/carteira?carteira=x" })),
      ).rejects.toThrow("redirect /carteira?carteira=x");
    },
  );

  it.each([
    ["a protocol-relative URL", { voltar: "//evil.example" }],
    ["an absolute URL", { voltar: "https://evil.example/x" }],
    ["no path", {}],
  ])("goes home after accepting with %s", async (_label, fields) => {
    acceptTerms.mockResolvedValue({ status: "ok" });

    await expect(
      acceptTermsAction(initialActionState, form({ ...consent, ...fields })),
    ).rejects.toThrow(/^redirect \/$/);
  });

  it("marks the name the gate requires", async () => {
    acceptTerms.mockResolvedValue({ status: "name_required" });

    await expect(
      acceptTermsAction(initialActionState, form({ name: "", ...consent })),
    ).resolves.toMatchObject({ fieldErrors: { name: errors.nameRequired } });
  });
});
