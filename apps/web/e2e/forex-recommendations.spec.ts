import { expect, test } from "./tour";

import { registerAndSignIn } from "./helpers";

// docs/adr/0090 section 15. Needs E2E_SECRET (the verification-link route) and
// E2E_FOREX_REPLAY=1 (the synthetic provider and the clock cookie); see e2e/README.md.
//
// T1 and T2 are the same instants `forex-recommendations-replay.test.ts`
// (src/modules/forex) derives and exercises against the real engine path
// (findForexIdea at T1, scoreForexIdea at T2): T1 is two hours after the close of the
// D1 signal bar the trend reference reads before the documented fall
// (REPLAY_FALL_START, e2e-forex-replay.ts); T2 is one hour after the close of the D1
// session the fall's stop crossing falls inside. Keep these two ISO literals equal to
// that test's T1/T2 constants.
const T1 = "2027-01-19T00:00:00.000Z";
const T2 = "2027-01-19T23:00:00.000Z";

const e2eSecret = process.env.E2E_SECRET;
const replayOn = process.env.E2E_FOREX_REPLAY === "1";

test.skip(!e2eSecret || !replayOn, "needs E2E_SECRET and E2E_FOREX_REPLAY=1.");

const OTHER_DEFAULT_PAIRS = [
  "GBP/USD",
  "USD/JPY",
  "AUD/USD",
  "USD/CAD",
  "USD/CHF",
  "EUR/JPY",
  "USD/BRL",
];

async function setClock(
  page: import("@playwright/test").Page,
  baseURL: string | undefined,
  at: string,
) {
  await page
    .context()
    .addCookies([
      { name: "fetha-e2e-forex-now", value: at, url: baseURL ?? "http://localhost:3000" },
    ]);
}

test("a stopped-out idea scores the loss the card itself warned about", async ({
  page,
  baseURL,
  request,
}) => {
  test.setTimeout(180_000);
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  await page.goto("/configuracoes/forex");
  const twelveData = page.getByRole("region", { name: "Chave da Twelve Data" });
  await twelveData
    .getByRole("textbox", { name: "Chave da Twelve Data" })
    .fill("e2erecokey0123456789abcdefabcd01");
  await twelveData.getByRole("button", { name: "Salvar" }).click();
  await expect(page.getByTestId("forex-key-twelve_data-status")).toContainText("cd01");

  for (const label of OTHER_DEFAULT_PAIRS) {
    await page.getByRole("button", { name: `Remover ${label}` }).click();
    await expect(page.getByRole("button", { name: `Remover ${label}` })).toHaveCount(0);
  }
  await expect(page.getByRole("button", { name: "Remover EUR/USD" })).toBeVisible();

  // Pin the clock to T1 before /forex is ever opened: the mount's own sync (docs/adr/0090
  // section 5, step 1) never looks for ideas, only refreshes and scores what is already due, so
  // opening the page stores nothing that would otherwise sit in the record beside the one idea
  // this spec's own click finds and scores.
  await setClock(page, baseURL, T1);
  await page.goto("/forex");

  const studyPanel = page
    .locator("section")
    .filter({ has: page.getByRole("heading", { name: "Conta de estudo" }) });
  await studyPanel.getByRole("button", { name: "Editar" }).click();
  const dialog = page.getByRole("dialog", { name: "Conta de estudo" });
  await dialog.getByRole("combobox", { name: "Moeda da conta" }).click();
  await page.getByRole("option", { name: "USD", exact: true }).click();
  await dialog.getByRole("textbox", { name: "Capital" }).fill("10.000,00");
  await dialog.getByRole("textbox", { name: "Deslizamento (pips)" }).fill("0");
  await dialog.getByRole("textbox", { name: "Spread para todos os pares (pips)" }).fill("1");
  await dialog.getByRole("button", { name: "Salvar", exact: true }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("switch", { name: "Usar Rompimento de canal de Donchian 20/10" }).click();
  await page.getByRole("switch", { name: "Usar Reversão à média: Bollinger + RSI" }).click();
  await expect(
    page.getByRole("switch", { name: "Usar Tendência: cruzamento de médias 50/200" }),
  ).toHaveJSProperty("ariaChecked", "true");

  // The mount's own sync never searches for ideas; only this explicit click, with the study
  // account and the strategies now in place, does.
  await page.getByRole("button", { name: "Buscar recomendações" }).click();

  const card = page.getByTestId("forex-idea-card").filter({ hasText: "Compra EUR/USD" });
  await expect(card).toBeVisible({ timeout: 120_000 });
  await card.getByRole("button", { name: "Detalhes" }).click();
  await expect(card.getByText("Leituras dos indicadores no candle do sinal")).toBeVisible();

  const risk = await card
    .locator("dd")
    .filter({ hasText: /^(US\$|R\$)/ })
    .first()
    .innerText();

  await setClock(page, baseURL, T2);
  await page.goto("/forex");
  const recordHeading = page.getByRole("heading", { name: "Como as ideias envelheceram" });
  await expect(recordHeading).toBeVisible({ timeout: 120_000 });

  const record = page.locator("section").filter({ has: recordHeading });
  const stopValue = record
    .getByText("Stop", { exact: true })
    .locator("xpath=following-sibling::dd[1]");
  await expect(stopValue).toHaveText("1");
  await expect(record).toContainText(risk);
});
