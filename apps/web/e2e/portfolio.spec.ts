import path from "node:path";

import type { Page } from "@playwright/test";

import { expect, test } from "./tour";

import { chooseFromPortfolioMenu, registerAndSignIn } from "./helpers";

// Runs by hand against a Vercel preview deployment; see apps/web/e2e/README.md.
// Imports the synthetic B3 "Negociação" fixture, then records a fill in a real
// expired PETR4 series (found through the E2E-only `/api/e2e/expired-series`
// route) and confirms its settlement proposal (#26 acceptance criteria).
const e2eSecret = process.env.E2E_SECRET;
const fixture = path.join(
  __dirname,
  "..",
  "src/modules/portfolio/b3-import/fixtures/negociacao.xlsx",
);

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the real portfolio flow.");

interface ExpiredSeries {
  ticker: string;
  session: string;
  expiry: string;
  close: string;
}

test("imports the B3 spreadsheet, shows positions and settles an expired series", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const lookup = await page.request.get("/api/e2e/expired-series", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(lookup.ok()).toBe(true);
  const series = (await lookup.json()) as ExpiredSeries;

  await page.goto("/carteira");

  await page.getByRole("button", { name: "Importar planilha da B3" }).click();
  const importDialog = page.getByRole("dialog");
  await importDialog.getByLabel("Planilha").setInputFiles(fixture);
  await importDialog.getByRole("button", { name: "Importar" }).click();
  await expect(importDialog.getByText(/6 execuções importadas, 0 já estavam/)).toBeVisible();
  await page.keyboard.press("Escape");

  const positions = page.locator("section", { hasText: "Posições" }).first();
  await expect(positions.getByRole("cell", { name: "PETR4", exact: true })).toBeVisible();

  await page.getByRole("button", { name: "Registrar execução" }).click();
  const recordDialog = page.getByRole("dialog");
  await recordDialog.getByLabel("Ativo").fill(series.ticker);
  await recordDialog.getByLabel("Quantidade").fill("100");
  await recordDialog.getByLabel("Preço").fill(series.close.replace(".", ","));
  await recordDialog.getByLabel("Data").fill(series.session);
  await recordDialog.getByLabel("Custos (R$)").fill("0,00");
  await recordDialog.getByRole("button", { name: "Registrar execução" }).click();
  await expect(recordDialog).not.toBeVisible();

  const pending = page.locator("section", { hasText: "Liquidação pendente" });
  await expect(pending.getByText(series.ticker)).toBeVisible();
  await pending.getByRole("button", { name: "Criar operação" }).click();
  await pending.getByRole("button", { name: "Revisar liquidação" }).click();
  const settlement = page.getByRole("dialog");
  const confirmSettlement = settlement.getByRole("button", { name: "Confirmar liquidação" });
  await expect(confirmSettlement).toBeVisible();
  // Empty when the leg expired worthless, which takes no cost.
  for (const costs of await settlement.getByLabel(/^Custos /).all()) {
    await costs.fill("0,00");
  }
  await confirmSettlement.click();

  // The roll agenda panel's own subtitle also contains the substring "Operações" (#382), so a
  // plain `hasText` filter can match it instead of the operations table below it; this scopes
  // to the section whose own heading is exactly "Operações".
  const operations = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Operações", exact: true }) });
  await expect(operations.getByText("vencida")).toBeVisible();
  await expect(page.locator("section", { hasText: "Liquidação pendente" })).toHaveCount(0);
});

