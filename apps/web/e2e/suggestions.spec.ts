import { expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";

// The preview's radar finds nothing on its own (too little history), so `/api/e2e/seed-radar`
// files PETR4 under the bull call spread recipe at its newest close, with the suggestion the
// engine prices for one lot of it (docs/adr/0067).
const e2eSecret = process.env.E2E_SECRET;
const HEADLINE = "Trava de alta com calls em PETR4";
const RATIONALE = "Sugestão do Fetha seguida no teste de ponta a ponta";

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the suggestions flow.");

test("see today's suggestion, open its recipe and record a decision on it", async ({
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
  await expect(page.getByTestId(/^home-(suggestions|assets)$/).first()).toHaveAttribute(
    "data-testid",
    "home-suggestions",
  );
  await expect(card.getByRole("table")).toContainText("100");

  // With an empty watchlist the panel has the row to itself (#534).
  const before = page.viewportSize();
  await page.setViewportSize({ width: 1920, height: 1080 });
  const width = async (testId: string) =>
    (await page.getByTestId(testId).boundingBox())?.width ?? 0;
  await expect(async () => {
    const row = await page
      .getByTestId("home-suggestions")
      .evaluate((element) => element.parentElement?.getBoundingClientRect().width ?? Infinity);
    expect(await width("home-suggestions")).toBe(row);
    expect(await width("home-assets")).toBe(row);
  }).toPass();
  if (before) await page.setViewportSize(before);

  await card.getByRole("button", { name: "Detalhes" }).click();
  await expect(card.getByText(/^A tese: /)).toBeVisible();

  // The engine's payoff at expiry beside the numbers; the read-out snaps to its own samples.
  const payoff = card.getByTestId("payoff-chart");
  await expect(payoff).toContainText(/Fechamento R\$ /);
  const plot = payoff.getByRole("img", { name: "Resultado no vencimento" });
  await expect(plot).toBeVisible();
  await plot.hover();
  await expect(payoff.getByTestId("payoff-readout")).toContainText(/Se fechar a R\$ /);
  await expect(payoff).toContainText("Perda máx. R$");

  // On a phone the chart goes under the numbers and nothing scrolls sideways.
  const desktop = page.viewportSize();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(plot).toBeVisible();
  const sideways = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(sideways).toBe(0);
  if (desktop) await page.setViewportSize(desktop);

  // The preview holds a few sessions, far short of the history the recipe's rule reads, so the
  // engine cannot evaluate it: the idea is dropped as not evaluable, never called stale.
  await page.getByRole("button", { name: "Obter sugestões" }).click();
  const summary = page.getByTestId("research-summary");
  await expect(summary).toContainText(/Olhei \d+ ideias? de \d+ preg(ão|ões)/);
  await expect(summary).toContainText("sem dados para avaliar a regra hoje");
  const research = page.getByTestId("research-result");
  await expect(research.getByText("Deixaram de valer")).toHaveCount(0);
  // The only idea is dropped as not evaluable, so there is nothing for Fetha to opine on: no model
  // call and no notice (docs/adr/0076). The no-key notice is covered by the research-opinion tests.
  await expect(page.getByTestId("research-notice")).toBeEmpty();
  await expect(
    research.getByRole("link", { name: "Declare o seu em Configurações" }),
  ).toBeVisible();

  await card.getByRole("link", { name: "Ver receita" }).click();
  await expect(page).toHaveURL(new RegExp(`/sugestoes/${suggestionId ?? ""}$`));
  await expect(page.getByRole("heading", { name: HEADLINE })).toBeVisible();
  await expect(page.getByTestId("recipe-rule")).toBeVisible();
  await expect(page.getByText("Em aberto", { exact: true })).toBeVisible();

  const onPage = page.getByRole("article", { name: HEADLINE });
  await onPage.getByRole("button", { name: "Registrar decisão" }).click();
  const dialog = page.getByRole("dialog", { name: "Registrar decisão" });
  await dialog.getByRole("button", { name: "Entrar", exact: true }).click();
  await dialog.getByLabel("Justificativa").fill(RATIONALE);
  await dialog.getByLabel("Confiança (%)").fill("60");
  await dialog.getByLabel("Horizonte").fill("2030-01-01");
  await dialog.getByRole("button", { name: "Salvar decisão" }).click();

  await expect(dialog).not.toBeVisible();
  await expect(onPage.getByTestId("suggestion-decision")).toContainText("Sua decisão: Entrar");

  await page.goto("/diario");
  await expect(page.getByText(RATIONALE)).toBeVisible();
  await expect(page.getByText(/Sugestão do Fetha · /).first()).toBeVisible();
});

test("a stored research shows on load, grouped by verdict, with the discarded ones collapsed", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  const seeded = await page.request.post("/api/e2e/seed-research", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(seeded.status()).toBe(201);

  await page.goto("/");
  const research = page.getByTestId("research-result");
  await expect(research.getByTestId("research-stamp")).toContainText(
    /^Pesquisa de \d{2}\/\d{2}\/\d{4} às \d{2}:\d{2} · Claude Opus 5\.6$/,
  );
  await expect(research.getByTestId("research-overview")).toContainText("Pesquisa semeada");
  await expect(page.getByRole("button", { name: "Pesquisar de novo" })).toBeEnabled();

  await expect(research.getByRole("region", { name: "Vale a pena" })).toBeVisible();
  await expect(
    research.getByRole("article", { name: "Eu entraria: Trava de alta com calls em PETR4." }),
  ).toBeVisible();
  await expect(research.getByRole("region", { name: "Com ressalva" })).toBeVisible();
  await expect(
    research.getByRole("article", { name: "Eu esperaria: Trava de alta com calls em PETR4." }),
  ).toBeVisible();

  const discarded = research.getByTestId("research-discarded");
  const toggle = discarded.getByRole("button", { name: "1 ideia descartada, ver por quê" });
  await expect(toggle).toBeVisible();
  await expect(discarded.getByRole("article")).toHaveCount(0);
  await toggle.click();
  const verdictCard = discarded.getByRole("article", {
    name: "Eu não entraria: Trava de alta com calls em PETR4.",
  });
  await expect(verdictCard).toBeVisible();
  await expect(verdictCard.getByTestId("research-ai-alert").first()).toBeVisible();

  const worth = research.getByRole("article", {
    name: "Eu entraria: Trava de alta com calls em PETR4.",
  });
  await expect(
    worth.getByTestId("payoff-chart").getByRole("img", { name: "Resultado no vencimento" }),
  ).toBeVisible();
  await expect(worth.getByRole("link", { name: "Montar no simulador" })).toHaveAttribute(
    "href",
    /\/carteira\/nova-operacao\?pesquisa=.+/,
  );
  await worth.getByRole("button", { name: "Registrar decisão" }).click();
  const dialog = page.getByRole("dialog", { name: "Registrar decisão" });
  await dialog.getByRole("button", { name: "Entrar", exact: true }).click();
  await dialog.getByLabel("Justificativa").fill("Decisão sobre uma ideia da pesquisa do Fetha");
  await dialog.getByLabel("Confiança (%)").fill("60");
  await dialog.getByLabel("Horizonte").fill("2030-01-01");
  await dialog.getByRole("button", { name: "Salvar decisão" }).click();
  await expect(dialog).not.toBeVisible();
  await expect(worth.getByTestId("research-decision")).toContainText("Sua decisão: Entrar");

  await page.goto("/diario");
  await expect(page.getByText(/Pesquisa do Fetha · /).first()).toBeVisible();
  // Nothing of this account's research has reached its horizon, so no scoring panel shows.
  await expect(page.getByRole("heading", { name: "Pesquisas do Fetha" })).toHaveCount(0);
});

test("choose when seen suggestions leave today's suggestions", async ({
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

  await page.goto("/");
  const about = page.getByRole("button", { name: "Sobre as sugestões" });
  await about.click();
  const setting = page.getByTestId("suggestion-archive-setting");
  await expect(setting).toContainText("As sugestões que você já viu continuam aqui.");
  const adjust = setting.getByRole("link", { name: "Ajustar" });
  await expect(adjust, "a link in a sentence is underlined").toHaveCSS(
    "text-decoration-line",
    "underline",
  );
  await adjust.click();

  await expect(page).toHaveURL(/\/configuracoes\/aparencia#sugestoes$/);
  const toggle = page.getByRole("switch", { name: "Arquivar as sugestões que eu já vi" });
  await expect(toggle).not.toBeChecked();
  await toggle.click();
  await expect(toggle).toBeChecked();
  await expect(page.getByTestId("suggestion-archive-example")).toContainText("Sai do quadro");

  const amount = page.getByRole("textbox", { name: "Quantos" });
  await amount.fill("90");
  await page.getByRole("combobox", { name: "Unidade" }).click();
  await page.getByRole("option", { name: "minutos" }).click();
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Salvo." })).toBeVisible();

  await page.reload();
  await expect(page.getByRole("textbox", { name: "Quantos" })).toHaveValue("90");
  await expect(page.getByRole("combobox", { name: "Unidade" })).toHaveText(/minutos/);

  await page.getByRole("button", { name: "1 dia" }).click();
  await expect(page.getByRole("button", { name: "1 dia" })).toHaveAttribute("aria-pressed", "true");

  await page.reload();
  await expect(
    page.getByRole("switch", { name: "Arquivar as sugestões que eu já vi" }),
  ).toBeChecked();
  await expect(page.getByRole("textbox", { name: "Quantos" })).toHaveValue("1");

  await page.goto("/");
  await expect(page.getByTestId("today-suggestions").getByRole("article").first()).toBeVisible();
  await expect(page.getByTestId("suggestion-archive-setting")).toContainText(
    "As sugestões que você já viu saem daqui 1 dia depois da primeira vez.",
  );
});

test("switch to compact suggestions, expand a row to see the full card, then switch back", async ({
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

  await page.goto("/configuracoes/aparencia");
  await page.getByRole("radio", { name: /Compactas/ }).click();
  await expect(page.getByRole("radio", { name: /Compactas/ })).toBeChecked();

  await page.goto("/");
  const panel = page.getByTestId("today-suggestions");
  const trigger = panel.getByRole("button", { name: HEADLINE });
  await expect(trigger).toHaveAttribute("aria-expanded", "false");
  await expect(trigger).toContainText("Arrisca");
  await expect(panel.getByRole("article", { name: HEADLINE })).toHaveCount(0);

  await trigger.click();
  await expect(trigger).toHaveAttribute("aria-expanded", "true");
  const card = panel.getByRole("article", { name: HEADLINE });
  await expect(card).toBeVisible();
  await expect(card.getByText(/^Você paga /)).toBeVisible();

  await page.goto("/configuracoes/aparencia");
  await page.getByRole("radio", { name: /Completas/ }).click();
  await expect(page.getByRole("radio", { name: /Completas/ })).toBeChecked();

  await page.goto("/");
  await expect(
    page.getByTestId("today-suggestions").getByRole("article", { name: HEADLINE }),
  ).toBeVisible();
});

test("caps a structure's suggestions at the top of the panel, with the rest behind a disclosure that stays in the DOM", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(90_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const seeded = await page.request.post("/api/e2e/seed-radar-many", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(seeded.status()).toBe(201);
  const { suggestionIds } = (await seeded.json()) as { suggestionIds: string[] };
  // #378's cap needs at least 3 suggestions of one structure to put any behind a disclosure.
  expect(suggestionIds.length).toBeGreaterThanOrEqual(3);

  // The radar tab shows every suggestion (docs/adr/0067 item 7); the watchlist tab's own card
  // limit is picked from the already-capped, varied order (#378), so it never has an overflow
  // to show when every seeded suggestion shares one structure.
  await page.goto("/?aba=radar");
  const panel = page.getByTestId("today-suggestions");
  const structureName = "Trava de alta com calls";
  const overflowCount = suggestionIds.length - 2;

  const disclosure = panel.getByRole("button", {
    name: new RegExp(`Mais da estrutura ${structureName} \\(${String(overflowCount)}\\)`),
  });
  await expect(disclosure).toBeVisible();

  // The panel orders cards by traded series, not by seed order, so which two stay on top is read
  // from the DOM. docs/adr/0074 (ADR-0067's #378 amendment): overflow cards stay mounted while
  // collapsed, so the seen tracker can observe them; they are just not visible until opened.
  const cards = suggestionIds.map((id) => page.locator(`[data-suggestion-id="${id}"]`));
  let visibleBeforeOpening = 0;
  for (const card of cards) {
    await expect(card).toBeAttached();
    if (await card.isVisible()) visibleBeforeOpening += 1;
  }
  expect(visibleBeforeOpening).toBe(2);

  await disclosure.click();

  for (const card of cards) {
    await expect(card).toBeVisible();
  }
});
