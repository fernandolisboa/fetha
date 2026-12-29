import type { Locator, Page } from "@playwright/test";
import { expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";

// Runs by hand against a Vercel preview deployment; see apps/web/e2e/README.md.
const e2eSecret = process.env.E2E_SECRET;

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the screen states flow.");

const NOT_FOUND = { level: 1, name: "Página não encontrada" } as const;

test("an unknown address is a 404 inside the shell, with a way out", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const response = await page.goto("/nao-existe/mesmo");
  expect(response?.status()).toBe(404);
  await expect(page).toHaveTitle("Fetha · Página não encontrada");
  await expect(page.getByRole("navigation", { name: "Navegação principal" })).toBeVisible();
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", NOT_FOUND)).toBeVisible();

  await main.getByRole("link", { name: "Ir para a watchlist" }).click();
  await expect(page).toHaveURL(/\/$/);
});

test("an unknown API address never renders the shell", async ({ page, baseURL, request }) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const response = await page.goto("/api/nao-existe");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", NOT_FOUND)).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Navegação principal" })).toHaveCount(0);
});

test("an unknown address signed out is a 404 that leads to sign-in", async ({ page }) => {
  const response = await page.goto("/nao-existe");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("navigation", { name: "Navegação principal" })).toHaveCount(0);
  await expect(page.getByRole("heading", NOT_FOUND)).toBeVisible();

  await page.getByRole("main").getByRole("link", { name: "Entrar" }).click();
  await expect(page).toHaveURL(/\/entrar$/);
});

test("an unknown strategy shows the not-found screen inside the shell", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  await page.goto("/estrategias/00000000-0000-4000-8000-000000000000");
  await expect(page.getByRole("navigation", { name: "Navegação principal" })).toBeVisible();
  await expect(page.getByRole("main").getByRole("heading", NOT_FOUND)).toBeVisible();
});

// Measured in the page: Playwright's own polling is too coarse for a 100 ms budget.
async function millisecondsToFeedback(page: Page, linkName: string): Promise<number> {
  return page.evaluate(async (name) => {
    const navigation = document.querySelector('nav[aria-label="Navegação principal"]');
    const link = [...(navigation?.querySelectorAll("a") ?? [])].find((anchor) =>
      anchor.textContent.includes(name),
    );
    if (!link) throw new Error(`no destination link ${name}`);
    const start = performance.now();
    const done = new Promise<number>((resolve) => {
      const check = () => {
        if (
          link.getAttribute("aria-current") === "page" &&
          document.querySelector('main [role="status"]')?.textContent.includes("Carregando") ===
            true
        ) {
          observer.disconnect();
          resolve(performance.now() - start);
        }
      };
      const observer = new MutationObserver(check);
      observer.observe(document.body, { subtree: true, childList: true, attributes: true });
    });
    link.click();
    return done;
  }, linkName);
}

test.describe("menu feedback", () => {
  // page.route does not see requests a service worker answers.
  test.use({ serviceWorkers: "block" });

  test("a menu click answers at once with nothing prefetched", async ({
    page,
    baseURL,
    request,
  }) => {
    await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
    await page.route("**/*", async (route) => {
      const headers = route.request().headers();
      if (headers["next-router-prefetch"] !== undefined) {
        await route.abort();
        return;
      }
      if (headers.rsc !== undefined) {
        await new Promise((resolve) => setTimeout(resolve, 3_000));
      }
      await route.continue();
    });
    // The aborted prefetch shows the link is hydrated.
    const prefetch = page.waitForRequest(
      (sent) =>
        sent.headers()["next-router-prefetch"] !== undefined &&
        new URL(sent.url()).pathname === "/carteira",
    );
    await page.reload();
    await prefetch;

    expect(await millisecondsToFeedback(page, "Carteira")).toBeLessThan(100);
    await expect(page).toHaveURL(/\/carteira$/, { timeout: 15_000 });
    await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toBeVisible({
      timeout: 15_000,
    });
  });
});

