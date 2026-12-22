import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, describe, expect, it, vi } from "vitest";
import { shipsInMobaBuild } from "../apps/moba-exhibition/vite.config.js";
import { loadChampionVisuals } from "../apps/moba-exhibition/src/champ-visuals.js";
import { KITS } from "../data/champions/kits.js";
import { AUTHORED_SKILL_VFX } from "../packages/match-presentation/src/index.js";

const PUBLIC = path.resolve(__dirname, "../apps/watch/public");
const CSS = path.resolve(__dirname, "../apps/moba-exhibition/src/styles.css");
const champs = Object.keys(KITS);
const onDisk = (file: string): boolean => existsSync(path.join(PUBLIC, file));

/** Runs the real champion loader against the public dir and records every path it asks for. */
async function loaderRequests(): Promise<string[]> {
  const asked: string[] = [];
  const ask = (url: string): boolean => {
    asked.push(url.slice(1));
    return onDisk(url.slice(1));
  };
  vi.stubGlobal("Image", class {
    naturalWidth = 1;
    onload = (): void => {};
    onerror = (): void => {};
    set src(url: string) {
      const found = ask(url);
      queueMicrotask(() => (found ? this.onload() : this.onerror()));
    }
  });
  vi.stubGlobal("fetch", async (url: string) => {
    const found = ask(url);
    return { ok: found, json: async () => JSON.parse(readFileSync(path.join(PUBLIC, url), "utf8")) as unknown };
  });
  await loadChampionVisuals(champs);
  return asked;
}

/** Strips of the effects the shared skill recipes name, as listed in each timing file (Watch also asks for 2x). */
function recipeStripFiles(): string[] {
  return Object.entries(AUTHORED_SKILL_VFX).flatMap(([champ, kit]) =>
    Object.values(kit)
      .flatMap((fx) => [fx.projectile, fx.smear, fx.groundFx, ...(fx.impact ?? [])])
      .flatMap((effect) => {
        const dir = `champions/${champ}/vfx/${effect}`;
        if (!effect || !onDisk(dir)) return [];
        const timing = readFileSync(path.join(PUBLIC, dir, `${effect}-timing.json`), "utf8");
        const strips = [...timing.matchAll(/"([^"/]+-(?:blue|red)-1x\.png)"/g)].map((m) => `${dir}/${m[1]}`);
        expect(strips, dir).not.toHaveLength(0);
        return [`${dir}/${effect}-timing.json`, ...strips, ...strips.map((s) => s.replace("-1x.png", "-2x.png"))];
      }),
  );
}

afterAll(() => vi.unstubAllGlobals());

describe("MOBA build public files", () => {
  it("ships every public path MOBA mode can build, and each exists", async () => {
    const fonts = [...readFileSync(CSS, "utf8").matchAll(/url\("\/([^"]+)"\)/g)].map((m) => m[1]!);
    const strips = recipeStripFiles();
    expect(champs).toHaveLength(30);
    expect(fonts.length).toBeGreaterThan(0);
    expect(strips.length).toBeGreaterThan(0);
    const wanted = [
      ...fonts,
      ...champs.map((c) => `champions/${c}/portrait.png`), // App.tsx side rails
      // The loader only tries mini-25d.png when the pose strip is missing.
      ...champs.map((c) => `champions/${c}/mini-25d.png`),
      ...(await loaderRequests()),
      ...strips,
    ];
    expect(wanted.filter((f) => !onDisk(f))).toEqual([]);
    expect(wanted.filter((f) => !shipsInMobaBuild(f))).toEqual([]);
  });

  it("leaves other modes and preview art out", () => {
    const shipped = readdirSync(PUBLIC, { recursive: true, encoding: "utf8" }).filter(shipsInMobaBuild);
    expect(shipped.filter((f) => /^(arena-sandbox|arenas|mobile|phone|samples|lab|champions\/portraits)\/|\.gif$|-inplay|-contact/.test(f))).toEqual([]);
  });
});
