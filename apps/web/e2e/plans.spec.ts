import type { APIRequestContext, Page, Request } from "@playwright/test";

import { expect, skipTourWhenShown, test } from "./tour";

import { registerAndSignIn } from "./helpers";
import { isServerAction } from "./support";

// Same seed as radar.spec.ts and suggestions.spec.ts (#379): one PETR4 bull call spread
// suggestion at the newest ingested close.
const e2eSecret = process.env.E2E_SECRET;
const HEADLINE = "Trava de alta com calls em PETR4";

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the plan flow.");

// `page.route` does not see a request a service worker takes.
test.use({ serviceWorkers: "block" });

const PLAN_URL = /\/planos\/novo\?/;

function isRouterRefresh(request: Request): boolean {
  const headers = request.headers();
  return (
    request.method() === "GET" &&
    headers.rsc === "1" &&
    headers["next-router-prefetch"] === undefined &&
    PLAN_URL.test(request.url())
  );
}

// What a tab does when it comes back after five minutes (`ShellRefresher`).
async function refreshInBackground(page: Page): Promise<void> {
  const refreshed = page.waitForResponse((response) => isRouterRefresh(response.request()));
  await page.clock.setSystemTime(Date.now() + 6 * 60_000);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await (await refreshed).finished();
}

async function answerRefreshAtLaterClose(page: Page, atLaterClose: (body: string) => string) {
  await page.route(PLAN_URL, async (route) => {
    if (!isRouterRefresh(route.request())) {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    await route.fulfill({ response, body: atLaterClose(await response.text()) });
  });
}

async function seedSuggestion(
  page: Page,
  request: APIRequestContext,
  baseURL: string | undefined,
): Promise<string> {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  const seeded = await page.request.post("/api/e2e/seed-radar", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(seeded.status()).toBe(201);
  const { suggestionId } = (await seeded.json()) as { suggestionId: string | null };
  expect(suggestionId, "the engine should price the seeded spread").toBeTruthy();
  return suggestionId ?? "";
}

// A limit of R$ 2,00 per operation: not even one lot of the seeded spread fits it.
async function declareTinyCapital(page: Page): Promise<void> {
  await page.goto("/configuracoes/risco");
  await page.getByLabel("Capital declarado").fill("100,00");
  await page.getByLabel("Perda máxima por operação").fill("2");
  await page.getByLabel("Exposição máxima por operação").fill("1");
  await page.getByLabel("Máximo de operações abertas").fill("5");
  await page.getByLabel("Prêmio máximo comprado em opções").fill("5");
  await page.getByRole("button", { name: "Salvar perfil de risco" }).click();
  await expect(page.getByText("Perfil de risco salvo.")).toBeVisible();
}

async function openSuggestionPlan(page: Page, suggestionId: string) {
  await page.goto(`/planos/novo?sugestao=${suggestionId}`);
  await expect(page.getByText("Nada mudou ainda.")).toBeVisible();
  const summary = page.getByText(/Preços do fechamento de \d{2}\/\d{2}\/\d{4}\./);
  const text = await summary.innerText();
  const [, day = "", month = "", year = ""] = /(\d{2})\/(\d{2})\/(\d{4})\./.exec(text) ?? [];
  const nextYear = String(Number(year) + 1);
  const shown = `${day}/${month}/${year}`;
  const later = `${day}/${month}/${nextYear}`;
  // Same length, so the flight payload stays well formed.
  const atLaterClose = (body: string) =>
    body
      .replaceAll(`"session":"${year}-${month}-${day}"`, `"session":"${nextYear}-${month}-${day}"`)
      .replaceAll(shown, later);
  return { summary, text, shown, later, atLaterClose };
}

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
  await expect(execute.getByText("se não houve, digite 0,00.")).toBeVisible();
  for (const costs of await execute.getByLabel("Custos").all()) {
    await expect(costs).toHaveAttribute("required", "");
    await costs.fill("0,00");
  }
  await execute.getByRole("button", { name: "Registrar execuções" }).click();
  await expect(execute.getByRole("alert")).toContainText("Quantidade inválida");
  await page.keyboard.press("Escape");

  await page.goto("/diario");
  // The summary carries a trailing price-close clause with a live session date, so this
  // asserts the stable prefix instead of an exact match.
  await expect(
    page.getByText(
      /O Fetha montou essa Trava de alta com calls em PETR4 a partir da sugestão de hoje\./,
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
  await expect(page.getByRole("button", { name: "Voltar ao plano do Fetha" })).toBeVisible();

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
  await expect(page.getByRole("button", { name: "Voltar ao plano do Fetha" })).toBeVisible();

  await page.getByRole("button", { name: "Voltar ao plano do Fetha" }).click();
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

test("a background rebuild that fails leaves the plan and its edits on screen", async ({
  page,
  baseURL,
  request,
  context,
}) => {
  test.setTimeout(90_000);
  const suggestionId = await seedSuggestion(page, request, baseURL);
  await openSuggestionPlan(page, suggestionId);
  await page.getByRole("button", { name: "Um lote a mais" }).click();
  const edited = page.getByText(/^Lotes: \d+ → \d+$/);
  await expect(edited).toBeVisible();
  await expect(page.getByText("Reprecificando...")).toHaveCount(0);
  const change = await edited.innerText();

  const other = await context.newPage();
  await skipTourWhenShown(other);
  await declareTinyCapital(other);
  await other.close();
  await refreshInBackground(page);

  // The header's new capital shows the refreshed tree was applied.
  await expect(page.getByText("R$ 100,00")).toBeVisible();
  await expect(page.getByText(change, { exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Ordens" })).toBeVisible();
});

test("a newer close keeps the old plan and its date until the user rebuilds it", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);
  const suggestionId = await seedSuggestion(page, request, baseURL);
  const { summary, text, later, atLaterClose } = await openSuggestionPlan(page, suggestionId);
  await page.getByRole("button", { name: "Um lote a mais" }).click();
  const edited = page.getByText(/^Lotes: \d+ → \d+$/);
  await expect(edited).toBeVisible();
  await expect(page.getByText("Reprecificando...")).toHaveCount(0);

  await page.route(PLAN_URL, async (route) => {
    if (!isRouterRefresh(route.request())) {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    await route.fulfill({ response, body: atLaterClose(await response.text()) });
  });
  await refreshInBackground(page);

  await expect(page.getByText(`Já há um fechamento de ${later}.`)).toBeVisible();
  await expect(summary).toHaveText(text);
  await expect(edited).toBeVisible();
  await expect(page.getByRole("button", { name: "Um lote a mais" })).toBeDisabled();

  await page.unroute(PLAN_URL);
  await page.getByRole("button", { name: "Refazer o plano" }).click();
  await expect(page.getByText(`Já há um fechamento de ${later}.`)).toHaveCount(0);
  await expect(page.getByText("Nada mudou ainda.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Um lote a mais" })).toBeEnabled();
});

test("an adjustment answered at a newer close is not applied", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);
  const suggestionId = await seedSuggestion(page, request, baseURL);
  const { summary, text, later, atLaterClose } = await openSuggestionPlan(page, suggestionId);

  await page.route(PLAN_URL, async (route) => {
    if (!isServerAction(route)) {
      await route.fallback();
      return;
    }
    const response = await route.fetch();
    await route.fulfill({ response, body: atLaterClose(await response.text()) });
  });
  await page.getByRole("button", { name: "Um lote a mais" }).click();

  await expect(page.getByText(`Já há um fechamento de ${later}.`)).toBeVisible();
  await expect(page.getByText("Nada mudou ainda.")).toBeVisible();
  await expect(summary).toHaveText(text);
});

test("a suggestion over the risk limit says by how much and what to do next", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);
  const suggestionId = await seedSuggestion(page, request, baseURL);
  await declareTinyCapital(page);

  await page.goto(`/planos/novo?sugestao=${suggestionId}`);

  await expect(
    page.getByRole("heading", { name: "Esse plano não cabe no seu limite de risco" }),
  ).toBeVisible();
  await expect(page.getByText("R$ 2,00", { exact: true })).toBeVisible();
  await expect(page.getByText("Perda máxima de um lote", { exact: true })).toBeVisible();
  await expect(page.getByText("Perda máxima por operação", { exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Mudar o limite" })).toHaveAttribute(
    "href",
    "/configuracoes/risco",
  );
  await expect(page.getByRole("link", { name: "Abrir no montador" })).toHaveAttribute(
    "href",
    `/carteira/nova-operacao?sugestao=${suggestionId}`,
  );
  await expect(page.getByRole("link", { name: "Voltar para a sugestão" })).toHaveAttribute(
    "href",
    `/sugestoes/${suggestionId}`,
  );
});

test("a dragged strike stays where it was released while the plan is repriced", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);
  const suggestionId = await seedSuggestion(page, request, baseURL);
  await openSuggestionPlan(page, suggestionId);

  const handle = page.getByRole("slider", { name: "Compra de call, strike" });
  const sold = page.getByRole("slider", { name: "Venda de call, strike" });
  await handle.scrollIntoViewIfNeeded();
  const before = await handle.getAttribute("aria-valuenow");
  const from = await handle.boundingBox();
  const to = await sold.boundingBox();
  if (!from || !to) throw new Error("the strike handles have no box");

  let release = (): void => undefined;
  const held = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(PLAN_URL, async (route) => {
    if (!isServerAction(route)) {
      await route.fallback();
      return;
    }
    await held;
    await route.continue();
  });

  // Towards the sold strike: the nearest one the bought leg may take is the highest below it.
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, from.y + from.height / 2, { steps: 8 });
  await page.mouse.up();

  await expect(page.getByText("Reprecificando...")).toBeVisible();
  await expect(handle).not.toHaveAttribute("aria-valuenow", before ?? "");
  const chosen = await handle.getAttribute("aria-valuenow");

  release();
  await expect(page.getByText("Reprecificando...")).toHaveCount(0);
  await expect(handle).toHaveAttribute("aria-valuenow", chosen ?? "");
});

