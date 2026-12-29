import type { APIRequestContext, Page } from "@playwright/test";

import { expect, test } from "./tour";

import { registerAndSignIn, TEST_TIMEOUT_MS } from "./helpers";
import { FROM_SESSION, TO_SESSION } from "./sessions";

// Runs by hand against a Vercel preview deployment; see apps/web/e2e/README.md.
// owner.setup.ts ingests PETR4's candles for both sessions of the window
// below before this spec runs.
const e2eSecret = process.env.E2E_SECRET;
const TICKER = "PETR4";
const RUN_TIMEOUT_MS = 60_000;

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the backtest run-and-report flow.");

async function fillNewRun(
  page: Page,
  request: APIRequestContext,
  baseURL: string | undefined,
): Promise<void> {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  // A backtest run refuses to create without a declared risk profile (its
  // limits are the user's own, never a fabricated unconstrained default).
  await page.goto("/configuracoes/risco");
  await page.getByLabel("Capital declarado").fill("10.000,00");
  await page.getByRole("button", { name: "Salvar perfil de risco" }).click();
  await expect(page.getByText("Perfil de risco salvo.")).toBeVisible();

  await page.goto("/");
  await page.getByRole("button", { name: "Adicionar ativo" }).click();
  await page.getByPlaceholder("Buscar pelo código").fill(TICKER);
  await page.getByRole("option", { name: TICKER, exact: true }).click();
  await expect(page.getByRole("row", { name: new RegExp(TICKER) })).toBeVisible();

  const runId = `${String(Date.now())}-${String(Math.random()).slice(2, 8)}`;
  const strategyName = `Fechamento positivo ${runId}`;

  await page.goto("/estrategias");
  await page.getByRole("link", { name: "Nova estratégia" }).click();
  await page.getByLabel("Nome").fill(strategyName);

  // The editor defaults "Estrutura" to the catalog's first structure by
  // name, which is not necessarily this one and can carry strike legs that
  // block submission with an empty strike list; picking it explicitly keeps
  // this spec correct regardless of catalog contents or ordering.
  await page.getByRole("combobox", { name: "Estrutura" }).click();
  await page.getByRole("option", { name: "Compra de ação", exact: true }).click();

  // No exit rule: the editor warns and still saves.
  await expect(page.getByText(/^Sem regra de saída/).first()).toBeVisible();
  await page.getByRole("button", { name: "Criar estratégia" }).click();
  await expect(page).toHaveURL(/\/estrategias\/(?!nova$)[^/]+$/);

  await page.getByRole("link", { name: "Rodar backtest" }).click();
  await expect(page).toHaveURL(/\/backtests\/novo$/);

  await page.locator("label", { hasText: TICKER }).getByRole("checkbox").check();

  // getByLabel matches by substring: "De" also matches "Modelo de custos"
  // and "Limites de risco" further down this same form, and "Até" is one
  // word away from the same fate the moment a label containing "até"
  // appears. Exact keeps both queries tied to their own date input instead
  // of Playwright's strict-mode check picking that ambiguity up first.
  await page.getByLabel("De", { exact: true }).fill(FROM_SESSION);
  await page.getByLabel("Até", { exact: true }).fill(TO_SESSION);
}

