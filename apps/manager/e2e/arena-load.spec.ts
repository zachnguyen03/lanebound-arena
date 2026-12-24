import { expect, test } from "@playwright/test";

// On a slow connection the match intro stays up and the match waits for the arena art, which the draft must already be fetching.
test("the intro and the match clock wait for the arena art, which loads during the draft", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>((r) => { release = r; });
  let terrainAsked = false;
  await page.route("**/layoutB-terrain-2x.png", async (route) => { terrainAsked = true; await held; await route.continue(); });

  await page.goto("/#/new");
  await page.locator("a.region").first().click();
  await page.locator("#start").click();
  const ready = page.locator("#continue:not([disabled])");
  await expect(ready).toBeVisible();
  while (!(await ready.textContent())?.includes("Play vs")) {
    await page.locator("#simmenu").click();
    await page.locator('[data-mode="match"]').click();
    await expect(ready).toBeVisible({ timeout: 120_000 });
  }
  await ready.click();
  await page.locator("#arNext").click();
  await page.locator("#lockcards").click();
  while (!(await page.locator("#start").count())) {
    if (await page.locator("#lock").count()) await page.locator("#lock").click();
    else await page.waitForTimeout(200);
  }
  expect.soft(terrainAsked, "arena art requested during the draft").toBe(true);

  await page.locator("#start").click();
  const intro = page.locator(".mi"), stage = page.locator("#stage");
  await expect(intro.locator(".mi-slab")).toHaveCount(10);
  expect(await intro.locator(".mi-hold").count()).toBeGreaterThan(0);
  await page.keyboard.press("Space"); // skips the animation, not the loading
  await expect(stage.getByText("Loading arena…")).toBeVisible({ timeout: 20_000 });
  await page.waitForTimeout(3000);
  await expect(intro).toBeVisible();
  await expect(stage.getByText("0:00", { exact: true })).toBeVisible();

  release();
  await expect(intro).toHaveCount(0, { timeout: 60_000 });
  await expect(stage.locator("canvas")).toBeVisible({ timeout: 60_000 });
  await expect(stage.getByText("0:00", { exact: true })).toHaveCount(0);
});
