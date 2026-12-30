import type { APIRequestContext, Locator, Page, Request, Route } from "@playwright/test";
import { expect, test } from "@playwright/test";

// `/sign-up/email` and `/sign-in/email` each get their own rate-limit
// bucket, keyed by IP and path (options.ts, RATE_LIMIT_CUSTOM_RULES), but
// with the same rule: 3 per 10s, and the window restarts from the *last
// allowed* request rather than the first (better-auth bumps `lastRequest`
// on every allowed call). Every spec in playwright.config.ts's "auth"
// project runs from the same machine/IP, sequentially (fullyParallel: false,
// workers: 1), so rather than exempting the E2E client from the limit it
// exists to test, this lets bursts of up to 3 sign-ups through immediately
// and then waits out the full window before the next burst. `signIn` below
// reuses `RATE_LIMIT_WINDOW_MS` for its own bucket; see its own comment for
// why it retries instead of throttling.
const SIGN_UP_BURST_SIZE = 3;
const RATE_LIMIT_WINDOW_MS = 10_500;
let signUpsInWindow = 0;
let windowStartedAt = 0;

// Extends the test's own timeout by the wait, the same way a rate-limited
// magic-link step below does: a 15s race to settle plus a 10.5s wait,
// repeated up to a few times, can otherwise exceed the suite's default 30s
// test timeout before the retry ever gets to recover.
async function waitOutRateLimit(page: Page, waitMs: number): Promise<void> {
  test.info().setTimeout(test.info().timeout + waitMs);
  await page.waitForTimeout(waitMs);
}

async function throttleSignUp(): Promise<void> {
  const now = Date.now();
  if (now - windowStartedAt >= RATE_LIMIT_WINDOW_MS) {
    signUpsInWindow = 0;
    windowStartedAt = now;
  }
  if (signUpsInWindow >= SIGN_UP_BURST_SIZE) {
    const waitMs = windowStartedAt + RATE_LIMIT_WINDOW_MS - now;
    if (waitMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, waitMs));
    }
    signUpsInWindow = 0;
    windowStartedAt = Date.now();
  }
  signUpsInWindow += 1;
}

// Polls instead of racing `waitFor`s: a losing `waitFor` stays in flight for its whole timeout, and
// two locator waits that meet the tour's `addLocatorHandler` card at once hang one of them, because
// playwright-core 1.65 replaces the handler's pending promise (`_performLocatorHandlersCheckpoint`).
async function waitForUrlOrAlert(
  page: Page,
  reached: (url: URL) => boolean,
  alerts: readonly Locator[],
): Promise<void> {
  const deadline = Date.now() + 15_000;
  while (Date.now() < deadline) {
    if (reached(new URL(page.url()))) {
      await page.waitForLoadState("load");
      return;
    }
    for (const alert of alerts) {
      if (await alert.isVisible()) return;
    }
    await page.waitForTimeout(100);
  }
}

export interface SignUpFields {
  name: string;
  email: string;
}

// The module-level throttle state above only holds across sign-ups within a
// single worker process; Playwright restarts the worker after a failed test,
// which loses it. This owns the whole /cadastro submission as the backstop:
// on a rate-limited or a refused response, a retry re-navigates to /cadastro
// and fills everything again.
const SIGN_UP_MAX_ATTEMPTS = 3;

export async function signUp(page: Page, fields: SignUpFields): Promise<void> {
  await throttleSignUp();

  const nameInput = page.getByLabel("Nome");
  const emailInput = page.getByLabel("E-mail");
  const termsCheckbox = page.getByRole("checkbox", { name: /Aceito os termos de uso/ });
  const privacyCheckbox = page.getByRole("checkbox", {
    name: /Aceito a política de privacidade/,
  });
  const createAccountButton = page.getByRole("button", { name: "Criar conta" });
  const rateLimitedAlert = page.getByText("Muitas tentativas seguidas", { exact: false });
  const refusedAlert = page.getByText("Confira os campos destacados abaixo.");

  const fillForm = async (): Promise<void> => {
    await page.goto("/cadastro");
    await nameInput.fill(fields.name);
    await emailInput.fill(fields.email);
    await termsCheckbox.check();
    await privacyCheckbox.check();
  };

  await fillForm();

  for (let attempt = 1; attempt <= SIGN_UP_MAX_ATTEMPTS; attempt += 1) {
    await createAccountButton.click();
    await waitForUrlOrAlert(page, (url) => /\/verificar-email\?email=/.test(url.href), [
      rateLimitedAlert,
      refusedAlert,
    ]);
    if (!page.url().includes("/cadastro")) {
      break;
    }
    if (attempt === SIGN_UP_MAX_ATTEMPTS) {
      break;
    }
    await waitOutRateLimit(page, RATE_LIMIT_WINDOW_MS);
    await fillForm();
  }

  await expect(page).toHaveURL(/\/verificar-email\?email=/);
}

