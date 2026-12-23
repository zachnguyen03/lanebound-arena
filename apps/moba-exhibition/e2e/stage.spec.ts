import { existsSync } from "node:fs";
import { expect, test as base, type Page } from "@playwright/test";

/**
 * The match behind every test. When the simulation changes, pick the seed and times again here,
 * then `npm run moba:e2e -- --update-snapshots` retakes the pictures.
 * The simulation has changed since these were picked: pick the times again and retake the pictures
 * before the next e2e run.
 */
const MATCH = {
  seed: 20261221,
  /** Early lanes, for the whole map and the fog. */
  opening: 30,
  /** Champions channelling a recall, whose rings move unless motion is reduced. */
  recall: 186,
  /** Four on four with shots in the air, for the 16:9 camera. */
  fight: 425,
};

/** Every test fails on a console error or a request that did not bring its file. */
const test = base.extend<{ clean: void }>({
  clean: [
    async ({ page }, use) => {
      const bad: string[] = [];
      page.on("console", (m) => {
        if (m.type() === "error") bad.push(`console: ${m.text()}`);
      });
      page.on("pageerror", (e) => bad.push(`page: ${e.message}`));
      page.on("requestfailed", (r) => bad.push(`failed: ${r.url()}`));
      page.on("response", (r) => {
        // The preview server answers a missing file with index.html.
        const fallback = /\.\w+$/.test(new URL(r.url()).pathname) && r.headers()["content-type"]?.startsWith("text/html");
        if (r.status() >= 400 || fallback) bad.push(`${r.status()}: ${r.url()}`);
      });
      await use();
      expect(bad).toEqual([]);
    },
    { auto: true },
  ],
});

const stage = (page: Page) => page.locator(".moba-stage-3d");
const timeline = (page: Page) => page.getByRole("slider", { name: "Match time" });
const playButton = (page: Page) => page.locator(".controls .play");
const busy = (page: Page) => page.locator(".stage-busy");
const banner = (page: Page) => page.locator(".end");
const clock = async (page: Page) => Number(await page.locator(".moba-app").getAttribute("data-hud-time"));
/** The controls hide while playing: moving the mouse brings them back. */
async function wake(page: Page): Promise<void> {
  await page.mouse.move(600, 400);
  await page.mouse.move(610, 400);
}
async function press(page: Page, name: string | RegExp): Promise<void> {
  await wake(page);
  await page.getByRole("button", { name, exact: true }).click();
}
async function togglePlay(page: Page): Promise<void> {
  await wake(page);
  await playButton(page).click();
}

/** Loads the app on the table's seed, with the map on screen. It starts out playing. */
async function open(page: Page): Promise<void> {
  await page.goto("/");
  await expect(timeline(page)).toBeVisible({ timeout: 30_000 });
  await press(page, "New match");
  const seed = page.locator("#seed-input");
  if ((await seed.inputValue()) !== String(MATCH.seed)) {
    await seed.fill(String(MATCH.seed));
    await press(page, "Run");
    await expect(busy(page)).toHaveText("");
  } else await press(page, "New match");
  await expect(stage(page)).toHaveAttribute("data-drawn", /\d/);
}

/** Pauses at `t` and waits until that moment is drawn with all its pictures. */
async function seek(page: Page, t: number): Promise<void> {
  await timeline(page).fill(String(t));
  await expect(stage(page)).toHaveAttribute("data-drawn", t.toFixed(2));
}

/** Opens with time under the test's control: nothing moves until `clock.runFor`. */
async function openStopped(page: Page): Promise<number> {
  await page.clock.install({ time: 0 });
  await open(page);
  await page.clock.pauseAt(3_600_000);
  return Number(await timeline(page).getAttribute("max"));
}

test("plays from the start", async ({ page }) => {
  await open(page);
  await expect(playButton(page)).toHaveAccessibleName("Pause");
  const from = await clock(page);
  await expect.poll(() => clock(page)).toBeGreaterThan(from + 4);
});