test("a quantity of 1.000 is one thousand, and deleting a fill asks first", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const lookup = await page.request.get("/api/e2e/expired-series", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(lookup.ok()).toBe(true);
  const series = (await lookup.json()) as ExpiredSeries;
  await page.goto("/carteira");

  await page.getByRole("button", { name: "Registrar execução" }).click();
  const recordDialog = page.getByRole("dialog");
  await recordDialog.getByLabel("Ativo").fill("PETR4");
  await recordDialog.getByLabel("Quantidade").fill("1,5");
  await recordDialog.getByLabel("Preço").fill("30,00");
  await recordDialog.getByLabel("Data").fill(series.session);
  await recordDialog.getByLabel("Custos (R$)").fill("0,00");
  await recordDialog.getByRole("button", { name: "Registrar execução" }).click();
  await expect(recordDialog.getByRole("alert")).toContainText("Quantidade inválida");
  await recordDialog.getByLabel("Quantidade").fill("1.000");
  await recordDialog.getByRole("button", { name: "Registrar execução" }).click();
  await expect(recordDialog).not.toBeVisible();

  const fills = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Execuções", exact: true }) });
  const row = fills.getByRole("row", { name: /PETR4/ });
  await expect(row.getByRole("cell", { name: "1.000", exact: true })).toBeVisible();

  await row.getByRole("button", { name: "Excluir" }).click();
  const confirm = page.getByRole("dialog", { name: "Excluir esta execução?" });
  await expect(confirm).toContainText(/Compra de 1\.000 PETR4 em \d{2}\/\d{2}\/\d{4}/);
  await confirm.getByRole("button", { name: "Cancelar" }).click();
  await expect(confirm).toBeHidden();
  await expect(row).toBeVisible();

  await row.getByRole("button", { name: "Excluir" }).click();
  await confirm.getByRole("button", { name: "Excluir execução" }).click();
  await expect(row).toHaveCount(0);
});

test("selected fills are not carried to another portfolio", async ({ page, baseURL, request }) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.goto("/carteira");

  await page.getByRole("button", { name: "Importar planilha da B3" }).click();
  const importDialog = page.getByRole("dialog");
  await importDialog.getByLabel("Planilha").setInputFiles(fixture);
  await importDialog.getByRole("button", { name: "Importar" }).click();
  await expect(importDialog.getByText(/6 execuções importadas/)).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("checkbox", { name: "Selecionar execução PETR4 15/09/2026" }).check();
  const grouping = page.getByRole("button", { name: "Agrupar em nova operação" });
  await expect(grouping).toBeVisible();

  await chooseFromPortfolioMenu(page, "Nova carteira simulada");
  const create = page.getByRole("dialog", { name: "Nova carteira simulada" });
  await create.getByLabel("Nome").fill("Outra carteira");
  await create.getByLabel("Caixa inicial").fill("50.000,00");
  await create.getByRole("button", { name: "Criar" }).click();
  await expect(page).toHaveURL(/\/carteira\?carteira=/);
  await expect(grouping).toHaveCount(0);

  await page.goBack();
  await expect(page).toHaveURL(/\/carteira$/);
  await expect(
    page.getByRole("checkbox", { name: "Selecionar execução PETR4 15/09/2026" }),
  ).not.toBeChecked();
});

test("an open operation shows its payoff at expiry against the entry prices", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.goto("/carteira");

  await page.getByRole("button", { name: "Importar planilha da B3" }).click();
  const importDialog = page.getByRole("dialog");
  await importDialog.getByLabel("Planilha").setInputFiles(fixture);
  await importDialog.getByRole("button", { name: "Importar" }).click();
  await expect(importDialog.getByText(/6 execuções importadas/)).toBeVisible();
  await page.keyboard.press("Escape");

  await page.getByRole("checkbox", { name: "Selecionar execução PETR4 15/09/2026" }).check();
  await page.getByRole("button", { name: "Agrupar em nova operação" }).click();

  const payoffs = page.getByTestId("open-operation-payoffs");
  const card = payoffs.getByRole("article", { name: "PETR4, aberta em 15/09/2026" });
  await expect(card).toBeVisible();
  await expect(card).toContainText("R$ 30,50");
  const chart = card.getByTestId("payoff-chart");
  await expect(chart).toContainText(/Último fechamento R\$ /);
  await chart.getByRole("img", { name: "Resultado no vencimento" }).hover();
  await expect(chart.getByTestId("payoff-readout")).toContainText(/Se fechar a R\$ /);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(card).toBeVisible();
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBe(0);
});

