import { expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";

// Runs in CI (and by hand) whenever E2E_SECRET is set; see apps/web/e2e/README.md. No provider is
// called: a key that fails the shape check never leaves the server.
const e2eSecret = process.env.E2E_SECRET;

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the forex settings flow.");

test("forex stays off without a key, and its pairs can be edited", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  await page.goto("/configuracoes/forex");
  await expect(page.getByRole("heading", { name: "Forex" }).first()).toBeVisible();
  await expect(page.getByText("Salve uma chave para ligar o módulo.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Atualizar agora" })).toHaveCount(0);

  const twelveData = page.getByRole("region", { name: "Chave da Twelve Data" });
  await twelveData.getByRole("textbox", { name: "Chave da Twelve Data" }).fill("not a key");
  await twelveData.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByText("Isso não parece uma chave deste provedor.")).toBeVisible();
  await expect(page.getByTestId("forex-key-twelve_data-status")).toHaveText("Nenhuma chave salva");

  await page.getByRole("button", { name: "Remover USD/BRL" }).click();
  await expect(page.getByRole("button", { name: "Remover USD/BRL" })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Adicionar" }).fill("nzd/usd");
  await page.getByRole("button", { name: "Adicionar", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remover NZD/USD" })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("button", { name: "Remover NZD/USD" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Remover USD/BRL" })).toHaveCount(0);
});