test("a save refused at a newer close says so and waits for the rebuild", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);
  const suggestionId = await seedSuggestion(page, request, baseURL);
  const { later, atLaterClose } = await openSuggestionPlan(page, suggestionId);

  await page.route(PLAN_URL, async (route) => {
    if (!isServerAction(route)) {
      await route.fallback();
      return;
    }
    // A fingerprint the server cannot match, so it refuses and writes nothing.
    const response = await route.fetch({
      postData: (route.request().postData() ?? "").replace(
        '"fingerprint":"',
        '"fingerprint":"stale|',
      ),
    });
    await route.fulfill({ response, body: atLaterClose(await response.text()) });
  });
  const save = page.getByRole("button", { name: "Salvar plano" });
  await save.click();

  await expect(page.getByText(`Já há um fechamento de ${later}.`)).toBeVisible();
  await expect(save).toBeDisabled();
});

test("a background build refused at a newer close still announces it", async ({
  page,
  baseURL,
  request,
  context,
}) => {
  test.setTimeout(90_000);
  const suggestionId = await seedSuggestion(page, request, baseURL);
  const { summary, text, later, atLaterClose } = await openSuggestionPlan(page, suggestionId);

  const other = await context.newPage();
  await skipTourWhenShown(other);
  await declareTinyCapital(other);
  await other.close();
  await answerRefreshAtLaterClose(page, atLaterClose);
  await refreshInBackground(page);

  await expect(page.getByText(`Já há um fechamento de ${later}.`)).toBeVisible();
  await expect(summary).toHaveText(text);
});

