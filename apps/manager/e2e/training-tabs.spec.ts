import { expect, test } from "@playwright/test";

test("the guide opens the Scrims tab and Auto-Book works from the first Training screen", async ({ page }) => {
  await page.goto("/#/new");
  await page.locator("a.region").first().click();
  await page.locator("#start").click();
  await page.locator('[data-tut-task="scrim"]').click();
  await expect(page.locator('[data-tr-tab="scrims"].on')).toBeVisible();
  await expect(page.locator("#book-scrim-btn")).toBeVisible();

  await page.locator('.tr-subtab[data-tr-tab="schedule"]').click();
  const toggle = page.locator("#auto-scrim-toggle");
  await expect(toggle).toHaveText(/OFF/);
  await toggle.click();
  await expect(toggle).toHaveText(/ON/);
  await expect(page.locator("[data-scrim-cancel]").first()).toBeAttached();
  await expect(page.locator('[data-tut-task="scrim"]')).toHaveClass(/done/);
});
