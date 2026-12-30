import type { Locator, Page } from "@playwright/test";

import { expect, test } from "./tour";

import { ownerStorageState, registerAndSignIn } from "./helpers";

// CI answers the chat with a scripted model (`E2E_CHAT_REPLAY`), which reads the underlying with
// the real tool, so the figures below are the ingested ones and pass the real figure check. It
// runs as the CI-seeded owner, whose conversations outlive the run, so this one is named apart
// and deleted at the end.
const e2eSecret = process.env.E2E_SECRET;
const TICKER = "PETR4";
// Traded on FROM_SESSION (sessions.ts), so its page exists in every run.
const OPTION = "PETRI512";
const QUOTE = /fechamento de (.+?) no pregão de (\d{2}\/\d{2}\/\d{4})/;

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the chat flow.");
test.use({ storageState: ownerStorageState, viewport: { width: 1440, height: 900 } });

function chatPanel(page: Page): Locator {
  return page.getByRole("dialog").filter({ has: page.getByLabel("Sua pergunta") });
}

async function openChat(page: Page): Promise<Locator> {
  await page.getByRole("button", { name: "Perguntar ao Fetha" }).click();
  const panel = chatPanel(page);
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

test("ask about an asset, follow up, reopen, rename and delete the conversation", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const run = String(Date.now());
  const first = `Como está ${TICKER} hoje, rodada ${run}`;
  const renamed = `Conversa renomeada ${run}`;

  await page.goto(`/ativos/${TICKER}`);
  let panel = await openChat(page);
  await expect(panel.getByRole("heading", { name: "Nova conversa" })).toBeVisible();

  const answer = await ask(panel, first);
  await expect(answer.getByText(/^Dados do pregão de \d{2}\/\d{2}\/\d{4}$/)).toBeVisible();
  const quoted = QUOTE.exec(await answer.innerText());
  expect(quoted).not.toBeNull();
  const [quote = ""] = quoted ?? [];

  const followUp = await ask(panel, "E o que eu perguntei antes");
  await expect(followUp).toContainText(`Antes você perguntou: "${first}"`);
  await expect(followUp).toContainText(quote);

  await page.reload();
  panel = await openChat(page);
  await expect(panel.getByRole("article")).toHaveCount(0);
  await panel.getByRole("button", { name: "Conversas anteriores" }).click();
  await page.getByRole("button", { name: new RegExp(`^${first}`) }).click();
  await expect(panel.getByRole("heading", { name: first })).toBeVisible();
  await expect(panel.getByRole("article")).toHaveCount(2);
  await expect(panel.getByRole("log")).toContainText(quote);

  await panel.getByRole("button", { name: "Conversas anteriores" }).click();
  await page.getByRole("button", { name: `Renomear ${first}` }).click();
  await page.getByLabel("Título").fill(renamed);
  await page.getByRole("button", { name: "Salvar" }).click();
  await expect(panel.getByRole("heading", { name: renamed })).toBeVisible();

  await panel.getByRole("button", { name: "Conversas anteriores" }).click();
  await page.getByRole("button", { name: `Excluir ${renamed}` }).click();
  await page.getByRole("button", { name: "Excluir", exact: true }).click();
  await expect(panel.getByRole("heading", { name: "Nova conversa" })).toBeVisible();
  await panel.getByRole("button", { name: "Conversas anteriores" }).click();
  await expect(page.getByRole("button", { name: `Excluir ${renamed}` })).toHaveCount(0);
});

test("search the web only with the switch on, and link what was used", async ({ page }) => {
  const question = `O que saiu na web sobre ${TICKER}, rodada ${String(Date.now())}`;

  await page.goto(`/ativos/${TICKER}`);
  const panel = await openChat(page);
  const webSearch = panel.getByRole("switch", { name: "Buscar na web" });
  await expect(webSearch).not.toBeChecked();
  await webSearch.click();
  await expect(webSearch).toBeChecked();

  const answer = await ask(panel, question);
  await expect(answer).toContainText(`Buscou na web: “${TICKER} dividendos”`);
  await expect(answer.getByRole("link", { name: /Dividendos anunciados/ }).first()).toHaveAttribute(
    "href",
    "https://www.b3.com.br/pt_br/noticias/dividendos.htm",
  );

  await panel.getByRole("button", { name: "Conversas anteriores" }).click();
  await page.getByRole("button", { name: `Excluir ${question}` }).click();
  await page.getByRole("button", { name: "Excluir", exact: true }).click();
  await expect(panel.getByRole("heading", { name: "Nova conversa" })).toBeVisible();
  await expect(webSearch).not.toBeChecked();
});

