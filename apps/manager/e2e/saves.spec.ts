import { expect, test, type Page } from "@playwright/test";

// Two careers in two slots: continuing one from its autosave must never write over the other.
const slotClub = (page: Page, i: number) => page.locator(".slot-row").nth(i).locator("b");

async function newCareer(page: Page, region: number) {
  await page.goto("/#/new");
  await page.locator("a.region").nth(region).click();
  await page.locator("#start").click();
  await expect(page.locator("header.top")).toBeVisible();
}

test("continuing from the autosave keeps the other career's slot", async ({ page }) => {
  await newCareer(page, 0);
  await newCareer(page, 1);
  await page.goto("/#/menu");
  const [clubA, clubB] = [await slotClub(page, 0).textContent(), await slotClub(page, 1).textContent()];
  expect(clubA).not.toBe(clubB);

  // Career B plays on until an autosave exists, then is resumed from it after a reload.
  await page.goto("/#/home");
  while (true) {
    await page.locator("#stepday").click();
    await expect(page.locator("#continue")).toBeVisible();
    await page.goto("/#/menu");
    await expect(page.locator(".slot-row")).toHaveCount(4);
    if (await slotClub(page, 3).count()) break;
    await page.goto("/#/home");
  }
  await page.reload();
  await page.locator('.slot-row [data-load="auto"]').click();
  await expect(page.locator("header.top")).toBeVisible();
  await page.goto("/#/settings");
  await page.locator("#quit").click();
  await page.waitForTimeout(1500); // the save on quit is not awaited by the menu
  await page.reload();
  await expect(slotClub(page, 0)).toHaveText(clubA!);
  await expect(slotClub(page, 1)).toHaveText(clubB!);
});

test("a new career with every slot full does not replace a saved one", async ({ page }) => {
  for (const r of [0, 1, 2]) await newCareer(page, r);
  await page.goto("/#/menu");
  await expect(page.locator(".slot-row b")).toHaveCount(3);
  const before = await page.locator(".slot-row b").allTextContents();
  await newCareer(page, 3);
  await page.goto("/#/menu");
  await expect(page.locator(".slot-row b")).toHaveCount(4);
  expect((await page.locator(".slot-row b").allTextContents()).slice(0, 3)).toEqual(before);
});