// Submits a filled sign-up again after the window when it was rate-limited,
// without filling it again: a refusal keeps the fields and the consent (#510).
export async function submitFilledSignUp(page: Page, submit: Locator): Promise<void> {
  await throttleSignUp();

  const reached = (url: URL): boolean => url.pathname === "/verificar-email";
  const rateLimitedAlert = page.getByText("Muitas tentativas seguidas", { exact: false });

  for (let attempt = 1; attempt <= SIGN_UP_MAX_ATTEMPTS; attempt += 1) {
    await submit.click();
    await waitForUrlOrAlert(page, reached, [rateLimitedAlert]);
    if (reached(new URL(page.url())) || attempt === SIGN_UP_MAX_ATTEMPTS) {
      break;
    }
    await waitOutRateLimit(page, RATE_LIMIT_WINDOW_MS);
    if (reached(new URL(page.url()))) {
      break;
    }
  }

  await expect(page).toHaveURL(/\/verificar-email\?email=/);
}

export interface SignInFields {
  email: string;
  password: string;
}

// `/sign-in/email` has its own bucket (same rule, RATE_LIMIT_WINDOW_MS
// above), but the chain that trips it crosses worker processes (one
// password sign-in each in the parallel "default" project and the
// single-worker "auth" project), so a module-level throttle like
// `throttleSignUp`'s cannot see it coming; this owns the whole /entrar
// submission and retries instead. Every attempt navigates to `from` first,
// fresh, so an alert left by an earlier call is never read as this one's.
const SIGN_IN_MAX_ATTEMPTS = 3;

export async function signIn(
  page: Page,
  fields: SignInFields,
  from: string = "/entrar",
): Promise<void> {
  const emailInput = page.getByLabel("E-mail");
  const passwordInput = page.getByLabel("Senha");
  const signInButton = page.getByRole("button", { name: "Entrar" });
  const invalidCredentialsAlert = page.getByText("E-mail ou senha incorretos.", { exact: false });
  const rateLimitedAlert = page.getByText("Muitas tentativas seguidas", { exact: false });

  const fillForm = async (): Promise<void> => {
    await page.goto(from);
    await emailInput.fill(fields.email);
    await passwordInput.fill(fields.password);
  };

  await fillForm();

  for (let attempt = 1; attempt <= SIGN_IN_MAX_ATTEMPTS; attempt += 1) {
    await signInButton.click();
    await waitForUrlOrAlert(page, (url) => !url.pathname.includes("/entrar"), [
      invalidCredentialsAlert,
      rateLimitedAlert,
    ]);

    if (!page.url().includes("/entrar")) {
      return;
    }
    if (await rateLimitedAlert.isVisible()) {
      if (attempt === SIGN_IN_MAX_ATTEMPTS) {
        break;
      }
      await waitOutRateLimit(page, RATE_LIMIT_WINDOW_MS);
      await fillForm();
      continue;
    }
    await expect(
      invalidCredentialsAlert,
      "the /entrar submission did not settle as left-the-page, invalid credentials or rate-limited within 15s",
    ).toBeVisible();
    return;
  }

  await expect(
    rateLimitedAlert,
    "/sign-in/email stayed rate-limited after every retry",
  ).not.toBeVisible();
}

// The password is chosen after the verification link, which signs its
// opener in (docs/adr/0016, #144). Verification also clears the sign-up
// consent (docs/adr/0028's residual, closed by docs/adr/0036), so setting
// the password lands on /aceitar-termos, not the shell directly: the name
// field there is left empty on purpose (the name on file is the unproven
// registrant's), so this fills it again before checking both boxes.
export async function confirmEmailAndSetPassword(
  page: Page,
  verificationLink: string,
  password: string,
  baseURL: string | undefined,
  name: string,
): Promise<void> {
  await page.goto(verificationLink);
  await expect(page).toHaveURL(/\/definir-senha/);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Salvar senha" }).click();
  await expect(page).toHaveURL(/\/aceitar-termos/);
  await page.getByLabel("Nome").fill(name);
  await page.getByRole("checkbox", { name: /Aceito os termos de uso/ }).check();
  await page.getByRole("checkbox", { name: /Aceito a política de privacidade/ }).check();
  await page.getByRole("button", { name: "Aceitar e continuar" }).click();
  await expect(page).toHaveURL(baseURL ?? "/");
}