test("choose the effort, see it under the answer and keep it over a reload", async ({ page }) => {
  const question = `Como está ${TICKER} com mais esforço, rodada ${String(Date.now())}`;

  await page.goto(`/ativos/${TICKER}`);
  let panel = await openChat(page);
  const effort = panel.getByRole("combobox", { name: "Esforço" });
  await expect(effort).toContainText("Esforço médio");
  await effort.click();
  await page.getByRole("option", { name: /^Alto/ }).click();
  await expect(effort).toContainText("Esforço alto");

  const answer = await ask(panel, question);
  await expect(answer).toContainText("Modelo: Modelo de teste · esforço alto");

  await page.reload();
  panel = await openChat(page);
  await expect(panel.getByRole("combobox", { name: "Esforço" })).toContainText("Esforço alto");

  await panel.getByRole("button", { name: "Conversas anteriores" }).click();
  await page.getByRole("button", { name: `Excluir ${question}` }).click();
  await page.getByRole("button", { name: "Excluir", exact: true }).click();
});

test("drag the panel wider, with the page following, and keep the width", async ({ page }) => {
  await page.goto(`/ativos/${TICKER}`);
  let panel = await openChat(page);
  const widths = async () => {
    const box = await panel.boundingBox();
    const padding = await page
      .locator("main")
      .evaluate((main) => getComputedStyle(main).paddingRight);
    return [Math.round(box?.width ?? 0), padding];
  };
  // Polled: the panel slides in.
  await expect.poll(widths).toEqual([440, "440px"]);

  const handle = panel.getByRole("separator", { name: "Largura do chat" });
  await expect.poll(async () => Math.round((await panel.boundingBox())?.x ?? 0)).toBe(1000);
  const box = await handle.boundingBox();
  if (!box) throw new Error("the handle has no box");
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 120, y, { steps: 6 });
  await page.mouse.up();
  await expect.poll(widths).toEqual([560, "560px"]);
  await expect(handle).toHaveAttribute("aria-valuenow", "560");

  await page.reload();
  panel = await openChat(page);
  await expect.poll(widths).toEqual([560, "560px"]);

  await panel.getByRole("separator", { name: "Largura do chat" }).dblclick();
  await expect.poll(widths).toEqual([440, "440px"]);
});

test("resize the panel with the keyboard, fitted to the window without losing the choice", async ({
  page,
}) => {
  await page.goto(`/ativos/${TICKER}`);
  const panel = await openChat(page);
  const handle = panel.getByRole("separator", { name: "Largura do chat" });
  const press = async (key: string, width: number) => {
    await handle.press(key);
    await expect(handle).toHaveAttribute("aria-valuenow", String(width));
  };
  await press("ArrowLeft", 464);
  await press("ArrowRight", 440);
  await press("Home", 360);
  await press("End", 720);

  await page.setViewportSize({ width: 1280, height: 900 });
  await expect(handle).toHaveAttribute("aria-valuenow", "560");
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(handle).toHaveAttribute("aria-valuenow", "720");
});

test("discard an answer with a figure that no data backs", async ({ page }) => {
  await page.goto(`/ativos/${TICKER}`);
  const panel = await openChat(page);

  const answer = await ask(panel, `Quanto vale ${TICKER} sem fonte`);

  await expect(answer).toContainText("O Fetha descartou a resposta");
  await expect(page.getByText("987.654,32")).toHaveCount(0);
  await panel.getByLabel("Sua pergunta").fill("E o suporte?");
  await answer.getByRole("button", { name: "Tentar de novo" }).click();
  await expect(panel.getByLabel("Sua pergunta")).toHaveValue(
    `E o suporte?\nQuanto vale ${TICKER} sem fonte`,
  );

  await panel.getByRole("button", { name: "Conversas anteriores" }).click();
  await page
    .getByRole("button", { name: `Excluir Quanto vale ${TICKER} sem fonte` })
    .first()
    .click();
  await page.getByRole("button", { name: "Excluir", exact: true }).click();
});