test("reopens a closed operation and corrects a price typed wrong", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  const lookup = await page.request.get("/api/e2e/expired-series", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(lookup.ok()).toBe(true);
  const series = (await lookup.json()) as ExpiredSeries;
  await page.goto("/carteira");

  for (const [side, price] of [
    ["Compra", "30,00"],
    ["Venda", "35,00"],
  ] as const) {
    await page.getByRole("button", { name: "Registrar execução" }).click();
    const record = page.getByRole("dialog");
    await record.getByLabel("Ativo").fill("PETR4");
    await record.getByRole("combobox", { name: "Lado" }).click();
    await page.getByRole("option", { name: side }).click();
    await record.getByLabel("Quantidade").fill("100");
    await record.getByLabel("Preço").fill(price);
    await record.getByLabel("Data").fill(series.session);
    await record.getByLabel("Custos (R$)").fill("0,00");
    await record.getByRole("button", { name: "Registrar execução" }).click();
    await expect(record).not.toBeVisible();
  }

  const selections = page.getByRole("checkbox", { name: /^Selecionar execução PETR4/ });
  await selections.nth(0).check();
  await selections.nth(1).check();
  await page.getByRole("button", { name: "Agrupar em nova operação" }).click();
  await page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Operações", exact: true }) })
    .getByRole("link", { name: "PETR4", exact: true })
    .click({ timeout: 30_000 });

  const result = page.getByRole("main").getByTestId("operation-result");
  await expect(result).toContainText(/R\$\s500,00/);

  await page.getByRole("button", { name: "Reabrir", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Reabrir operação" });
  await dialog.getByRole("textbox", { name: /^Preço PETR4 .* execução 1$/ }).fill("31,00");
  await dialog.getByRole("button", { name: "Conferir mudanças" }).click();
  await expect(dialog.getByRole("heading", { name: "O que vai mudar" })).toBeFocused();
  await dialog.getByRole("button", { name: "Voltar" }).click();
  await expect(
    dialog.getByRole("textbox", { name: /^Quantidade PETR4 .* execução 1$/ }),
  ).toBeFocused();
  await dialog.getByRole("button", { name: "Conferir mudanças" }).click();
  await expect(dialog).toContainText("O que vai mudar");
  await expect(dialog).toContainText(/R\$\s400,00/);
  await dialog.getByRole("button", { name: "Reabrir e corrigir" }).click();

  await expect(dialog).toBeHidden();
  await expect(result).toContainText(/R\$\s400,00/);
});

test("a trade typed by hand is asked about on import and counted once", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.goto("/carteira");

  await page.getByRole("button", { name: "Registrar execução" }).click();
  const record = page.getByRole("dialog");
  await record.getByLabel("Ativo").fill("PETR4");
  await record.getByLabel("Quantidade").fill("100");
  await record.getByLabel("Preço").fill("30,50");
  await record.getByLabel("Data").fill("2026-09-15");
  await record.getByLabel("Custos (R$)").fill("4,90");
  await record.getByRole("button", { name: "Registrar execução" }).click();
  await expect(record).not.toBeVisible();

  await chooseFromPortfolioMenu(page, "Importar planilha da B3");
  const importDialog = page.getByRole("dialog");
  await importDialog.getByLabel("Planilha").setInputFiles(fixture);
  await importDialog.getByRole("button", { name: "Importar" }).click();

  const heading = importDialog.getByRole("heading", {
    name: "1 execução do arquivo parece já estar na carteira",
  });
  await expect(heading).toBeFocused();
  await expect(importDialog).toContainText("custos de R$");
  await expect(importDialog.getByRole("checkbox", { name: /^É a mesma execução/ })).toBeChecked();

  await page.setViewportSize({ width: 390, height: 844 });
  const sideways = await importDialog.evaluate(
    (element) => element.scrollWidth - element.clientWidth,
  );
  expect(sideways).toBe(0);

  await importDialog.getByRole("button", { name: "Importar", exact: true }).click();
  await expect(importDialog.getByText(/5 execuções importadas, 0 já estavam/)).toBeVisible();
  await expect(importDialog.getByText(/1 linha confirmada como execução/)).toBeVisible();

  await expect(
    importDialog.getByText("Ignoradas: 1 linha de exercício (confirme-a na liquidação pendente)"),
  ).toBeVisible();
  await expect(
    importDialog.getByRole("button", { name: "Importar", exact: true }),
  ).not.toBeVisible();
  await importDialog.getByRole("button", { name: "Concluir" }).click();
  await expect(importDialog).not.toBeVisible();

  await chooseFromPortfolioMenu(page, "Importar planilha da B3");
  await importDialog.getByLabel("Planilha").setInputFiles(fixture);
  await importDialog.getByRole("button", { name: "Importar" }).click();
  await expect(importDialog.getByText(/0 execuções importadas, 6 já estavam/)).toBeVisible();
  await importDialog.getByRole("button", { name: "Concluir" }).click();

  await expect(
    page.getByRole("checkbox", { name: "Selecionar execução PETR4 15/09/2026" }),
  ).toHaveCount(1);
});

test("a trade already imported is asked about when typed by hand and counted once", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.goto("/carteira");

  await page.getByRole("button", { name: "Importar planilha da B3" }).click();
  const importDialog = page.getByRole("dialog");
  await importDialog.getByLabel("Planilha").setInputFiles(fixture);
  await importDialog.getByRole("button", { name: "Importar" }).click();
  await importDialog.getByRole("button", { name: "Concluir" }).click();
  await expect(importDialog).not.toBeVisible();

  await page.getByRole("button", { name: "Registrar execução" }).click();
  const record = page.getByRole("dialog");
  await record.getByLabel("Ativo").fill("PETR4");
  await record.getByLabel("Quantidade").fill("100");
  await record.getByLabel("Preço").fill("30,50");
  await record.getByLabel("Data").fill("2026-09-15");
  await record.getByLabel("Custos (R$)").fill("4,90");
  await record.getByRole("button", { name: "Registrar execução" }).click();

  const heading = record.getByRole("heading", {
    name: "1 execução parece já ter vindo da planilha da B3",
  });
  await expect(heading).toBeFocused();
  await expect(record.getByLabel("Ativo")).toBeHidden();

  await page.setViewportSize({ width: 390, height: 844 });
  const sideways = await record.evaluate((element) => element.scrollWidth - element.clientWidth);
  expect(sideways).toBe(0);

  await record.getByRole("button", { name: "Voltar" }).click();
  await expect(record.getByLabel("Ativo")).toHaveValue("PETR4");
  await record.getByRole("button", { name: "Registrar execução" }).click();
  await expect(heading).toBeFocused();
  await record.getByRole("button", { name: "Registrar execução" }).click();
  await expect(record).not.toBeVisible();

  await expect(
    page.getByRole("checkbox", { name: "Selecionar execução PETR4 15/09/2026" }),
  ).toHaveCount(1);
});

