import type { Page } from "@playwright/test";
import { expect, test } from "@playwright/test";

import { registerAndSignIn } from "./helpers";
import { expectNoTourAfterLoad, tourDismissalSaved } from "./tour";

// Runs by hand against a Vercel preview deployment; see apps/web/e2e/README.md.
// Imports Playwright's own `test`, not ./tour's: this spec is the one place
// the guided tour must stay on screen.
const e2eSecret = process.env.E2E_SECRET;

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the guided tour flow.");

test("the tour starts on first sign-in, stays dismissed, and replays from the guide", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "", { tour: "keep" });

  const card = page.locator("[data-tour-card]");
  await expect(card.getByText("Boas-vindas ao Fetha")).toBeVisible();
  await expect(card.getByText("Passo 1 de 9", { exact: true })).toBeVisible();

  await card.getByRole("button", { name: "Próximo" }).click();
  await expect(card.getByText("Navegação")).toBeVisible();
  await card.getByRole("button", { name: "Voltar" }).click();
  await expect(card.getByText("Boas-vindas ao Fetha")).toBeVisible();

  await Promise.all([
    tourDismissalSaved(page),
    card.getByRole("button", { name: "Pular tour" }).click(),
  ]);
  await expect(card).toBeHidden();

  await page.reload();
  await expectNoTourAfterLoad(page);

  await page.goto("/como-usar");
  await page.getByRole("button", { name: "Refazer o tour" }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(card.getByText("Passo 1 de 9", { exact: true })).toBeVisible();

  const titles = [
    "Navegação",
    "Busca",
    "Comece pela watchlist",
    "Sinais",
    "Estratégias",
    "Carteira",
    "Diário",
    "Menu da conta",
  ];
  for (const [offset, title] of titles.entries()) {
    await card.getByRole("button", { name: "Próximo" }).click();
    await expect(card.getByText(`Passo ${String(offset + 2)} de 9`, { exact: true })).toBeVisible();
    await expect(card.getByRole("heading", { name: title })).toBeVisible();
  }
  await expect(card.getByRole("button", { name: "Pular tour" })).toBeHidden();
  await card.getByRole("button", { name: "Concluir" }).click();
  await expect(card).toBeHidden();
});

test("Escape skips the tour for good", async ({ page, baseURL, request }) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "", { tour: "keep" });

  const card = page.locator("[data-tour-card]");
  await expect(card.getByText("Passo 1 de 9", { exact: true })).toBeVisible();

  await Promise.all([tourDismissalSaved(page), page.keyboard.press("Escape")]);
  await expect(card).toBeHidden();

  await page.reload();
  await expectNoTourAfterLoad(page);
});

test("on a phone the navigation step points at the bottom tab bar", async ({
  page,
  baseURL,
  request,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "", { tour: "keep" });

  const card = page.locator("[data-tour-card]");
  await expect(card.getByText("Boas-vindas ao Fetha")).toBeVisible();
  await card.getByRole("button", { name: "Próximo" }).click();
  await expect(card.getByRole("heading", { name: "Navegação" })).toBeVisible();

  const tabBar = page.locator('[data-tour="tab-bar"]');
  const barBox = await tabBar.boundingBox();
  await expect(async () => {
    const cardBox = await card.boundingBox();
    expect(cardBox).not.toBeNull();
    expect((cardBox?.y ?? 0) + (cardBox?.height ?? 0)).toBeLessThanOrEqual(barBox?.y ?? 0);
    expect(cardBox?.y ?? 0).toBeGreaterThan((barBox?.y ?? 0) / 2);
  }).toPass();

  // Destination steps light up their own tab instead of falling back to a
  // centered card with a full-screen dim.
  await card.getByRole("button", { name: "Próximo" }).click();
  await card.getByRole("button", { name: "Próximo" }).click();
  await card.getByRole("button", { name: "Próximo" }).click();
  await expect(card.getByRole("heading", { name: "Sinais" })).toBeVisible();
  const signalsBox = await tabBar.locator('a[href="/sinais"]').boundingBox();
  const spotlight = page.locator("body > div.fixed.inset-0[aria-hidden] > div");
  await expect(async () => {
    const spotBox = await spotlight.boundingBox();
    expect(Math.abs((spotBox?.x ?? 0) - (signalsBox?.x ?? 0))).toBeLessThanOrEqual(8);
    expect(Math.abs((spotBox?.width ?? 0) - (signalsBox?.width ?? 0))).toBeLessThanOrEqual(8);
  }).toPass();
});

// The card whole and the target's top in view, between the sticky header and the phone's tab bar.
async function expectStepInView(page: Page, target: string): Promise<void> {
  await expect(async () => {
    const boxes = await page.evaluate((selector) => {
      const rect = (query: string) => document.querySelector(query)?.getBoundingClientRect();
      const header = document.querySelector('[data-tour="header"]');
      const bar = rect('[data-tour="tab-bar"]');
      return {
        card: rect("[data-tour-card]")?.toJSON() as DOMRect | undefined,
        targetTop: rect(selector)?.top,
        top: header && getComputedStyle(header).position === "sticky" ? header.clientHeight : 0,
        bottom: bar && bar.height > 0 ? bar.top : window.innerHeight,
        width: window.innerWidth,
      };
    }, target);

    expect(boxes.card?.top).toBeGreaterThanOrEqual(boxes.top);
    expect(boxes.card?.bottom).toBeLessThanOrEqual(boxes.bottom);
    expect(boxes.card?.left).toBeGreaterThanOrEqual(0);
    expect(boxes.card?.right).toBeLessThanOrEqual(boxes.width);
    expect(boxes.targetTop).toBeGreaterThanOrEqual(boxes.top);
    expect(boxes.targetTop).toBeLessThan(boxes.bottom);
  }).toPass();
}

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`the asset page's tour stays in view at ${String(viewport.width)} wide`, async ({
    page,
    baseURL,
    request,
  }) => {
    test.setTimeout(90_000);
    await page.setViewportSize(viewport);
    await registerAndSignIn(page, request, baseURL, e2eSecret ?? "", { tour: "keep" });

    const card = page.locator("[data-tour-card]");
    await expect(card.getByText("Passo 1 de 9", { exact: true })).toBeVisible();
    await Promise.all([tourDismissalSaved(page), page.keyboard.press("Escape")]);

    await page.goto("/ativos/PETR4");
    const steps = [
      { title: "O gráfico", target: '[data-tour="asset-chart"]' },
      { title: "A leitura do ativo", target: '[data-tour="asset-reading"]' },
      { title: "O que você espera?", target: '[data-tour="asset-expectation"]' },
    ];
    for (const [index, step] of steps.entries()) {
      await expect(card.getByRole("heading", { name: step.title, exact: true })).toBeVisible();
      await expectStepInView(page, step.target);
      const advance = card.getByRole("button", {
        name: index === steps.length - 1 ? "Concluir" : "Próximo",
      });
      await expect(advance).toBeFocused();
      await advance.click();
    }
    await expect(card).toBeHidden();
  });
}