// The one place that reads a captured link back from the E2E-only route
// (docs/adr/0016). A read also deletes the link (auth/verification-link.ts).
// 404 means no link is waiting for that address (or the route is off); any
// other status fails at once rather than being polled on.
export async function tryReadLatestLink(
  request: APIRequestContext,
  baseURL: string | undefined,
  email: string,
  secret: string,
): Promise<string | undefined> {
  const linkResponse = await request.get(
    `${baseURL ?? ""}/api/e2e/verification-link?email=${encodeURIComponent(email)}`,
    { headers: { "x-e2e-secret": secret } },
  );
  if (linkResponse.status() === 404) {
    return undefined;
  }
  expect(linkResponse.ok()).toBe(true);
  const { link } = (await linkResponse.json()) as { link: string };
  return link;
}

export async function readLatestLink(
  request: APIRequestContext,
  baseURL: string | undefined,
  email: string,
  secret: string,
): Promise<string> {
  const link = await tryReadLatestLink(request, baseURL, email, secret);
  expect(link).toBeDefined();
  return link ?? "";
}

// `/sign-in/magic-link` and `/magic-link/verify` each allow 3 requests per
// 60s per IP (auth/options.ts, the magicLink plugin's rateLimit), counted
// from the last allowed request, and the whole suite shares one IP. Rather
// than raising the limit, a rate-limited step waits the window out and
// retries, extending the test's own timeout by exactly that wait.
const MAGIC_LINK_WINDOW_MS = 61_000;
const MAGIC_LINK_MAX_ATTEMPTS = 3;

export async function requestMagicLink(page: Page, email: string): Promise<void> {
  const verifyPage = /\/link-magico\/verifique\?email=/;
  const rateLimitedAlert = page.getByText("Muitas tentativas seguidas", { exact: false });

  for (let attempt = 1; attempt <= MAGIC_LINK_MAX_ATTEMPTS; attempt += 1) {
    await page.goto("/link-magico");
    await page.getByLabel("E-mail").fill(email);
    await page.getByRole("button", { name: "Enviar link mágico" }).click();
    await waitForUrlOrAlert(page, (url) => verifyPage.test(url.href), [rateLimitedAlert]);
    if (verifyPage.test(page.url()) || attempt === MAGIC_LINK_MAX_ATTEMPTS) {
      break;
    }
    await waitOutRateLimit(page, MAGIC_LINK_WINDOW_MS);
  }

  await expect(page).toHaveURL(verifyPage);
}

export async function openMagicLink(page: Page, link: string): Promise<void> {
  for (let attempt = 1; attempt <= MAGIC_LINK_MAX_ATTEMPTS; attempt += 1) {
    const response = await page.goto(link);
    if (response?.status() !== 429) {
      return;
    }
    if (attempt === MAGIC_LINK_MAX_ATTEMPTS) {
      break;
    }
    const retryAfterSeconds = Number(response.headers()["x-retry-after"]);
    await waitOutRateLimit(
      page,
      Number.isFinite(retryAfterSeconds) ? (retryAfterSeconds + 1) * 1000 : MAGIC_LINK_WINDOW_MS,
    );
  }
  throw new Error("The magic link was still rate limited after every attempt.");
}

// Server actions are POSTs to the page's own URL carrying a `next-action` header.
export function isServerAction(route: Route): boolean {
  return route.request().method() === "POST" && "next-action" in route.request().headers();
}

export function isRouterRefresh(request: Request, url: RegExp): boolean {
  const headers = request.headers();
  return (
    request.method() === "GET" &&
    headers.rsc === "1" &&
    headers["next-router-prefetch"] === undefined &&
    url.test(request.url())
  );
}

// What a tab does when it comes back after five minutes (`ShellRefresher`).
export async function refreshInBackground(page: Page, url: RegExp): Promise<void> {
  const refreshed = page.waitForResponse((response) => isRouterRefresh(response.request(), url));
  await page.clock.setSystemTime(Date.now() + 6 * 60_000);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await (await refreshed).finished();
}