test("pauses, scrubs, and plays at 2× and 8×", async ({ page }) => {
  await openStopped(page);
  await timeline(page).fill("100");
  await expect(playButton(page)).toHaveAccessibleName("Play");
  await page.clock.runFor(1000);
  expect(await clock(page)).toBe(100);

  for (const speed of [2, 8]) {
    await timeline(page).fill("100");
    await press(page, `${speed}x`);
    await togglePlay(page);
    await page.clock.runFor(2000);
    // The readout trails the replay by up to a tenth of a second.
    const gone = (await clock(page)) - 100;
    expect(gone, `${speed}×`).toBeGreaterThan(speed * 1.8);
    expect(gone, `${speed}×`).toBeLessThanOrEqual(speed * 2);
  }
  await togglePlay(page);
  await expect(playButton(page)).toHaveAccessibleName("Play");
});

test("shows the banner 2 s after the last frame", async ({ page }) => {
  const end = await openStopped(page);
  await timeline(page).fill(String(end - 1));
  await press(page, "1x");
  await togglePlay(page);
  // One second to the last frame, then not quite the two of the tail.
  await page.clock.runFor(2500);
  expect(await clock(page)).toBe(end);
  await expect(banner(page)).toHaveCount(0);
  await page.clock.runFor(900);
  await expect(banner(page)).toBeVisible();
  await expect(playButton(page)).toHaveAccessibleName("Play");
});

test("plays the same tail after a jump to the end", async ({ page }) => {
  const end = await openStopped(page);
  await timeline(page).fill(String(end));
  await expect(playButton(page)).toHaveAccessibleName("Pause");
  await page.clock.runFor(1500);
  await expect(banner(page)).toHaveCount(0);
  await page.clock.runFor(900);
  await expect(banner(page)).toBeVisible();
});

test("keeps the keyboard on the play button after Watch again and New seed", async ({ page }) => {
  // New seed draws its seed from Math.random: the same one every run.
  await page.addInitScript(() => {
    Math.random = () => 0.5;
  });
  const end = await openStopped(page);
  const finish = async () => {
    await timeline(page).fill(String(end));
    await page.clock.runFor(2500);
    await expect(banner(page)).toBeVisible();
  };

  await finish();
  await banner(page).getByRole("button", { name: "Watch again" }).click();
  await expect(playButton(page)).toBeFocused();
  await expect(playButton(page)).toHaveAccessibleName("Pause");
  await expect(banner(page)).toHaveCount(0);
  await page.clock.runFor(500);
  expect(await clock(page)).toBeLessThan(2);

  await finish();
  await banner(page).getByRole("button", { name: "New match" }).click();
  await press(page, "New seed");
  await expect(playButton(page)).toBeFocused();
  await expect(banner(page)).toHaveCount(0);
  await press(page, "New match");
  await expect(page.locator("#seed-input")).not.toHaveValue(String(MATCH.seed));
});

test("goes back to playback after a coach call", async ({ page }) => {
  await open(page);
  await seek(page, 100);
  await togglePlay(page);
  await press(page, "Coach");
  await press(page, "Group up");
  await expect(busy(page)).toHaveText("");
  await expect(page.getByRole("button", { name: "Clear calls" })).toBeVisible();
  await expect(playButton(page)).toHaveAccessibleName("Pause");
  // The same clock carries on; a new match would be back at zero.
  await expect.poll(() => clock(page)).toBeGreaterThan(104);
});

/** Keeps the DOM overlays, with their own animations, out of a picture of the map. */
const MAP_ONLY = { style: ".hud { visibility: hidden }" };

