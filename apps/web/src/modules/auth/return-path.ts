export const RETURN_PATH_PARAM = "voltar";

const MAX_LENGTH = 512;

// Narrower than Better Auth's relative callbackURL check, so a path accepted
// here is never refused when it travels in a magic link.
const INTERNAL_PATH =
  /^\/(?:[A-Za-z0-9._~-]+(?:\/[A-Za-z0-9._~-]+)*\/?)?(?:\?[A-Za-z0-9._~*%&=+,:-]*)?$/;

const REFUSED_FIRST_SEGMENTS: ReadonlySet<string> = new Set([
  "api",
  "entrar",
  "cadastro",
  "link-magico",
]);

export function parseReturnPath(raw: unknown): string | undefined {
  if (typeof raw !== "string" || raw === "/" || raw.length > MAX_LENGTH) {
    return undefined;
  }
  if (!INTERNAL_PATH.test(raw)) {
    return undefined;
  }
  const [pathname = ""] = raw.split("?");
  const segments = pathname.split("/").slice(1);
  if (segments.some((segment) => segment === "." || segment === "..")) {
    return undefined;
  }
  return REFUSED_FIRST_SEGMENTS.has(segments[0] ?? "") ? undefined : raw;
}

export function withReturnPath(href: string, path: unknown): string {
  const returnPath = parseReturnPath(path);
  return returnPath ? `${href}?${RETURN_PATH_PARAM}=${encodeURIComponent(returnPath)}` : href;
}

export function signInHref(path: unknown): string {
  return withReturnPath("/entrar", path);
}

export function acceptTermsHref(path: unknown): string {
  return withReturnPath("/aceitar-termos", path);
}
