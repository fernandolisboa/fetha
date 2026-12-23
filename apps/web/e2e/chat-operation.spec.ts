import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";

// The chat on an operation (docs/adr/0097), answered by the scripted model (`E2E_CHAT_REPLAY`)
// over the real tools: the seeded PETR4 spread is simulated into a paper portfolio, then saved
// again from the builder. A fresh account each run, so nothing is left to clean up.
const e2eSecret = process.env.E2E_SECRET;
const HEADLINE = "Trava de alta com calls em PETR4";
const PAPER = "Travas do chat";
const TYPED = "PETR4 a 38,20: vale a pena sair agora?";

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the chat on operations.");
test.use({ viewport: { width: 1366, height: 900 } });

function chatPanel(page: Page): Locator {
  return page.getByRole("dialog").filter({ has: page.getByLabel("Sua pergunta") });
}

async function openPanel(page: Page, trigger: Locator): Promise<Locator> {
  await trigger.click();
  const panel = chatPanel(page);
  // The panel another button had open slides out first.
  await expect(panel).toHaveCount(1);
  await expect(panel.getByRole("combobox", { name: "Modelo" })).toContainText("Modelo de teste");
  return panel;
}

async function ask(panel: Locator, question: string): Promise<Locator> {
  const composer = panel.getByLabel("Sua pergunta");
  await composer.fill(question);
  await composer.press("Enter");
  const exchange = panel.getByRole("log").getByRole("article").filter({ hasText: question }).last();
  await expect(exchange).toBeVisible();
  await expect(composer).toBeEnabled({ timeout: 30_000 });
  return exchange;
}

async function simulateSeededSpread(page: Page): Promise<void> {
  await page.goto("/carteira");
  await page.getByRole("button", { name: "Nova carteira simulada" }).click();
  const create = page.getByRole("dialog", { name: "Nova carteira simulada" });
  await create.getByLabel("Nome").fill(PAPER);
  await create.getByLabel("Caixa inicial").fill("50.000,00");
  await create.getByRole("button", { name: "Criar" }).click();
  await expect(page).toHaveURL(/\/carteira\?carteira=/);

  await page.goto("/");
  const card = page.getByTestId("today-suggestions").getByRole("article", { name: HEADLINE });
  await card.getByRole("button", { name: "Detalhes" }).click();
  await card.getByRole("button", { name: "Simular" }).click();
  const simulate = page.getByRole("dialog", { name: "Simular esta operação" });
  await simulate.getByRole("button", { name: "Simular" }).click();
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
}

// The chat button must not widen a row: each table is as wide with its buttons as without them.
async function expectButtonsNotToWidenTables(page: Page): Promise<void> {
  const widths = () =>
    page
      .locator('[data-slot="table-container"]')
      .evaluateAll((tables) => tables.map((table) => table.scrollWidth));
  const buttons = page.locator('button[aria-label^="Perguntar ao Fetha"]');
  const withButtons = await widths();
  const display = (value: string) =>
    buttons.evaluateAll((found, next) => {
      for (const button of found) (button as HTMLElement).style.display = next;
    }, value);
  await display("none");
  expect(await widths()).toEqual(withButtons);
  await display("");
}