test("a pending operation takes a fill, and a settlement dialog open before it is refused", async ({
  page,
  context,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  const lookup = await page.request.get("/api/e2e/expired-series", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(lookup.ok()).toBe(true);
  const series = (await lookup.json()) as ExpiredSeries;
  await page.goto("/carteira");

  const record = async (on: Page, side: "Compra" | "Venda") => {
    await on.getByRole("button", { name: "Registrar execução" }).click();
    const form = on.getByRole("dialog");
    await form.getByLabel("Ativo").fill(series.ticker);
    await form.getByRole("combobox", { name: "Lado" }).click();
    await on.getByRole("option", { name: side }).click();
    await form.getByLabel("Quantidade").fill("100");
    await form.getByLabel("Preço").fill(series.close.replace(".", ","));
    await form.getByLabel("Data").fill(series.session);
    await form.getByLabel("Custos (R$)").fill("0,00");
    await form.getByRole("button", { name: "Registrar execução" }).click();
    await expect(form).not.toBeVisible();
  };
  const select = new RegExp(`^Selecionar execução ${series.ticker}`);

  await record(page, "Compra");
  await page.getByRole("checkbox", { name: select }).check();
  await page.getByRole("button", { name: "Agrupar em nova operação" }).click();
  const pending = page.locator("section", { hasText: "Liquidação pendente" });
  await pending.getByRole("button", { name: "Revisar liquidação" }).click();
  const settlement = page.getByRole("dialog");
  for (const costs of await settlement.getByLabel(/^Custos /).all()) {
    await costs.fill("0,00");
  }

  const other = await context.newPage();
  await other.goto("/carteira");
  await record(other, "Venda");
  await other.getByRole("checkbox", { name: select }).check();
  await other.getByRole("combobox", { name: "Escolha uma operação aberta" }).click();
  await other.getByRole("option", { name: /liquidação pendente$/ }).click();
  await other.getByRole("button", { name: "Adicionar à operação" }).click();
  await expect(other.locator("section", { hasText: "Liquidação pendente" })).toHaveCount(0);

  await settlement.getByRole("button", { name: "Confirmar liquidação" }).click();
  await expect(settlement.getByRole("alert")).toHaveText(
    "A operação mudou desde a proposta. Feche esta janela para ver como ela ficou.",
  );
  await expect(settlement.getByRole("button", { name: "Confirmar liquidação" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(pending).toHaveCount(0);
});
