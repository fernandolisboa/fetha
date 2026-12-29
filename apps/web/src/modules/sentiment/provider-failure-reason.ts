import { z } from "zod";

// The adapter's own reasons plus the provider's error code when it looks like one: the reason is
// stored and reported, and free text from the provider never is.
export const providerFailureReasonSchema = z.string().regex(/^[a-z0-9_]{1,40}$/);

export type ProviderFailureReason = z.infer<typeof providerFailureReasonSchema>;
