import { expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";

// The CI database holds no CVM statements, so `/api/e2e/seed-fundamentals` replaces the
// snapshot with three ranked companies (PETR4, which owner.setup.ts ingests, and two fictitious
// ones) and one bank. Earnings yield ranks FTHA3 first, return on capital PETR4 first.
const e2eSecret = process.env.E2E_SECRET;
const TICKER = "PETR4";

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the fundamentals flow.");

test("rank companies on the fundamentals tab, switch the ranking and open a company", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const seeded = await page.request.post("/api/e2e/seed-fundamentals", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(seeded.status()).toBe(201);

  await page.getByRole("tab", { name: "Fundamentos" }).click();
  await expect(page).toHaveURL(/\?aba=fundamentos$/);
  await expect(page.getByTestId("fundamentals-session")).toContainText("3 empresas no ranking");

  const ranking = (name: string) => page.getByRole("table", { name });
  const firstTicker = (name: string) => ranking(name).getByRole("row").nth(1).getByRole("link");
  const table = ranking("Magic Formula");
  const petr = table.getByRole("row", { name: new RegExp(TICKER) });
  await expect(petr).toContainText("PETROLEO BRASILEIRO");
  await expect(petr).toContainText("18,00%");
  await expect(petr).toContainText("22,00%");
  await expect(firstTicker("Magic Formula")).toHaveText(TICKER);
  await expect(
    table.getByRole("row", { name: /FTHA3/ }).getByRole("button", { name: /Ressalvas/ }),
  ).toBeVisible();

  await page.getByRole("tab", { name: "Valor" }).click();
  await expect(page).toHaveURL(/ordem=valor/);
  await expect(firstTicker("Valor")).toHaveText("FTHA3");

  const excluded = page.getByTestId("fundamentals-excluded");
  await excluded.getByRole("button", { name: "Fora do ranking (1)" }).click();
  await expect(excluded.getByRole("region", { name: "Empresas financeiras" })).toContainText(
    "FTHC4",
  );

  await ranking("Valor").getByRole("link", { name: TICKER, exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/ativos/${TICKER}$`));
  await expect(page.getByRole("heading", { name: "Fundamentos", exact: true })).toBeVisible();
  await expect(page.getByTestId("fundamentals-headline")).toContainText("18,00%");
});
