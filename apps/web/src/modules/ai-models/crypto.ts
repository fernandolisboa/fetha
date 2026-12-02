import { secretBox, type OpenResult } from "@/lib/secret-box";

// The salt and info strings every stored Anthropic key was sealed under: changing either makes
// every stored key unreadable (docs/adr/0068).
const box = secretBox({
  salt: "fetha:ai-settings:hkdf-salt:v1",
  info: "fetha:anthropic-api-key:v1",
});

export function encryptApiKey(plaintext: string, secret: string, userId: string): string {
  return box.seal(plaintext, secret, userId);
}

export type DecryptResult = OpenResult;

export function decryptApiKey(stored: string, secret: string, userId: string): DecryptResult {
  return box.open(stored, secret, userId);
}
