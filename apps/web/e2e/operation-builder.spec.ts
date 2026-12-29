import { expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";
import { isServerAction } from "./support";

// Runs by hand against a Vercel preview deployment; see apps/web/e2e/README.md.
// PETR4's daily closing chain is ingested reference data (#12): this spec
// depends on it having at least one put and one call series, which nightly
// ingestion guarantees for a liquid underlying like PETR4.
const e2eSecret = process.env.E2E_SECRET;

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the operation builder flow.");

// `page.route` does not see a request a service worker takes.
test.use({ serviceWorkers: "block" });

test("prices without a risk profile and shows the chip linking to settings", async ({
  page,
  request,
  baseURL,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  await page.goto("/carteira/nova-operacao");
  await page.getByLabel("Estrutura").click();
  await page.getByRole("option", { name: "Compra de ação" }).click();

  const underlyingField = page.getByLabel("Ativo-objeto");
  await underlyingField.fill("PETR4");
  await underlyingField.blur();

  const chip = page.getByText("sem perfil de risco");
  await expect(chip).toBeVisible();

  await page.getByRole("button", { name: "Precificar" }).click();
  await expect(page.getByText("Prêmio líquido")).toBeVisible();
  await expect(page.getByText("sem perfil de risco")).toBeVisible();

  await chip.locator("xpath=ancestor::a").click();
  await expect(page).toHaveURL(/\/configuracoes\/risco$/);
});

test("build a collar on PETR4, see the breach warning, and save it", async ({
  page,
  request,
  baseURL,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  // A tiny declared capital against real premiums guarantees the collar
  // breaches maxExposurePerOperation, so the RiskNotice is deterministic
  // regardless of the day's actual PETR4 price.
  await page.goto("/configuracoes/risco");
  await page.getByLabel("Capital declarado").fill("100,00");
  await page.getByLabel("Perda máxima por operação").fill("2");
  await page.getByLabel("Exposição máxima por operação").fill("1");
  await page.getByLabel("Máximo de operações abertas").fill("5");
  await page.getByLabel("Prêmio máximo comprado em opções").fill("5");
  await page.getByRole("button", { name: "Salvar perfil de risco" }).click();
  await expect(page.getByText("Perfil de risco salvo.")).toBeVisible();

  await page.goto("/carteira/nova-operacao");

  // A risk profile is declared above, so the chip must not be visible even
  // before pricing: a regression that always shows
  // it must fail this assertion, not just the inverse one in the other test.
  await expect(page.getByText("sem perfil de risco")).not.toBeVisible();

  await page.getByLabel("Estrutura").click();
  await page.getByRole("option", { name: "Collar" }).click();

  const underlyingField = page.getByLabel("Ativo-objeto");
  await underlyingField.fill("PETR4");
  await underlyingField.blur();

  // The picker lists every listed series, traded or not (#22); only a
  // series that actually carries a last price can be priced by the engine,
  // so the spec must not rely on `.first()` alone (#22).
  // Within the priceable options, each dropdown is still ordered by
  // ascending strike (LegsTable's stable sort), so the lowest-strike
  // priceable put (an OTM protective put, below spot) paired with the
  // highest-strike priceable call (an OTM covered call, above spot) is
  // both a realistic collar and the only pairing the catalog's
  // strikeRank ordering (put < call) can accept regardless of the day's
  // actual chain (defect found running this spec against preview: picking
  // the lowest strike for both legs can put the call under the put and
  // fail save-time structure validation even though pricing succeeds).
  await page.getByLabel("Instrumento 2").click();
  await page.getByRole("option").filter({ hasNotText: "sem negócios" }).first().click();
  await page.getByLabel("Instrumento 3").click();
  await page.getByRole("option").filter({ hasNotText: "sem negócios" }).last().click();

  await page.getByRole("button", { name: "Precificar" }).click();

  await expect(page.getByText("Prêmio líquido")).toBeVisible();

  // A laptop-width screen fits the whole legs table beside the results column, with strikes and
  // expiries in pt-BR, instead of a centered column that scrolls the table sideways.
  await page.setViewportSize({ width: 1440, height: 900 });
  const legsTable = page.locator('[data-slot="table-container"]').first();
  await expect
    .poll(() => legsTable.evaluate((element) => element.scrollWidth - element.clientWidth))
    .toBeLessThanOrEqual(1);
  await expect(legsTable.getByRole("cell", { name: /^\d{2}\/\d{2}\/\d{4}$/ })).toHaveCount(2);

  // A wide monitor gets a wider payoff chart, not a taller one, with the y labels left of the axis.
  await page.setViewportSize({ width: 2560, height: 1440 });
  const payoff = page.getByRole("img", { name: "Resultado no vencimento" });
  await expect.poll(async () => (await payoff.boundingBox())?.height ?? 0).toBeLessThanOrEqual(420);
  const axisLineX = (await payoff.locator(".visx-axis-left .visx-axis-line").boundingBox())?.x ?? 0;
  const labelRights = await payoff
    .locator(".visx-axis-left .visx-axis-tick text")
    .evaluateAll((labels) => labels.map((label) => label.getBoundingClientRect().right));
  expect(labelRights.length).toBeGreaterThan(0);
  for (const right of labelRights) {
    expect(right).toBeLessThanOrEqual(axisLineX);
  }

  // A tablet-width screen stacks the results under the work instead of squeezing both.
  await page.setViewportSize({ width: 900, height: 1200 });
  await expect
    .poll(async () => {
      const table = await legsTable.boundingBox();
      const results = await page.getByText("Prêmio líquido").boundingBox();
      return table && results ? results.y - (table.y + table.height) : -1;
    })
    .toBeGreaterThan(0);

  await expect(page.getByRole("alert", { name: "Limite excedido" })).toContainText(
    "Limite excedido",
  );

  // Post-pricing too (the `pricing.notes` branch of the chip's own
  // visibility check, not just the pre-pricing `hasRiskProfile` one).
  await expect(page.getByText("sem perfil de risco")).not.toBeVisible();

  // The breach is re-confirmed against a fresh re-pricing before it is
  // ever persisted, but since the fresh breach set
  // matches the one the user is already looking at, the click that says
  // "record anyway" both re-prices and saves in one step (defect found in
  // E2E against preview: the two-step confirm must not make a breached
  // save unreachable).
  const recordAnyway = page.getByRole("button", { name: "Registrar mesmo assim" });
  await recordAnyway.click();
  await expect(page.getByText("Operação salva.")).toBeVisible();
});

test("a quantity typed with a thousands dot is one thousand, and an invalid one says so", async ({
  page,
  request,
  baseURL,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  await page.goto("/carteira/nova-operacao");
  await page.getByLabel("Estrutura").click();
  await page.getByRole("option", { name: "Compra de ação" }).click();
  const underlyingField = page.getByLabel("Ativo-objeto");
  await underlyingField.fill("PETR4");
  await underlyingField.blur();

  const quantity = page.getByLabel("Quantidade 1");
  await quantity.fill("");
  await quantity.pressSequentially("1.00");
  await quantity.blur();
  await expect(quantity).toHaveValue("1.00");
  await expect(quantity).toHaveAttribute("aria-invalid", "true");
  await page.getByRole("button", { name: "Precificar" }).click();
  await expect(page.getByText("Prêmio líquido")).toHaveCount(0);
  const invalid = page.locator('[data-slot="alert"]').filter({ hasText: "Quantidade inválida" });
  await expect(invalid).toBeVisible();

  await quantity.fill("1.000");
  await expect(quantity).toHaveAttribute("aria-invalid", "false");
  await expect(invalid).toHaveCount(0);
  await page.getByRole("button", { name: "Precificar" }).click();
  await expect(page.getByText("Prêmio líquido")).toBeVisible();
});

test("the risk form says it could not save when the network fails", async ({
  page,
  request,
  baseURL,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.goto("/configuracoes/risco");
  await page.getByLabel("Capital declarado").fill("10.000,00");
  await page.route("**/configuracoes/risco", (route) =>
    route.request().method() === "POST" ? route.abort() : route.continue(),
  );
  await page.getByRole("button", { name: "Salvar perfil de risco" }).click();
  await expect(page.getByText("Não foi possível salvar agora. Tente de novo.")).toBeVisible();
});

test("survives a failed chain load, a superseded price and an untouched underlying", async ({
  page,
  request,
  baseURL,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.goto("/carteira/nova-operacao");

  await expect(page.getByLabel("Estrutura")).toContainText("Compra de call");

  const actions = "**/carteira/nova-operacao*";
  await page.route(actions, (route) => (isServerAction(route) ? route.abort() : route.fallback()));

  const underlyingField = page.getByLabel("Ativo-objeto");
  await underlyingField.fill("PETR4");
  await underlyingField.blur();
  await expect(page.getByText("Não foi possível carregar as séries de PETR4.")).toBeVisible();

  await page.unroute(actions);
  await page.getByRole("button", { name: "Tentar de novo" }).click();
  await expect(page.getByText("Não foi possível carregar as séries de PETR4.")).toHaveCount(0);

  const instrument = page.getByLabel("Instrumento 1");
  await instrument.click();
  await page.getByRole("option").filter({ hasNotText: "sem negócios" }).first().click();

  const quantity = page.getByLabel("Quantidade 1");
  await quantity.fill("");
  await expect(quantity).toHaveValue("");
  await quantity.pressSequentially("1.000");
  await quantity.blur();
  await expect(quantity).toHaveValue("1.000");

  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(actions, async (route) => {
    if (!isServerAction(route)) {
      await route.fallback();
      return;
    }
    await held;
    await route.continue();
  });

  const priceButton = page.getByRole("button", { name: "Precificar", exact: true });
  await priceButton.click();
  await expect(page.getByRole("button", { name: "Precificando…" })).toBeDisabled();
  await quantity.fill("300");
  await expect(priceButton).toBeEnabled();

  const answered = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" && response.url().includes("nova-operacao"),
  );
  release();
  await (await answered).finished();
  await expect(page.getByText("Prêmio líquido")).toHaveCount(0);

  await page.unroute(actions);
  await priceButton.click();
  await expect(page.getByText("Prêmio líquido")).toBeVisible();

  await underlyingField.focus();
  await underlyingField.blur();
  await expect(page.getByText("Prêmio líquido")).toBeVisible();
  await expect(instrument).toContainText("PETR");
  await expect(quantity).toHaveValue("300");
});
