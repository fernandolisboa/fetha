import fc from "fast-check";
import { describe, expect, it } from "vitest";

import { acceptTermsHref, parseReturnPath, signInHref, withReturnPath } from "./return-path";

describe("parseReturnPath", () => {
  it.each([
    "/carteira",
    "/carteira?carteira=8b1c2d3e-0000-4000-8000-000000000000",
    "/ativos/PETR4?forma=raw&intervalo=1d",
    "/estrategias/comparar?run=a&run=b",
    "/planos/novo?texto=a+b%2F",
    "/?aba=a",
    "/estrategias/abc/",
  ])("accepts %s", (path) => {
    expect(parseReturnPath(path)).toBe(path);
  });

  it.each([
    ["the root, which needs no return", "/"],
    ["an empty value", ""],
    ["a protocol-relative URL", "//evil.example"],
    ["a doubled slash inside the path", "/carteira//x"],
    ["an absolute URL", "https://evil.example/carteira"],
    ["a scheme", "javascript:alert(1)"],
    ["a relative path", "carteira"],
    ["a backslash", "/\\evil.example"],
    ["a dot segment", "/carteira/../api"],
    ["a single dot segment", "/./carteira"],
    ["an encoded separator in the path", "/%2Fevil.example"],
    ["a percent sign in the path", "/carteira%20"],
    ["a line break", "/carteira\n"],
    ["a space", "/carteira x"],
    ["a fragment", "/carteira#x"],
    ["an API route", "/api/account/export"],
    ["the sign-in screen", "/entrar"],
    ["the sign-in screen with a query", "/entrar?voltar=%2Fcarteira"],
    ["the registration screen", "/cadastro"],
    ["the magic link screen", "/link-magico/verifique"],
    ["more than 512 characters", `/${"a".repeat(512)}`],
  ])("refuses %s", (_label, path) => {
    expect(parseReturnPath(path)).toBeUndefined();
  });

  it.each([undefined, null, 1, ["/carteira"]])("refuses the non-string %j", (value) => {
    expect(parseReturnPath(value)).toBeUndefined();
  });

  it("never accepts a path a browser would resolve elsewhere", () => {
    const piece = fc.constantFrom("/", ".", "\\", "%2f", "?", "a", ":", "@", "#", " ", "\t", "-");
    fc.assert(
      fc.property(fc.array(piece, { maxLength: 12 }), (pieces) => {
        const accepted = parseReturnPath(`/${pieces.join("")}`);
        if (accepted !== undefined) {
          const resolved = new URL(accepted, "https://fetha.invalid");
          expect(resolved.origin).toBe("https://fetha.invalid");
          expect(accepted.startsWith(resolved.pathname)).toBe(true);
        }
      }),
      { numRuns: 1000 },
    );
  });
});

describe("signInHref", () => {
  it("carries an accepted path, encoded", () => {
    expect(signInHref("/carteira?carteira=1")).toBe("/entrar?voltar=%2Fcarteira%3Fcarteira%3D1");
  });

  it("is the plain sign-in screen for a refused path", () => {
    expect(signInHref("//evil.example")).toBe("/entrar");
    expect(signInHref(null)).toBe("/entrar");
  });

  it("keeps the path on the other sign-in screen", () => {
    expect(withReturnPath("/link-magico", "/carteira")).toBe("/link-magico?voltar=%2Fcarteira");
  });
});

describe("acceptTermsHref", () => {
  it("carries an accepted path to the terms gate", () => {
    expect(acceptTermsHref("/carteira?carteira=1")).toBe(
      "/aceitar-termos?voltar=%2Fcarteira%3Fcarteira%3D1",
    );
  });

  it("is the plain gate for a refused path", () => {
    expect(acceptTermsHref("//evil.example")).toBe("/aceitar-termos");
    expect(acceptTermsHref(null)).toBe("/aceitar-termos");
  });
});
