import { expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";

// docs/adr/0085: a paper portfolio beside the real one, filled by "Simular" from the suggestion
// `/api/e2e/seed-radar` files for PETR4 at its newest close (docs/adr/0067), and marked by the
// same closes as the real portfolio.
const e2eSecret = process.env.E2E_SECRET;
const HEADLINE = "Trava de alta com calls em PETR4";
const PAPER = "Travas de teste";

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the paper portfolio flow.");

test("create a paper portfolio, simulate a suggestion into it and see it marked", async ({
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

  await page.goto("/carteira");
  await page.getByRole("button", { name: "Nova carteira simulada" }).click();
  const create = page.getByRole("dialog", { name: "Nova carteira simulada" });
  await create.getByLabel("Nome").fill(PAPER);
  await create.getByLabel("Caixa inicial").fill("50.000,00");
  await create.getByRole("button", { name: "Criar" }).click();
  await expect(page).toHaveURL(/\/carteira\?carteira=/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(PAPER);
  await expect(page.getByTestId("paper-marker").first()).toBeVisible();
  await expect(page.getByRole("button", { name: "Importar planilha da B3" })).toHaveCount(0);

  await page.goto("/");
  const card = page.getByTestId("today-suggestions").getByRole("article", { name: HEADLINE });
  await expect(card).toBeVisible();
  await card.getByRole("button", { name: "Detalhes" }).click();
  await card.getByRole("button", { name: "Simular" }).click();
  const simulate = page.getByRole("dialog", { name: "Simular esta operação" });
  await expect(simulate.getByLabel("Carteira simulada")).toContainText(PAPER);
  await simulate.getByRole("button", { name: "Simular" }).click();
  // docs/adr/0085 "Paper fills": once today's session has opened, or when a leg's series did not
  // trade at the latest close, the dialog asks for each leg's price, the last close shown beside it.
  const done = simulate.getByRole("status");
  const legPrices = simulate.getByLabel(/^Preço para /);
  await expect(done.or(legPrices.first())).toBeVisible();
  if (!(await done.isVisible())) {
    for (const field of await legPrices.all()) {
      const hintNode = field.locator("xpath=following-sibling::p[1]");
      const hint = (await hintNode.count()) > 0 ? await hintNode.textContent() : null;
      await field.fill(/Último fechamento ([\d.,]+)/.exec(hint ?? "")?.[1] ?? "1,00");
    }
    await simulate.getByRole("button", { name: "Simular" }).click();
  }
  await expect(done).toHaveText("Simulação registrada.");
  await simulate.getByRole("link", { name: "Abrir a carteira" }).click();

  await expect(page).toHaveURL(/\/carteira\?carteira=/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(PAPER);
  const positions = page.locator("section", { hasText: "Posições" }).first();
  await expect(positions.getByRole("cell", { name: /^PETR/ }).first()).toBeVisible();
  const payoff = page.getByTestId("open-operation-payoffs").getByRole("article").first();
  await expect(payoff).toBeVisible();
  await expect(payoff.getByTestId("payoff-chart")).toContainText(/Último fechamento R\$ /);

  await page.goto("/carteira");
  await expect(page.getByTestId("paper-marker")).toHaveCount(0);
  await expect(page.getByTestId("open-operation-payoffs")).toHaveCount(0);
});
