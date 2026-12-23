import { expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";

// PETR4 trades in every session owner.setup.ts ingests (see watchlist.spec.ts). How many
// readings it has depends on how much history the preview holds, so this checks that every
// reading row and the next steps render, not which label each one reads.
const e2eSecret = process.env.E2E_SECRET;
const TICKER = "PETR4";

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the asset reading flow.");

test("add an asset, open its page, see its reading and the next steps", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  await page.getByRole("button", { name: "Adicionar ativo" }).click();
  await page.getByPlaceholder("Buscar pelo código").fill(TICKER);
  await page.getByRole("option", { name: TICKER, exact: true }).click();

  const row = page.getByRole("row", { name: new RegExp(TICKER) });
  await expect(row).toBeVisible();
  await expect(page.getByTestId("no-active-strategy")).toBeVisible();

  await row.getByRole("link", { name: TICKER }).click();
  await expect(page).toHaveURL(new RegExp(`/ativos/${TICKER}`));

  const reading = page.locator('[data-tour="asset-reading"]');
  await expect(reading).toBeVisible();
  for (const name of [
    "Tendência",
    "Força (RSI 14)",
    "Oscilação diária (ATR 14)",
    "Volatilidade implícita",
    "Opções",
  ]) {
    await expect(reading.getByText(name, { exact: true })).toBeVisible();
  }

  // The candles are too few for a level or a figure; what the panel says of it depends on how much
  // of the calendar the database holds.
  const chartReadings = page.locator("#leituras");
  await expect(
    chartReadings.getByRole("heading", { name: "Leituras do gráfico", exact: true }),
  ).toBeVisible();
  await expect(
    chartReadings
      .getByText(
        /Ainda não há histórico suficiente|Nenhuma leitura no último fechamento|Quem lê gráfico/,
      )
      .first(),
  ).toBeVisible();

  const nextSteps = page.locator('[data-tour="asset-next-steps"]');
  await expect(nextSteps.getByText("Está na sua watchlist", { exact: false })).toBeVisible();
  await expect(
    nextSteps.getByText("Nenhuma estratégia ativa olha este ativo", { exact: false }),
  ).toBeVisible();

  await nextSteps.getByRole("link", { name: "Abrir o montador" }).click();
  await expect(page).toHaveURL(new RegExp(`/carteira/nova-operacao\\?ticker=${TICKER}`));
  await expect(page.getByLabel("Ativo-objeto", { exact: false })).toHaveValue(TICKER);
});

// The preview's short history holds no recipe for sure, so this stops at the summary and at the
// fold naming a condition, never at a card.
test("ask for the operations of an asset on demand, also on a phone", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/ativos/${TICKER}`);

  const operations = page.getByTestId("asset-operations");
  await expect(operations.getByRole("heading", { name: `Operações para ${TICKER}` })).toBeVisible();
  await expect(operations.getByTestId("asset-operations-summary")).toHaveCount(0);

  await operations.getByRole("button", { name: "Ver operações possíveis" }).click();
  await expect(operations.getByTestId("asset-operations-summary")).toContainText(
    "receitas conferidas",
    { timeout: 45_000 },
  );

  const fold = operations.getByTestId("asset-operations-out").first();
  await fold.getByRole("button", { name: /Não valem hoje|Não deu para conferir/ }).click();
  await expect(fold.getByText(/(Falhou|Falta dado):/).first()).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(overflow).toBeLessThanOrEqual(0);
});

// What the card's "Abrir no simulador" opens: the server prices the recipe's lot again and fills it.
test("open a recipe's operation in the builder", async ({ page, baseURL, request }) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.goto(`/carteira/nova-operacao?ticker=${TICKER}&receita=bull-call-spread-low-iv`);

  await expect(page.getByLabel("Ativo-objeto", { exact: false })).toHaveValue(TICKER);
  await expect(page.getByLabel("Instrumento 1")).toContainText("PETR");
  await expect(page.getByLabel("Instrumento 2")).toContainText("PETR");
  await expect(page.getByLabel("Quantidade 1")).toHaveValue("100");
});
