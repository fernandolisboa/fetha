import { describe, expect, it } from "vitest";

import { secretBox } from "@/lib/secret-box";

import { openProviderKey, sealProviderKey } from "./key-box";

const SECRET = "local-test-secret-0123456789-abcdefghijklmnop";
const KEY = "0123456789abcdef0123456789abcdef";

describe("sealProviderKey / openProviderKey", () => {
  it("round-trips for the same user and provider", () => {
    const sealed = sealProviderKey(KEY, SECRET, "user-a", "twelve_data");
    expect(openProviderKey(sealed, SECRET, "user-a", "twelve_data")).toEqual({
      ok: true,
      plaintext: KEY,
    });
  });

  it("fails closed for another user, another provider or another secret", () => {
    const sealed = sealProviderKey(KEY, SECRET, "user-a", "twelve_data");
    expect(openProviderKey(sealed, SECRET, "user-b", "twelve_data")).toEqual({ ok: false });
    expect(openProviderKey(sealed, SECRET, "user-a", "oanda")).toEqual({ ok: false });
    expect(openProviderKey(sealed, `${SECRET}x`, "user-a", "twelve_data")).toEqual({ ok: false });
  });

  it("never opens a value sealed for the Anthropic key", () => {
    const anthropicBox = secretBox({
      salt: "fetha:ai-settings:hkdf-salt:v1",
      info: "fetha:anthropic-api-key:v1",
    });
    const anthropic = anthropicBox.seal(KEY, SECRET, "user-a:twelve_data");
    expect(openProviderKey(anthropic, SECRET, "user-a", "twelve_data")).toEqual({ ok: false });
  });
});
