import { expect, test } from "./tour";
import { registerAndSignIn } from "./helpers";

// The CI database holds a few sessions, never a year, so `/api/e2e/seed-relative-strength`
// replaces the ranking (docs/adr/0103), PETR4 first.
const e2eSecret = process.env.E2E_SECRET;

test.skip(!e2eSecret, "E2E_SECRET is not set; skipping the relative strength flow.");

test("open the relative strength tab and a ranked asset", async ({ page, baseURL, request }) => {
  await registerAndSignIn(page, request, baseURL, e2eSecret ?? "");

  const seeded = await page.request.post("/api/e2e/seed-relative-strength", {
    headers: { "x-e2e-secret": e2eSecret ?? "" },
  });
  expect(seeded.status()).toBe(201);

  await page.goto("/");
  await page.getByRole("tab", { name: "Força relativa" }).click();
  await expect(page).toHaveURL(/\?aba=forca-relativa$/);
  await expect(page.getByTestId("relative-strength-session")).toContainText("30 ações comparadas");
  const strongest = page.getByTestId("relative-strength-strongest");
  await expect(strongest.getByRole("link", { name: "PETR4" })).toBeVisible();

  await strongest.getByRole("link", { name: "PETR4" }).click();
  await expect(page).toHaveURL(/\/ativos\/PETR4$/);
  const panel = page.locator("#forca-relativa");
  await expect(panel.getByText("no terço das mais fortes")).toBeVisible();
  await panel.getByRole("link", { name: "Ver o ranking completo" }).click();
  await expect(page).toHaveURL(/\?aba=forca-relativa$/);
});