test("run a backtest and open its report", async ({ page, baseURL, request }) => {
  test.setTimeout(TEST_TIMEOUT_MS);
  await fillNewRun(page, request, baseURL);

  // On a wide monitor the run form's fields flow across the page instead of one narrow column.
  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect
    .poll(async () => {
      const universeBox = await page.getByText("Universo", { exact: true }).boundingBox();
      const fromBox = await page.getByLabel("De", { exact: true }).boundingBox();
      return (fromBox?.x ?? 0) > (universeBox?.x ?? 0) + 200;
    })
    .toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });

  // The first chunk never reaches the server, and the page is left without "Parar".
  let held = false;
  await page.route("**/api/backtests/*/run", async (route) => {
    if (route.request().method() === "POST") {
      held = true;
      return;
    }
    await route.fallback();
  });
  await page.getByRole("button", { name: "Rodar backtest" }).click();

  await expect(page).toHaveURL(/\/backtests\/(?!novo$)[^/]+$/);
  await expect.poll(() => held).toBe(true);
  await page.unroute("**/api/backtests/*/run");
  await page.reload();

  // The run starts by itself on arrival and posts chunk after chunk to the end.
  await expect(page.getByText("Curva de patrimônio")).toBeVisible({ timeout: RUN_TIMEOUT_MS });
  await expect(page.getByText(/O CDI rendeu cerca de|Falta a taxa do CDI/).first()).toBeVisible();
  await expect(page.getByText("Capital inicial", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Dias de bolsa que entraram na conta.")).toBeVisible();
  // With no exit rule, any operation of this window is still open at its end.
  if ((await page.getByText("Nenhuma operação nesse período.").count()) === 0) {
    await expect(page.getByText("Em aberto no fim do período").first()).toBeVisible();
  }
  // visx's ParentSize clips the chart to its own measured box, so a chart
  // with no explicit height is in the DOM yet drawn 0px tall.
  const equityChart = page.getByRole("img", { name: "Curva de patrimônio" });
  await expect
    .poll(() => equityChart.evaluate((svg) => svg.parentElement?.clientHeight ?? 0))
    .toBeGreaterThan(0);

  // On a wide monitor the metrics sit beside the charts, and the y-axis labels fit inside the chart.
  await page.setViewportSize({ width: 1920, height: 1080 });
  const totalReturn = page.getByText("Retorno total", { exact: true });
  await expect
    .poll(async () => {
      const chartBox = await equityChart.boundingBox();
      const metricBox = await totalReturn.boundingBox();
      return (metricBox?.x ?? 0) > (chartBox?.x ?? 0) + (chartBox?.width ?? 0);
    })
    .toBe(true);
  const chartLeft = (await equityChart.boundingBox())?.x ?? 0;
  const valueTicks = equityChart.locator(".visx-axis-left .visx-axis-tick text");
  await expect(valueTicks).not.toHaveCount(0);
  for (const label of await valueTicks.all()) {
    expect((await label.boundingBox())?.x ?? -1).toBeGreaterThanOrEqual(chartLeft);
  }
  const dateTicks = equityChart.locator(".visx-axis-bottom .visx-axis-tick text");
  await expect(dateTicks.first()).toHaveText(/^\d{2}\/\d{2}\/\d{4}$/);
  // ParentSize re-measures on a debounce after the resize, so both boxes are read in one poll:
  // reading them one after the other can catch the chart before and its ticks after.
  await expect
    .poll(async () => {
      const chartBox = await equityChart.boundingBox();
      const lastTickBox = await dateTicks.last().boundingBox();
      return (
        (lastTickBox?.x ?? 0) + (lastTickBox?.width ?? 0) <=
        (chartBox?.x ?? 0) + (chartBox?.width ?? 0)
      );
    })
    .toBe(true);
});

test("a stopped run stays stopped after a reload and continues on request", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(TEST_TIMEOUT_MS);
  await fillNewRun(page, request, baseURL);

  // The first chunk is held so the run is still going when "Parar" is pressed; it is then
  // answered as a chunk that paused without reaching the server.
  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/backtests/*/run", async (route) => {
    if (route.request().method() !== "POST") {
      await route.fallback();
      return;
    }
    await held;
    await route.fulfill({
      json: { ok: true, status: "paused", sessionsDone: 0, sessionsTotal: 2 },
    });
  });

  await page.getByRole("button", { name: "Rodar backtest" }).click();
  await expect(page.getByRole("progressbar", { name: "Andamento da simulação" })).toBeVisible();
  await page.getByRole("button", { name: "Parar" }).click();
  await expect(page.getByText("Parando… a parte atual termina antes.")).toBeVisible();
  release();
  await expect(page.getByText("Parada no pregão 0 de 2.")).toBeVisible();

  await page.unroute("**/api/backtests/*/run");
  await page.reload();
  await expect(page.getByRole("button", { name: "Continuar" })).toBeVisible();
  await page.getByRole("button", { name: "Continuar" }).click();
  await expect(page.getByText("Curva de patrimônio")).toBeVisible({ timeout: RUN_TIMEOUT_MS });
});
