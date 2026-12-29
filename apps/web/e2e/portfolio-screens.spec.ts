import path from "node:path";

import type { Page } from "@playwright/test";

import { expect, test } from "./tour";

import { chooseFromPortfolioMenu, registerAndSignIn } from "./helpers";

// #518: the empty Carteira, its two tabs and the operation page.
const e2eSecret = process.env.E2E_SECRET;
const fixture = path.join(
  __dirname,
  "..",
  "src/modules/portfolio/b3-import/fixtures/negociacao.xlsx",
);

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the Carteira screens.");

async function sideways(page: Page): Promise<number> {
  return page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
}

async function groupStockOperation(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Importar planilha da B3" }).click();
  const importDialog = page.getByRole("dialog");
  await importDialog.getByLabel("Planilha").setInputFiles(fixture);
  await importDialog.getByRole("button", { name: "Importar" }).click();
  // The result stays on screen although the empty state behind it is gone.
  await expect(importDialog.getByText(/6 execuções importadas/)).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("checkbox", { name: "Selecionar execução PETR4 15/09/2026" }).check();
  await page.getByRole("button", { name: "Agrupar em nova operação" }).click();
  await expect(page.getByRole("heading", { name: "Operações", exact: true })).toBeVisible({
    timeout: 30_000,
  });
}

// The order summary and the titled panels of a populated Carteira, in the order on screen.
async function carteiraSections(page: Page): Promise<string[]> {
  const wanted = ["portfolio-summary", "Posições", "Operações", "Execuções"];
  const found = await page
    .getByRole("main")
    .locator('[data-testid="portfolio-summary"], h2, h3')
    .evaluateAll((nodes) =>
      nodes.map((node) => node.getAttribute("data-testid") ?? node.textContent.trim()),
    );
  return found.filter((name) => wanted.includes(name));
}

async function openStockOperation(page: Page): Promise<void> {
  const operations = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Operações", exact: true }) });
  await operations.getByRole("link", { name: "PETR4", exact: true }).click({ timeout: 30_000 });
  await expect(page).toHaveURL(/\/carteira\/operacoes\/[^/]+$/);
}

test("an empty Carteira shows one empty state and its three ways to start", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.goto("/carteira");

  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { name: "Sua carteira está vazia" })).toBeVisible();
  await expect(main.locator("section")).toHaveCount(1);
  await expect(main.getByRole("button", { name: "Registrar execução" })).toHaveCount(1);

  for (const name of ["Registrar execução", "Importar planilha da B3", "Nova carteira simulada"]) {
    const trigger = main.getByRole("button", { name, exact: true });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name });
    await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  }

  await chooseFromPortfolioMenu(page, "Importar proventos");
  const proventos = page.getByRole("dialog", { name: "Importar proventos" });
  await expect(proventos).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(proventos).toBeHidden();
  await expect(page.getByRole("button", { name: "Mais ações" })).toBeFocused();

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await sideways(page)).toBe(0);
});

test("the target tab keeps the portfolio", async ({ page, baseURL, request }) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.goto("/carteira");

  await page.getByRole("button", { name: "Nova carteira simulada" }).click();
  const create = page.getByRole("dialog", { name: "Nova carteira simulada" });
  await create.getByLabel("Nome").fill("Alvo de teste");
  await create.getByLabel("Caixa inicial").fill("50.000,00");
  await create.getByRole("button", { name: "Criar" }).click();
  await expect(page).toHaveURL(/\/carteira\?carteira=[^&]+$/);
  const id = new URL(page.url()).searchParams.get("carteira") ?? "";

  await page.getByRole("tab", { name: "Carteira-alvo" }).click();
  await expect(page).toHaveURL(`/carteira?carteira=${id}&aba=alvo`);
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Alvo de teste");
  const target = page.getByRole("heading", { name: "Carteira-alvo", exact: true });
  await expect(target).toBeVisible();

  await page.getByRole("tab", { name: "Posições e operações" }).click();
  await expect(page).toHaveURL(`/carteira?carteira=${id}`);
  await expect(
    page.getByRole("heading", { name: "Nenhuma operação nesta carteira simulada" }),
  ).toBeVisible();
  await expect(target).toHaveCount(0);
});

test("the operation page of an open operation, and ungrouping from it", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.goto("/carteira");
  await groupStockOperation(page);

  expect(await carteiraSections(page)).toEqual([
    "portfolio-summary",
    "Posições",
    "Operações",
    "Execuções",
  ]);
  const headline = page.getByRole("main").getByRole("heading", { level: 1 });
  await expect(
    headline.locator("xpath=ancestor::div[.//button][1]").getByRole("button"),
  ).toHaveText(["Registrar execução", "Mais ações"]);
  await expect(page.getByRole("main").getByRole("heading", { name: "Carteira-alvo" })).toHaveCount(
    0,
  );

  await openStockOperation(page);

  const main = page.getByRole("main");
  const legs = main.getByRole("table", { name: "Pernas" });
  await expect(legs.getByRole("cell", { name: "PETR4", exact: true })).toBeVisible();
  await expect(legs.getByRole("cell", { name: "Ação", exact: true })).toBeVisible();
  await expect(main.getByTestId("operation-result")).toContainText("Resultado não realizado");
  await expect(main.getByTestId("operation-payoff").getByTestId("payoff-chart")).toBeVisible();
  await expect(main.getByTestId("operation-chips")).toContainText("aberta em 15/09/2026");
  for (const name of ["Análise", "Registrar decisão", "Desagrupar"]) {
    await expect(main.getByRole("button", { name, exact: true })).toBeVisible();
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(legs).toBeVisible();
  expect(await sideways(page)).toBe(0);

  await main.getByRole("button", { name: "Desagrupar" }).click();
  await expect(page).toHaveURL(/\/carteira$/);
  await expect(page.getByRole("heading", { name: "Execuções", exact: true })).toBeVisible();
});
