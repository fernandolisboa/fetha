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

// The replay provider answers any well-shaped key with a synthetic series (docs/adr/0090 section
// 15); the clock cookie pins the desk to the session the series' reading is known for.
test("a fake key shows the pair list with its reading and a Forex entry in the rail", async ({
  page,
  baseURL,
  request,
}) => {
  test.skip(process.env.E2E_FOREX_REPLAY !== "1", "the key check needs the forex replay provider");
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.context().addCookies([
    {
      name: "fetha-e2e-forex-now",
      value: "2026-12-02T22:56:00.000Z",
      url: baseURL ?? "http://localhost:3000",
    },
  ]);

  const rail = page.getByRole("navigation", { name: "Navegação principal" });
  await page.goto("/forex");
  await expect(page.getByText("A mesa começa com uma chave")).toBeVisible();
  await expect(rail.getByRole("link", { name: "Forex" })).toHaveCount(0);

  await page.goto("/configuracoes/forex");
  const twelveData = page.getByRole("region", { name: "Chave da Twelve Data" });
  await twelveData
    .getByRole("textbox", { name: "Chave da Twelve Data" })
    .fill("e2ereplaykey0123456789abcdefabcd");
  await twelveData.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByTestId("forex-key-twelve_data-status")).toContainText("abcd");

  await page.goto("/forex");
  const eurusd = page.getByRole("row").filter({ hasText: "EUR/USD" });
  await expect(eurusd).toContainText("Alta", { timeout: 60_000 });
  await expect(eurusd).toContainText("sobrecomprado");
  await expect(eurusd).toContainText("02/12/2026 19:00");

  const entry = rail.getByRole("link", { name: "Forex" });
  await expect(entry).toBeVisible();
  await expect(entry).toHaveAttribute("href", "/forex");
});