/** Mean brightness of a 2 × 2 unit patch of the full map around each spot (world units). */
async function brightness(page: Page, spots: Array<[number, number]>): Promise<number[]> {
  const shot = await stage(page).screenshot(MAP_ONLY);
  return page.evaluate(
    async ({ png, spots }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${png}`;
      await image.decode();
      const ctx = Object.assign(document.createElement("canvas"), { width: image.width, height: image.height }).getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      // The full map is the largest centred 16:9 box, 64 units each way.
      const wide = Math.min(image.width, (image.height * 16) / 9);
      const [ux, uy] = [wide / 64, (wide * 9) / 16 / 64];
      return spots.map(([x, y]) => {
        const left = (image.width - 64 * ux) / 2 + (x - 1) * ux;
        const top = (image.height - 64 * uy) / 2 + (y - 1) * uy;
        const { data } = ctx.getImageData(left, top, 2 * ux, 2 * uy);
        let sum = 0;
        for (let i = 0; i < data.length; i += 4) sum += data[i]! + data[i + 1]! + data[i + 2]!;
        return sum / (data.length / 4) / 3;
      });
    },
    { png: shot.toString("base64"), spots },
  );
}

test("fogs what each team cannot see", async ({ page }) => {
  await open(page);
  await press(page, "Full map");
  await seek(page, MATCH.opening);
  // A spot in each base, mirrored: blue's, then red's.
  const spots: Array<[number, number]> = [[6, 50], [50, 6]];
  const [blueLit, redLit] = await brightness(page, spots);
  for (const team of ["Blue", "Red"]) {
    await press(page, /^Fog/);
    await expect(page.getByRole("button", { name: `Fog: ${team.toLowerCase()}` })).toBeVisible();
    await expect
      .poll(async () => {
        const [blue, red] = await brightness(page, spots);
        const own = team === "Blue" ? blue! / blueLit! : red! / redLit!;
        const theirs = team === "Blue" ? red! / redLit! : blue! / blueLit!;
        return own > 0.9 && theirs < 0.8;
      }, { message: `${team} sees its own base and not the other` })
      .toBe(true);
  }
});

test("holds effects still with reduced motion, also when it changes while paused", async ({ page }) => {
  await open(page);
  await seek(page, MATCH.recall);
  const shot = () => stage(page).screenshot(MAP_ONLY);
  const moving = await shot();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(async () => (await shot()).equals(moving)).toBe(false);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect.poll(async () => (await shot()).equals(moving)).toBe(true);
});

test("says so without WebGL, and the match still plays", async ({ page }) => {
  await page.addInitScript(() => {
    const getContext = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...rest: unknown[]) {
      return /webgl/i.test(type) ? null : Reflect.apply(getContext, this, [type, ...rest]);
    } as typeof getContext;
  });
  await page.goto("/");
  await expect(page.getByRole("alert")).toHaveText("The map cannot be drawn: WebGL is not available. Check that hardware acceleration is on.", { timeout: 30_000 });
  const from = await clock(page);
  await expect.poll(() => clock(page)).toBeGreaterThan(from + 4);
});

const PICTURES = [
  { name: "full-map.png", at: MATCH.opening, view: "Full map", fog: false },
  { name: "fight.png", at: MATCH.fight, view: "Follow action", fog: false },
  { name: "fight-fog.png", at: MATCH.fight, view: "Follow action", fog: true },
];

for (const { name, at, view, fog } of PICTURES) {
  test(`looks as before: ${name}`, async ({ page }, info) => {
    const taking = info.config.updateSnapshots === "all" || info.config.updateSnapshots === "changed";
    const missing = !taking && !existsSync(info.snapshotPath(name, { kind: "screenshot" }));
    const why = `No baseline for ${name} yet: npm run moba:e2e -- --update-snapshots`;
    // The terminal does not show why a test was skipped.
    if (missing) console.log(why);
    test.skip(missing, why);
    await open(page);
    await press(page, view);
    if (fog) await press(page, /^Fog/);
    await page.evaluate(() => document.fonts.ready.then(() => undefined));
    await seek(page, at);
    await expect(page.locator(".screen-16x9")).toHaveScreenshot(name, { maxDiffPixelRatio: 0.01 });
  });
}