test("a newer close that lands in the middle of a drag leaves nothing of it behind", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);
  const suggestionId = await seedSuggestion(page, request, baseURL);
  const { later, atLaterClose } = await openSuggestionPlan(page, suggestionId);
  const handle = page.getByRole("slider", { name: "Compra de call, strike" });
  const sold = page.getByRole("slider", { name: "Venda de call, strike" });
  await handle.scrollIntoViewIfNeeded();
  const before = await handle.getAttribute("aria-valuenow");
  const from = await handle.boundingBox();
  const to = await sold.boundingBox();
  if (!from || !to) throw new Error("the strike handles have no box");
  await answerRefreshAtLaterClose(page, atLaterClose);

  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(to.x + to.width / 2, from.y + from.height / 2, { steps: 8 });
  const preview = page.getByText("Pré-visualização, ainda não é o valor oficial.");
  await expect(preview).toBeVisible();
  await refreshInBackground(page);
  await expect(page.getByText(`Já há um fechamento de ${later}.`)).toBeVisible();
  await page.mouse.up();

  await expect(preview).toHaveCount(0);
  await expect(page.getByText("Nada mudou ainda.")).toBeVisible();
  await expect(handle).toHaveAttribute("aria-disabled", "true");

  await page.unroute(PLAN_URL);
  await page.getByRole("button", { name: "Refazer o plano" }).click();
  await expect(handle).not.toHaveAttribute("aria-disabled", "true");
  await expect(handle).toHaveAttribute("aria-valuenow", before ?? "");
  await expect(preview).toHaveCount(0);
  await expect
    .poll(async () => Math.abs(((await handle.boundingBox())?.x ?? 0) - from.x))
    .toBeLessThan(1);
});
