import { expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";
import { isServerAction } from "./support";

// Same seed as radar.spec.ts and suggestions.spec.ts (#379): one PETR4 bull call spread
// suggestion at the newest ingested close.
const e2eSecret = process.env.E2E_SECRET;
const HEADLINE = "Trava de alta com calls em PETR4";

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the plan flow.");

// `page.route` does not see a request a service worker takes.
test.use({ serviceWorkers: "block" });

test("build a plan from a suggestion, save it, and decide on it from the portfolio", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const seeded = await page.request.post("/api/e2e/seed-radar", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(seeded.status()).toBe(201);
  const { suggestionId } = (await seeded.json()) as { suggestionId: string | null };
  expect(suggestionId, "the engine should price the seeded spread").toBeTruthy();

  await page.goto("/");
  const panel = page.getByTestId("today-suggestions");
  const card = panel.getByRole("article", { name: HEADLINE });
  await expect(card).toBeVisible();

  await card.getByRole("link", { name: "Montar plano" }).click();
  await expect(page).toHaveURL(new RegExp(`/planos/novo\\?sugestao=${suggestionId ?? ""}$`));

  await expect(page.getByRole("heading", { name: "Plano de operação" })).toBeVisible();
  // Exact match (the exit rule text "a perda chega a 50% da perda máxima" would otherwise also
  // match "Perda máxima"'s own substring).
  await expect(page.getByText("Perda máxima", { exact: true })).toBeVisible();
  await expect(page.getByText("Ganho máximo", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ordens" })).toBeVisible();
  await expect(page.getByRole("cell", { name: /Call de PETR4, strike R\$/ })).toHaveCount(2);
  await expect(page.getByRole("heading", { name: "Regras" })).toBeVisible();

  await page.getByRole("button", { name: "Salvar plano" }).click();
  await expect(page.getByText("Plano salvo.")).toBeVisible();

  // The saved plan's own analysis entry point: the dialog trigger appears next to the save
  // confirmation, and opening it offers to request a first analysis.
  await page.getByRole("button", { name: "Análise" }).click();
  await expect(page.getByRole("button", { name: "Pedir análise" })).toBeVisible();
  await page.keyboard.press("Escape");

  // Saving a plan records its own "enter" decision in the same transaction (ADR-0079): the
  // portfolio row already shows it, no DecisionBar left to fill in.
  await page.getByRole("link", { name: "Ir para a carteira" }).click();
  await expect(page).toHaveURL(/\/carteira$/);
  const row = page.getByRole("row", { name: /PETR4/ });
  await expect(row).toBeVisible();
  await expect(row.getByText(/^Entrar · /)).toBeVisible();

  await row.getByRole("button", { name: "Executei" }).click();
  const execute = page.getByRole("dialog", { name: "Registrar as execuções" });
  await execute.getByLabel("Quantidade").first().fill("1,5");
  for (const price of await execute.getByLabel("Preço de execução").all()) {
    await price.fill("1,00");
  }
  await execute.getByRole("button", { name: "Registrar execuções" }).click();
  await expect(execute.getByRole("alert")).toContainText("Quantidade inválida");
  await page.keyboard.press("Escape");

  await page.goto("/diario");
  // The summary carries a trailing price-close clause with a live session date, so this
  // asserts the stable prefix instead of an exact match.
  await expect(
    page.getByText(
      /A Fetha montou essa Trava de alta com calls em PETR4 a partir da sugestão de hoje\./,
    ),
  ).toBeVisible();
});

// Ticket #380: the strike ← → buttons are the keyboard/phone alternative to dragging a handle
// on the payoff chart, mandatory rather than a fallback (the range input underneath answers the
// same step for a mouse or an arrow key). Scoped with `.first()` for strict mode: both of the
// spread's two call legs render their own "Aumentar o strike" button with the same label.
test("adjust a plan's strike with the keyboard buttons, see what changed, then save", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const seeded = await page.request.post("/api/e2e/seed-radar", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(seeded.status()).toBe(201);
  const { suggestionId } = (await seeded.json()) as { suggestionId: string | null };
  expect(suggestionId, "the engine should price the seeded spread").toBeTruthy();

  await page.goto(`/planos/novo?sugestao=${suggestionId ?? ""}`);
  await expect(page.getByRole("heading", { name: "Plano de operação" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ajustar o plano" })).toBeVisible();
  await expect(page.getByText("Nada mudou ainda.")).toBeVisible();

  const increaseStrike = page.getByRole("button", { name: "Aumentar o strike" }).first();
  await expect(increaseStrike).toBeEnabled();
  await increaseStrike.click();

  // "O que mudou" (what changed from Fetha's own plan) now lists the edit, and the reset button
  // to go back to Fetha's plan appears alongside it.
  await expect(page.getByText("Nada mudou ainda.")).toBeHidden();
  await expect(page.getByRole("button", { name: "Voltar ao plano da Fetha" })).toBeVisible();

  // Waits for the server's own reprice (ADR-0079: the client preview is never official) to land
  // before saving, so the save button carries the edited plan's own fingerprint.
  await expect(page.getByText("Reprecificando...")).toHaveCount(0);

  await page.getByRole("button", { name: "Salvar plano" }).click();
  await expect(page.getByText("Plano salvo.")).toBeVisible();
});

// Ticket #380: the handle itself lives on the payoff chart's own price axis, not only in the
// ← → buttons tested above — `role="slider"` plus a per-leg `aria-label` (the buy and sell legs
// of this spread get distinct labels, "Compra de call, strike" / "Venda de call, strike", so
// `getByRole` is strict-mode-safe without `.first()`) makes it focusable and operable by
// keyboard alone.
test("move a strike with the payoff chart's own handle, then see what changed and reset", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const seeded = await page.request.post("/api/e2e/seed-radar", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(seeded.status()).toBe(201);
  const { suggestionId } = (await seeded.json()) as { suggestionId: string | null };
  expect(suggestionId, "the engine should price the seeded spread").toBeTruthy();

  await page.goto(`/planos/novo?sugestao=${suggestionId ?? ""}`);
  await expect(page.getByRole("heading", { name: "Plano de operação" })).toBeVisible();
  await expect(page.getByText("Nada mudou ainda.")).toBeVisible();

  const handle = page.getByRole("slider", { name: "Compra de call, strike" });
  await expect(handle).toBeVisible();
  await handle.focus();
  await page.keyboard.press("ArrowRight");

  await expect(page.getByText("Nada mudou ainda.")).toBeHidden();
  await expect(page.getByRole("button", { name: "Voltar ao plano da Fetha" })).toBeVisible();

  await page.getByRole("button", { name: "Voltar ao plano da Fetha" }).click();
  await expect(page.getByText("Nada mudou ainda.")).toBeVisible();
});

test("add a lot with the stepper, see what changed, then save", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const seeded = await page.request.post("/api/e2e/seed-radar", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(seeded.status()).toBe(201);
  const { suggestionId } = (await seeded.json()) as { suggestionId: string | null };
  expect(suggestionId, "the engine should price the seeded spread").toBeTruthy();

  await page.goto(`/planos/novo?sugestao=${suggestionId ?? ""}`);
  await expect(page.getByRole("heading", { name: "Plano de operação" })).toBeVisible();
  await expect(page.getByText("Nada mudou ainda.")).toBeVisible();

  await page.getByRole("button", { name: "Um lote a mais" }).click();

  await expect(page.getByText("Nada mudou ainda.")).toBeHidden();
  await expect(page.getByText("Reprecificando...")).toHaveCount(0);

  await page.getByRole("button", { name: "Salvar plano" }).click();
  await expect(page.getByText("Plano salvo.")).toBeVisible();
});

test("move to a different expiry chip, see what changed, then save", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const seeded = await page.request.post("/api/e2e/seed-radar", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(seeded.status()).toBe(201);
  const { suggestionId } = (await seeded.json()) as { suggestionId: string | null };
  expect(suggestionId, "the engine should price the seeded spread").toBeTruthy();

  await page.goto(`/planos/novo?sugestao=${suggestionId ?? ""}`);
  await expect(page.getByRole("heading", { name: "Plano de operação" })).toBeVisible();
  await expect(page.getByText("Nada mudou ainda.")).toBeVisible();

  const expiryLabel = page.getByText("Vencimento", { exact: true });
  await expect(expiryLabel).toBeVisible();
  const chips = page.locator("button", { hasText: /^\d{2}\/\d{2}\/\d{4}$/ });
  const chipCount = await chips.count();
  test.skip(chipCount < 2, "needs a second traded, in-window expiry to switch to");

  await chips.nth(1).click();

  await expect(page.getByText("Nada mudou ainda.")).toBeHidden();
  await expect(page.getByText("Reprecificando...")).toHaveCount(0);

  await page.getByRole("button", { name: "Salvar plano" }).click();
  await expect(page.getByText("Plano salvo.")).toBeVisible();
});

test("build a plan from the asset page's own view question and see its orders", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  await page.goto("/ativos/PETR4");
  await expect(page.getByRole("heading", { name: "O que você espera de PETR4?" })).toBeVisible();
  await page.getByRole("radio", { name: "Que suba" }).click();
  await page.getByRole("button", { name: "Montar plano" }).click();

  await expect(page).toHaveURL(/\/planos\/novo\?ticker=PETR4&view=up$/);
  await expect(page.getByRole("heading", { name: "Plano de operação" })).toBeVisible();
  await expect(page.getByText("Perda máxima", { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ordens" })).toBeVisible();
  await expect(page.getByRole("row").filter({ hasText: "PETR4" }).first()).toBeVisible();
});

test("save state follows the plan on screen, a bare plan page asks, and the layout holds", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const seeded = await page.request.post("/api/e2e/seed-radar", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(seeded.status()).toBe(201);
  const { suggestionId } = (await seeded.json()) as { suggestionId: string | null };
  expect(suggestionId, "the engine should price the seeded spread").toBeTruthy();

  await page.goto(`/planos/novo?sugestao=${suggestionId ?? ""}`);
  const save = page.getByRole("button", { name: "Salvar plano" });
  await save.click();
  await expect(page.getByText("Plano salvo.")).toBeVisible();

  await page.getByRole("button", { name: "Um lote a mais" }).click();
  await expect(page.getByText("Plano salvo.")).toHaveCount(0);
  await expect(
    page.getByText("Uma versão anterior deste plano já está na carteira."),
  ).toBeVisible();
  await expect(save).toBeEnabled();

  const actions = "**/planos/novo*";
  await page.route(actions, (route) => (isServerAction(route) ? route.abort() : route.fallback()));
  await save.click();
  await expect(page.getByText(/^Não deu para confirmar se o plano foi salvo/)).toBeVisible();
  await expect(save).toBeEnabled();

  await page.unroute(actions);
  await save.click();
  await expect(page.getByText("Plano salvo.")).toBeVisible();

  await page.goto("/planos/novo");
  await page.getByRole("textbox", { name: "Ativo", exact: true }).fill("PETR4");
  await page.getByRole("radio", { name: "Sobe" }).click();
  await page.getByRole("button", { name: "Montar plano" }).click();
  await expect(page).toHaveURL(/\/planos\/novo\?ticker=PETR4&view=up$/);
  await expect(page.getByRole("heading", { name: "Ordens" })).toBeVisible();

  const panel = (heading: string | RegExp) =>
    page.locator("section").filter({ has: page.getByRole("heading", { name: heading }) });
  const chart = panel(/^Resultado no vencimento/);
  const adjust = panel("Ajustar o plano");

  await page.setViewportSize({ width: 1920, height: 1080 });
  await expect
    .poll(async () => {
      const left = await chart.boundingBox();
      const right = await adjust.boundingBox();
      if (!left || !right) return false;
      return (
        right.x >= left.x + left.width &&
        right.y < left.y + left.height &&
        left.y < right.y + right.height
      );
    })
    .toBe(true);

  await page.setViewportSize({ width: 390, height: 844 });
  await expect
    .poll(() =>
      page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    )
    .toBeLessThanOrEqual(0);
});
