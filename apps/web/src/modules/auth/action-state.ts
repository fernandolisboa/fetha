export type AuthFieldName =
  "name" | "email" | "password" | "newPassword" | "termsAccepted" | "privacyAccepted";

export type FieldErrors = Partial<Record<AuthFieldName, string>>;

// Echoed back to refill the form, so a password or a token has no place here.
export type TypedValues = Partial<Record<"name" | "email", string>>;

export type ActionState =
  | { status: "idle" }
  | { status: "error"; message: string; fieldErrors?: FieldErrors; values?: TypedValues }
  | { status: "success"; message: string };

export const initialActionState: ActionState = { status: "idle" };
