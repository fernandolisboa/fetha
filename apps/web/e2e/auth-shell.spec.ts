import { expect, test } from "./tour";

test.use({ viewport: { width: 1440, height: 900 } });

test("/cadastro has a wider card and consent labels whose link flows inline", async ({ page }) => {
  await page.goto("/cadastro");

  const card = page.locator("main > div").first();
  const cardBox = await card.boundingBox();
  expect(cardBox?.width ?? 0).toBeGreaterThanOrEqual(480);

  for (const [id, linkName] of [
    ["termsAccepted", "Termos de uso"],
    ["privacyAccepted", "Política de privacidade"],
  ] as const) {
    const label = page.locator(`label[for="${id}"]`);
    await expect(label).toHaveCSS("display", "block");
    const labelBox = await label.boundingBox();
    const linkBox = await label.getByRole("link", { name: linkName }).boundingBox();
    expect(labelBox).not.toBeNull();
    expect(linkBox).not.toBeNull();
    // One line at this width: the link sits on the label's first line, not in a column of its own.
    expect(Math.abs((linkBox?.y ?? 0) - (labelBox?.y ?? 0))).toBeLessThan(6);
    expect(labelBox?.height ?? 0).toBeLessThan(26);
  }
});