test("ask about an operation at a typed price, open the simulator and record a decision", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(180_000);

  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
  const seeded = await page.request.post("/api/e2e/seed-radar", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(seeded.status()).toBe(201);
  const { suggestionId } = (await seeded.json()) as { suggestionId: string | null };
  await simulateSeededSpread(page);

  const heldButton = page.getByRole("button", {
    name: /^Perguntar ao Fetha sobre PETR4 · operação aberta, /,
  });
  await expect(heldButton).toHaveCount(1);
  await expectButtonsNotToWidenTables(page);
  let panel = await openPanel(page, heldButton);
  await expect(panel.getByText("Sobre PETR4 · operação aberta")).toBeVisible();

  await panel.getByRole("button", { name: "PETR4 está a [preço]: como fica?" }).click();
  await page.keyboard.type("38,20");
  await expect(panel.getByLabel("Sua pergunta")).toHaveValue("PETR4 está a 38,20: como fica?");

  const answer = await ask(panel, TYPED);
  await expect(answer).toContainText("que você digitou");
  await expect(answer).toContainText(
    /Preço que você digitou: PETR4 R\$\s38,20 \(fechamento de \d{2}\/\d{2}\/\d{4}: R\$\s[\d.,]+\)/,
  );
  await expect(answer).toContainText("Preços estimados pelo Fetha");

  const record = answer.getByRole("button", { name: "Registrar decisão" });
  await record.click();
  const form = page.getByRole("dialog", { name: "Registrar decisão" });
  await expect(form).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(form).toBeHidden();
  await expect(panel).toBeVisible();
  await expect(record).toBeFocused();

  await answer.getByRole("link", { name: /^Montar no simulador: / }).click();
  await expect(page).toHaveURL(/\/carteira\/nova-operacao\?conversa=/);
  await expect(page.getByLabel("Instrumento 1")).toContainText("PETR");
  await expect(page.getByLabel("Instrumento 2")).toContainText("PETR");

  panel = await openPanel(
    page,
    page.getByRole("button", { name: "Perguntar ao Fetha", exact: true }),
  );
  await expect(panel.getByText("Sobre PETR4 · operação na tela")).toBeVisible();
  const draftAnswer = await ask(panel, "Quanto posso ganhar e perder?");
  await expect(draftAnswer).toContainText("a perda máxima é de");
  await expect(draftAnswer.getByRole("button", { name: "Registrar decisão" })).toHaveCount(0);

  const quantity = page.getByLabel("Quantidade 1");
  const filled = await quantity.inputValue();
  await quantity.fill(String(Number(filled) * 2));
  await draftAnswer.getByRole("link", { name: /^Montar no simulador: / }).click();
  await expect(quantity).toHaveValue(filled);
  await expect(panel).toBeVisible();
  await expect(draftAnswer).toBeVisible();

  // The legs change between two questions: the answer is about the ones now on screen.
  const lossOf = async (answer: Locator) =>
    /a perda máxima é de (R\$\s[\d.,]+\d)/.exec(await answer.innerText())?.[1];
  const before = await lossOf(await ask(panel, "Quanto posso perder com essas pernas?"));
  await quantity.fill(String(Number(filled) * 3));
  await page.getByLabel("Quantidade 2").fill(String(Number(filled) * 3));
  const changed = await ask(panel, "E agora, quanto posso perder?");
  await expect(changed).toContainText("a perda máxima é de");
  expect(before).toBeDefined();
  expect(await lossOf(changed)).not.toBe(before);
  await panel.getByRole("button", { name: "Fechar" }).click();

  // Another structure starts empty, and the chat must not keep pricing the previous one.
  const askButton = page.getByRole("button", { name: "Perguntar ao Fetha", exact: true });
  // The closing panel hands the focus back as it leaves, which would shut a select opened meanwhile.
  await expect(panel).toBeHidden();
  await expect(askButton).toBeFocused();
  await page.getByLabel("Estrutura").click();
  await page.getByRole("option", { name: "Trava de baixa com puts" }).click();
  await expect(askButton).toHaveCount(0);
  await page.getByLabel("Estrutura").click();
  await page.getByRole("option", { name: "Trava de alta com calls" }).click();
  await expect(askButton).toHaveCount(0);
  await page.getByLabel("Instrumento 1").click();
  await page.getByRole("option").filter({ hasNotText: "sem negócios" }).first().click();
  await page.getByLabel("Instrumento 2").click();
  await page.getByRole("option").filter({ hasNotText: "sem negócios" }).last().click();
  await expect(askButton).toBeVisible();

  await page.getByRole("button", { name: "Precificar" }).click();
  await page.getByRole("button", { name: /^(Salvar operação|Registrar mesmo assim)$/ }).click();
  await expect(page.getByText("Operação salva.")).toBeVisible();

  await page.goto("/carteira");
  const savedButton = page.getByRole("button", {
    name: /^Perguntar ao Fetha sobre PETR4 · operação em estudo, /,
  });
  await expect(savedButton).toHaveCount(1);
  await expectButtonsNotToWidenTables(page);
  panel = await openPanel(page, savedButton);
  const savedAnswer = await ask(panel, "Vale a pena montar agora?");
  await savedAnswer.getByRole("button", { name: "Registrar decisão" }).click();
  await form.getByRole("button", { name: "Entrar", exact: true }).click();
  await form.getByLabel("Justificativa").fill("Decidido a partir do chat");
  await form.getByLabel("Confiança (%)").fill("60");
  await form.getByLabel("Horizonte").fill("2030-01-01");
  await form.getByRole("button", { name: "Salvar decisão" }).click();

  await expect(form).toBeHidden();
  await expect(savedAnswer.getByRole("button", { name: "Registrar decisão" })).toHaveCount(0);
  await expect(panel).toBeVisible();

  await page.goto(`/sugestoes/${suggestionId ?? ""}`);
  panel = await openPanel(
    page,
    page.getByRole("button", { name: /^Perguntar ao Fetha sobre PETR4 · sugestão, / }),
  );
  await expect(panel.getByText("Sobre PETR4 · sugestão")).toBeVisible();
  await expect(await ask(panel, "Quanto posso perder?")).toContainText("a perda máxima é de");

  await page.goto(`/planos/novo?sugestao=${suggestionId ?? ""}`);
  panel = await openPanel(
    page,
    page.getByRole("button", { name: "Perguntar ao Fetha", exact: true }),
  );
  await expect(panel.getByText("Sobre PETR4 · operação na tela")).toBeVisible();
  await expect(await ask(panel, "Quanto posso perder?")).toContainText("a perda máxima é de");
  await panel.getByRole("button", { name: "Fechar" }).click();
  await page.getByRole("button", { name: "Salvar plano" }).click();
  await expect(page.getByText("Plano salvo.")).toBeVisible();

  // One panel at a time: opening another row's takes over, and the page stays narrowed for it.
  await page.goto("/carteira");
  const rows = page.getByRole("button", {
    name: /^Perguntar ao Fetha sobre PETR4 · operação em estudo, /,
  });
  await expect(rows).toHaveCount(2);
  await openPanel(page, rows.first());
  panel = await openPanel(page, rows.last());
  await expect(panel.getByLabel("Sua pergunta")).toBeFocused();
  await expect(page.locator("html")).toHaveAttribute("data-chat-open", "");
  await panel.getByLabel("Sua pergunta").press("Escape");
  await expect(panel).toBeHidden();
  await expect(rows.last()).toBeFocused();
  await expect(page.locator("html")).not.toHaveAttribute("data-chat-open");
});
