import { closeTourOnceShown, expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";

// Runs by hand against a Vercel preview deployment; see apps/web/e2e/README.md.
const e2eSecret = process.env.E2E_SECRET;
const TICKER = "PETR4";

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the first steps flow.");

test("a new account sees its first steps, ticks them off and dismisses them for good", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const steps = page.getByTestId("first-steps").getByRole("listitem");
  await expect(steps).toHaveCount(4);
  await expect(steps.filter({ hasText: "a fazer" })).toHaveCount(4);
  await expect(page.getByRole("heading", { name: "Agenda de rolagem" })).toHaveCount(0);
  // Suggestions are shared reference data: another spec may have seeded some by now.
  await expect(page.getByTestId("today-suggestions")).toBeVisible();
  const suggested = await page.getByTestId("today-suggestions").getByRole("article").count();
  await expect(page.getByTestId(/^home-(suggestions|assets)$/).first()).toHaveAttribute(
    "data-testid",
    suggested > 0 ? "home-suggestions" : "home-assets",
  );

  await page.getByRole("button", { name: "Adicionar um ativo" }).focus();
  await page.keyboard.press("Enter");
  await page.getByPlaceholder("Buscar pelo código").fill(TICKER);
  await page.getByRole("option", { name: TICKER, exact: true }).click();
  await expect(steps.filter({ hasText: "Adicionar um ativo" })).toContainText("feito");

  await page.getByRole("link", { name: "Ver a leitura de um ativo" }).click();
  await expect(page).toHaveURL(new RegExp(`/ativos/${TICKER}$`));
  await closeTourOnceShown(page);

  await page.goto("/");
  await expect(steps.filter({ hasText: "Ver a leitura de um ativo" })).toContainText("feito");

  await page.getByRole("button", { name: "Dispensar" }).click();
  await expect(page.getByTestId("first-steps")).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("heading", { name: "Watchlist", exact: true })).toBeVisible();
  await expect(page.getByTestId("first-steps")).toHaveCount(0);
});
