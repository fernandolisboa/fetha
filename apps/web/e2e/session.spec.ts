import { expect, test } from "./tour";

import { password, registerAndSignIn } from "./helpers";
import { throttleSignUp } from "./support";

// Runs by hand against a Vercel preview deployment; see apps/web/e2e/README.md.
const e2eSecret = process.env.E2E_SECRET;

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the session and sign-in flows.");

test("a session that ended leads to sign-in and back to the requested page", async ({
  page,
  context,
  baseURL,
  request,
}) => {
  const email = await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const renewal = page.waitForResponse(
    (response) => new URL(response.url()).pathname === "/api/auth/get-session",
  );
  await page.goto("/");
  expect((await renewal).ok()).toBe(true);

  await context.clearCookies();
  await page.getByRole("link", { name: "Carteira" }).first().click();
  await expect(page).toHaveURL(/\/entrar\?voltar=%2Fcarteira$/);

  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();
  await expect(page).toHaveURL(/\/carteira$/);

  await context.clearCookies();
  await page.goto("/ativos/PETR4?forma=raw");
  await expect(page).toHaveURL(/\/entrar\?voltar=%2Fativos%2FPETR4%3Fforma%3Draw$/);
});

test("a refused sign-up keeps the fields and the consent", async ({ page }) => {
  const email = `fetha-e2e-${String(Date.now())}-refused@example.com`;

  await page.goto("/cadastro");
  const name = page.getByLabel("Nome");
  const terms = page.getByRole("checkbox", { name: /Aceito os termos de uso/ });
  const privacy = page.getByRole("checkbox", { name: /Aceito a política de privacidade/ });
  const submit = page.getByRole("button", { name: "Criar conta" });
  await name.fill("https://x.com");
  await page.getByLabel("E-mail").fill(email);
  await terms.check();
  await privacy.check();
  await submit.click();

  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(name).toHaveAccessibleDescription(
    "Tire do nome links, quebras de linha e caracteres invisíveis.",
  );
  await expect(name).toBeFocused();
  await expect(name).toHaveValue("https://x.com");
  await expect(page.getByLabel("E-mail")).toHaveValue(email);
  await expect(terms).toBeChecked();
  await expect(privacy).toBeChecked();

  await terms.click();
  await expect(terms).not.toBeChecked();
  // Corrected first: focus goes to the first refused field, and the name comes before the terms.
  await name.fill("Playwright User");
  await submit.click();
  await expect(terms).toHaveAttribute("aria-invalid", "true");
  await expect(terms).toBeFocused();
  await expect(terms).not.toBeChecked();
  await expect(privacy).toBeChecked();

  await terms.click();
  await expect(terms).toBeChecked();
  await throttleSignUp();
  await submit.click();
  await expect(page).toHaveURL(/\/verificar-email\?email=/);
});

test("a return path to another site is ignored", async ({ page, context, baseURL, request }) => {
  const email = await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await context.clearCookies();

  await page.goto("/entrar?voltar=//evil.example");
  await page.getByLabel("E-mail").fill(email);
  await page.getByLabel("Senha").fill(password);
  await page.getByRole("button", { name: "Entrar", exact: true }).click();

  await expect(page).toHaveURL(baseURL ?? "/");
});
