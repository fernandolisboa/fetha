import { expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";

// Runs by hand against a Vercel preview deployment or in CI; see apps/web/e2e/README.md.
const e2eSecret = process.env.E2E_SECRET;

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the option page flow.");

test("read what a series is worth and open it in the builder", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  // The palette lists live series only, so this one has the builder button.
  await page.getByRole("button", { name: "Buscar ativo, série ou estratégia" }).click();
  await page.getByPlaceholder("Buscar ativo, série ou estratégia").fill("PETR");
  const firstSeries = page
    .getByRole("group", { name: "Séries de opção" })
    .getByRole("option")
    .first();
  await expect(firstSeries).toBeVisible();
  const series = (await firstSeries.locator("span").first().textContent()) ?? "";
  await firstSeries.click();
  await expect(page).toHaveURL(new RegExp(`/opcoes/${series}$`));

  // The series may never have traded, so the price and the greeks may each give their reason.
  await expect(page.getByTestId("option-series-quote")).toContainText(
    /R\$|Sem negócios registrados/,
  );
  await expect(page.getByTestId("option-series-moneyness")).toContainText(
    /Dentro do dinheiro|Fora do dinheiro|No dinheiro|Indisponível/,
  );
  await expect(page.getByTestId("option-series-sessions")).toContainText(/pregão|pregões|hoje/);
  await expect(
    page.getByTestId("option-series-delta").or(page.getByTestId("option-series-gap")),
  ).toBeVisible();

  await page.getByRole("link", { name: "Montar operação com esta série" }).click();

  await expect(page).toHaveURL(new RegExp(`/carteira/nova-operacao\\?.*serie=${series}`));
  await expect(page.getByLabel("Instrumento 1")).toContainText(series);
});
