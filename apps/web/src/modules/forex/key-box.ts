import { secretBox, type OpenResult } from "@/lib/secret-box";

import type { ForexSource } from "./forex-types";

// Its own HKDF purpose (docs/adr/0084), so a forex key never opens as an Anthropic key or the
// reverse, and an AAD naming both the user and the provider, so a Twelve Data ciphertext copied
// into the OANDA column, or into another user's row, fails closed.
const box = secretBox({
  salt: "fetha:forex-settings:hkdf-salt:v1",
  info: "fetha:forex-provider-key:v1",
});

function aad(userId: string, source: ForexSource): string {
  return `${userId}:${source}`;
}

export function sealProviderKey(
  plaintext: string,
  secret: string,
  userId: string,
  source: ForexSource,
): string {
  return box.seal(plaintext, secret, aad(userId, source));
}

export function openProviderKey(
  stored: string,
  secret: string,
  userId: string,
  source: ForexSource,
): OpenResult {
  return box.open(stored, secret, aad(userId, source));
}
