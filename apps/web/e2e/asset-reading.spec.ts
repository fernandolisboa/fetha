import { closeTourOnceShown, expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";
import { refreshInBackground } from "./support";

// PETR4 trades in every session owner.setup.ts ingests (see watchlist.spec.ts). How many
// readings it has depends on how much history the preview holds, so this checks that every
// reading row and the follow panel render, not which label each one reads.
const e2eSecret = process.env.E2E_SECRET;
const TICKER = "PETR4";

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the asset reading flow.");

test("add an asset, open its page, see its reading and where to go from it", async ({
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
  // This page's own tour opens 600ms after load and would cover the last click.
  await closeTourOnceShown(page);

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

  // The seed holds too few candles for a range; a longer database shows it.
  const expectedRange = page.locator("#faixa-esperada");
  await expect(
    expectedRange.getByRole("heading", { name: "Faixa esperada", exact: true }),
  ).toBeVisible();
  await expect(
    expectedRange.getByText(/Ainda não dá para calcular|Até onde o preço costuma ir/),
  ).toBeVisible();

  // Which expiries and strikes traded depends on the session the database holds; the panel, its
  // date and the way to the full list do not.
  const options = page.locator("#opcoes");
  await expect(options.getByRole("heading", { name: `Opções de ${TICKER}` })).toBeVisible();
  await expect(options.getByText(/Todos os preços são desse pregão|teve negócio em/)).toBeVisible();
  await expect(
    options.getByRole("link", { name: "Buscar todas as séries no montador" }),
  ).toHaveAttribute("href", `/carteira/nova-operacao?ticker=${TICKER}`);

  const follow = page.locator('[data-tour="asset-next-steps"]');
  await expect(follow.getByRole("heading", { name: "Acompanhar", exact: true })).toBeVisible();
  await expect(follow.getByText("Está na sua watchlist", { exact: false })).toBeVisible();
  await expect(
    follow.getByText("Nenhuma estratégia ativa olha este ativo", { exact: false }),
  ).toBeVisible();

  const chart = page.locator('[data-tour="asset-chart"]');
  await expect(chart.getByRole("tablist", { name: "Preço" })).toBeVisible();
  const expectation = page.locator("#expectativa");
  const panels = [chart, expectation, reading, follow, chartReadings, options, expectedRange];
  const boxes = () =>
    Promise.all(
      panels.map(async (panel) => {
        const box = await panel.boundingBox();
        if (!box) throw new Error("a panel of the asset page is not on screen");
        return { ...box, right: box.x + box.width, bottom: box.y + box.height };
      }),
    );

  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(async () => {
    const [chartBox, expectBox, readingBox, followBox, ...full] = await boxes();
    for (const side of [readingBox, followBox]) {
      expect(side?.x).toBeGreaterThanOrEqual(chartBox?.right ?? Infinity);
    }
    expect(expectBox?.x).toBe(chartBox?.x);
    expect(expectBox?.y).toBeGreaterThanOrEqual(chartBox?.bottom ?? Infinity);
    for (const below of full) {
      expect(below.y).toBeGreaterThanOrEqual(expectBox?.bottom ?? Infinity);
    }
  }).toPass();

  const sectionNav = page.getByRole("navigation", { name: "Seções da página" });
  await expect(sectionNav).toBeHidden();

  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect(async () => {
    const gaps = await page.evaluate(() => {
      const rows = new Set(
        [...document.querySelectorAll("main [data-column]")].map((column) => column.parentElement),
      );
      return [...rows].map((row) => {
        const bottoms = [...(row?.querySelectorAll(":scope > [data-column]") ?? [])].map(
          (column) => column.lastElementChild?.getBoundingClientRect().bottom ?? 0,
        );
        return Math.max(...bottoms) - Math.min(...bottoms);
      });
    });
    expect(gaps.length).toBeGreaterThan(0);
    for (const gap of gaps) expect(gap).toBeLessThanOrEqual(1080);
    const height = await page.evaluate(() => document.documentElement.scrollHeight);
    expect(height).toBeLessThanOrEqual(2600);
  }).toPass();

  await page.setViewportSize({ width: 390, height: 844 });
  await expect(async () => {
    const stacked = await boxes();
    for (const [index, below] of stacked.slice(1).entries()) {
      expect(below.y).toBeGreaterThanOrEqual(stacked[index]?.bottom ?? Infinity);
    }
  }).toPass();

  await sectionNav.getByRole("link", { name: "Opções", exact: true }).click();
  await expect(page).toHaveURL(/#opcoes$/);
  await expect(async () => {
    const navBox = await sectionNav.boundingBox();
    const optionsBox = await options.boundingBox();
    expect(navBox?.y).toBeGreaterThanOrEqual(0);
    expect(optionsBox?.y).toBeGreaterThanOrEqual((navBox?.y ?? 0) + (navBox?.height ?? 0));
    expect(optionsBox?.y).toBeLessThan(844 / 2);
  }).toPass();
  await expect(sectionNav.locator("[aria-current]")).toHaveText("Opções");
  const spill = await page.evaluate(() => ({
    page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    sections: [...document.querySelectorAll("main section")].filter(
      (panel) => panel.getBoundingClientRect().right > window.innerWidth,
    ).length,
  }));
  expect(spill).toEqual({ page: 0, sections: 0 });
  await page.setViewportSize({ width: 1440, height: 900 });

  await expectation.getByRole("link", { name: /Abrir o montador/ }).click();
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

  const expectation = page.locator("#expectativa");
  await expect(
    expectation.getByRole("heading", { name: `O que você espera de ${TICKER}?` }),
  ).toBeVisible();
  const operations = expectation.getByTestId("asset-operations");
  await expect(operations.getByTestId("asset-operations-summary")).toHaveCount(0);
  const check = expectation.getByRole("button", { name: "Conferir as receitas" });
  await expect(check).toBeDisabled();

  await expectation.getByRole("radio", { name: "Não sei" }).click();
  await check.click();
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

test("a zoomed chart stays zoomed through a background refresh", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.goto(`/ativos/${TICKER}`);
  await closeTourOnceShown(page);

  const chart = page.locator('[data-tour="asset-chart"] .tv-lightweight-charts');
  await expect(chart).toBeVisible();
  // With the pointer away, so no crosshair is in the picture.
  const picture = async () => {
    await page.mouse.move(0, 0);
    return chart.screenshot();
  };
  const opening = await picture();

  await chart.hover();
  await page.mouse.wheel(0, -600);
  await expect.poll(async () => (await picture()).equals(opening)).toBe(false);
  const zoomed = await picture();

  await refreshInBackground(page, new RegExp(`/ativos/${TICKER}`));
  // Nothing on the page marks when React has committed the refreshed tree.
  await page.waitForTimeout(1_000);
  expect((await picture()).equals(zoomed)).toBe(true);
});