test.describe("while a Server Action is still running", () => {
  // page.route does not see requests a service worker answers.
  test.use({ serviceWorkers: "block" });

  test("Ctrl K still returns results", async ({ page, baseURL, request }) => {
    await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/*", async (route) => {
      if (route.request().headers()["next-action"] !== undefined) await held;
      await route.continue();
    });
    await page.goto("/estrategias/nova");
    await page.getByLabel("Nome").fill("Ação demorada");
    await page.getByRole("combobox", { name: "Estrutura" }).click();
    await page.getByRole("option", { name: "Compra de ação", exact: true }).click();
    const action = page.waitForRequest((sent) => sent.headers()["next-action"] !== undefined);
    await page.getByRole("button", { name: "Criar estratégia" }).click();
    await action;

    await page.getByRole("button", { name: "Buscar ativo, série ou estratégia" }).click();
    await page.getByPlaceholder("Buscar ativo, série ou estratégia").fill("PETR");
    await expect(page.getByRole("option", { name: "PETR4", exact: true })).toBeVisible();
    await expect(page).toHaveURL(/\/estrategias\/nova$/);
    release();
  });
});

test("empty Sinais, Estratégias and Diário keep their heading and offer a next step", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  for (const { path, title, action } of [
    {
      path: "/sinais",
      title: "Nenhum sinal ainda",
      action: "Ver estratégias",
    },
    {
      path: "/estrategias",
      title: "Nenhuma estratégia ainda",
      action: "Ver receitas prontas",
    },
    {
      path: "/diario",
      title: "Nenhuma decisão ainda",
      action: "Ir para a carteira",
    },
  ]) {
    await page.goto(path);
    const main = page.getByRole("main");
    await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
    // A strategy another account shared keeps this list from being empty.
    if (path === "/estrategias" && (await main.getByRole("table").count()) > 0) continue;
    await expect(main.getByRole("heading", { level: 2, name: title })).toBeVisible();
    await expect(main.getByRole("link", { name: action })).toBeVisible();
  }
});

test("phone controls are 44px tall", async ({ page, baseURL, request }) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/configuracoes/aparencia");

  const main = page.getByRole("main");
  const controls = main
    .getByRole("tab")
    .or(main.getByRole("button"))
    .or(main.getByRole("combobox"));
  await expect(controls.first()).toBeVisible();
  for (const control of await controls.all()) {
    if (!(await control.isVisible())) continue;
    expect((await control.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
  }
});

test.describe("on a touch tablet", () => {
  test.use({ viewport: { width: 1024, height: 768 }, hasTouch: true, isMobile: true });

  test("the shell controls are 44px tall in the three layouts", async ({
    page,
    baseURL,
    request,
  }) => {
    await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
    await page.goto("/configuracoes/aparencia");

    const navigation = page.getByRole("navigation", { name: "Navegação principal" });
    const expectTouchHeight = async (control: Locator) => {
      await expect(control).toBeVisible();
      await expect
        .poll(async () => (await control.boundingBox())?.height ?? 0)
        .toBeGreaterThanOrEqual(44);
    };

    for (const layout of ["workspace", "studio", "dock"]) {
      if (layout !== "workspace") {
        await page.getByRole("radio", { name: new RegExp(layout, "i") }).click();
        await expect(page.locator("html")).toHaveAttribute("data-layout", layout);
      }
      await expect(navigation).toHaveCount(1);
      await expect(navigation.getByRole("link")).not.toHaveCount(0);
      for (const link of await navigation.getByRole("link").all()) await expectTouchHeight(link);
      await expectTouchHeight(page.getByRole("button", { name: "Menu da conta" }));
      await expectTouchHeight(page.getByRole("button", { name: /^Buscar/ }));
      if (layout === "workspace") {
        await expectTouchHeight(page.getByRole("button", { name: /a navegação$/ }));
      }
    }
  });
});

test("Back returns to where the page was scrolled before a menu click", async ({
  page,
  baseURL,
  request,
}) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  await page.goto("/configuracoes/aparencia");
  await page.setViewportSize({ width: 1280, height: 400 });
  await page.evaluate(() => {
    window.scrollTo(0, 300);
  });
  const scrolled = await page.evaluate(() => window.scrollY);
  expect(scrolled).toBeGreaterThan(100);

  await page
    .getByRole("navigation", { name: "Navegação principal" })
    .getByRole("link", { name: "Carteira" })
    .click();
  await expect(page).toHaveURL(/\/carteira$/);
  await page.goBack();
  await expect(page).toHaveURL(/\/configuracoes/);
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrolled);
});