test("open the chat on an option page, keep the page usable and close with Esc", async ({
  page,
}) => {
  await page.goto(`/opcoes/${OPTION}`);
  const panel = await openChat(page);

  await expect(panel.getByText(`Sobre ${OPTION}`)).toBeVisible();
  await expect(
    panel.getByRole("button", { name: `Me explique ${OPTION} em palavras simples.` }),
  ).toBeVisible();
  await expect(panel.getByLabel("Sua pergunta")).toBeFocused();

  await page.getByRole("heading", { level: 1, name: OPTION }).click();
  await expect(panel).toBeVisible();

  await panel.getByLabel("Sua pergunta").press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.getByRole("button", { name: "Perguntar ao Fetha" })).toBeFocused();
});

// The preview's history is too short for a reading, so this enters by the address Início links to.
test("open the chat with a question about a reading, not sent", async ({ page }) => {
  await page.goto(`/ativos/${TICKER}?perguntar=breakout_up`);
  const panel = chatPanel(page);

  await expect(panel.getByLabel("Sua pergunta")).toHaveValue(
    `${TICKER} rompeu a máxima. O que isso quer dizer, e costuma funcionar?`,
  );
  await expect(panel.getByRole("article")).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/ativos/${TICKER}$`));
});

test.describe("on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test("open the panel full screen, ask and close it", async ({ page }) => {
    const question = `Como está ${TICKER} no telefone, rodada ${String(Date.now())}`;

    await page.goto(`/ativos/${TICKER}`);
    const panel = await openChat(page);
    // Polled: the panel slides in.
    await expect
      .poll(async () => {
        const box = await panel.boundingBox();
        return box && [box.x, box.y, box.width, box.height].map(Math.round);
      })
      .toEqual([0, 0, 390, 844]);

    await panel.getByLabel("Sua pergunta").fill(question);
    await panel.getByRole("button", { name: "Enviar" }).click();
    const answer = panel.getByRole("log").getByRole("article").filter({ hasText: question });
    await expect(answer.getByText(/^Dados do pregão de/)).toBeVisible({ timeout: 30_000 });

    await panel.getByRole("button", { name: "Conversas anteriores" }).click();
    await page.getByRole("button", { name: `Excluir ${question}` }).click();
    await page.getByRole("button", { name: "Excluir", exact: true }).click();
    await panel.getByRole("button", { name: "Fechar" }).click();
    await expect(panel).toBeHidden();
  });
});

test.describe("while a Server Action is still running", () => {
  // A new account, so the asset page offers the watchlist button; page.route does not see
  // requests a service worker answers.
  test.use({ storageState: { cookies: [], origins: [] }, serviceWorkers: "block" });

  test("the panel loads, answers and reopens a conversation", async ({
    page,
    baseURL,
    request,
  }) => {
    test.setTimeout(120_000);
    await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");
    await page.goto(`/ativos/${TICKER}`);
    let release: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route("**/*", async (route) => {
      if (route.request().headers()["next-action"] !== undefined) await held;
      await route.continue();
    });
    const action = page.waitForRequest((sent) => sent.headers()["next-action"] !== undefined);
    // Not by role: the open panel may hide the page from the accessibility tree.
    const add = page.locator("button", { hasText: "Adicionar à watchlist" });
    await add.click();
    await action;

    const panel = await openChat(page);
    const question = `Como está ${TICKER} com uma ação pendente`;
    await expect(await ask(panel, question)).toContainText(QUOTE);

    await panel.getByRole("button", { name: "Conversas anteriores" }).click();
    await page.getByRole("button", { name: new RegExp(`^${question}`) }).click();
    await expect(panel.getByRole("heading", { name: question })).toBeVisible();
    await expect(panel.getByRole("log")).toContainText(QUOTE);
    await expect(add).toBeDisabled();
    release();
  });
});
