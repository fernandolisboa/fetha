import { createCipheriv, createDecipheriv, hkdfSync, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const KEY_BYTES = 32;
const AUTH_TAG_BYTES = 16;
const FORMAT_VERSION = "v1";

export type OpenResult = { ok: true; plaintext: string } | { ok: false };

export interface SecretBox {
  seal(plaintext: string, secret: string, aad: string): string;
  open(stored: string, secret: string, aad: string): OpenResult;
}

// AES-256-GCM under a key derived from the app secret by HKDF-SHA256 (never the secret itself),
// one salt/info pair per purpose so a ciphertext sealed for one purpose never opens for another,
// and an AAD that binds it to its owner (docs/adr/0068). Rotating the app secret makes every
// sealed value unreadable: an accepted consequence, not a bug to key around.
export function secretBox(purpose: { salt: string; info: string }): SecretBox {
  const deriveKey = (secret: string): Buffer =>
    Buffer.from(hkdfSync("sha256", secret, purpose.salt, purpose.info, KEY_BYTES));

  return {
    seal(plaintext, secret, aad) {
      const iv = randomBytes(IV_BYTES);
      const cipher = createCipheriv(ALGORITHM, deriveKey(secret), iv, {
        authTagLength: AUTH_TAG_BYTES,
      });
      cipher.setAAD(Buffer.from(aad, "utf8"));
      const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
      return [
        FORMAT_VERSION,
        iv.toString("base64"),
        cipher.getAuthTag().toString("base64"),
        ciphertext.toString("base64"),
      ].join(":");
    },

    open(stored, secret, aad) {
      const parts = stored.split(":");
      if (parts.length !== 4 || parts[0] !== FORMAT_VERSION) {
        return { ok: false };
      }
      const [, ivPart, tagPart, ciphertextPart] = parts;
      if (ivPart === undefined || tagPart === undefined || ciphertextPart === undefined) {
        return { ok: false };
      }
      const tag = Buffer.from(tagPart, "base64");
      // A tag shorter than the 16 bytes AES-GCM produces could otherwise be accepted by some
      // runtimes; reject it before it reaches `setAuthTag` (#322 review A6).
      if (tag.length !== AUTH_TAG_BYTES) {
        return { ok: false };
      }
      try {
        const decipher = createDecipheriv(
          ALGORITHM,
          deriveKey(secret),
          Buffer.from(ivPart, "base64"),
          { authTagLength: AUTH_TAG_BYTES },
        );
        decipher.setAAD(Buffer.from(aad, "utf8"));
        decipher.setAuthTag(tag);
        const plaintext = Buffer.concat([
          decipher.update(Buffer.from(ciphertextPart, "base64")),
          decipher.final(),
        ]).toString("utf8");
        return { ok: true, plaintext };
      } catch {
        return { ok: false };
      }
    },
  };
}

// Required in every real environment: an unset value is a misconfiguration sealing cannot key
// around, so it throws rather than fall back to a weak default (docs/adr/0068).
export function readBetterAuthSecret(
  env: Record<string, string | undefined> = process.env,
): string {
  const secret = env.BETTER_AUTH_SECRET;
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET is not set");
  }
  return secret;
}
