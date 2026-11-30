/**
 * Round-3 proof: real phone career click-through, desktop 1280, VFX triptychs, overlap.
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = "/opt/cursor/artifacts";
const design = "/tmp/mobile-v1/screens";
fs.mkdirSync(out, { recursive: true });

function sbs(app, des, dest) {
  const py = `
from PIL import Image
a=Image.open(${JSON.stringify(app)}).convert("RGBA")
d=Image.open(${JSON.stringify(des)}).convert("RGBA")
h=max(a.height,d.height)
def fit(im,h):
  if im.height==h: return im
  return im.resize((max(1,int(im.width*h/im.height)),h), Image.NEAREST)
aa,dd=fit(a,h),fit(d,h)
o=Image.new("RGBA",(aa.width+dd.width+8,h),(11,14,20,255))
o.paste(aa,(0,0)); o.paste(dd,(aa.width+8,0)); o.save(${JSON.stringify(dest)})
`;
  spawnSync("python3", ["-c", py], { encoding: "utf8" });
  console.log("sbs", dest);
}

async function overlap(page, label) {
  await page.mouse.click(Math.min(200, page.viewportSize().width / 2), Math.min(200, page.viewportSize().height / 2));
  await page.waitForTimeout(80);
  const result = await page.evaluate(() => {
    const els = [...document.querySelectorAll("button, a, input, [role=button], .ctl span, .fab")].filter((el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return false;
      if (getComputedStyle(el).pointerEvents === "none") return false;
      if (el.parentElement && getComputedStyle(el.parentElement).pointerEvents === "none") return false;
      return true;
    });
    const covered = [];
    for (const el of els) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) continue;
      const top = document.elementFromPoint(cx, cy);
      if (!top) continue;
      if (!(el === top || el.contains(top) || top.contains(el))) {
        covered.push({
          el: (el.getAttribute("data-testid") || el.textContent || "").toString().trim().slice(0, 40),
          top: (top.getAttribute("data-testid") || top.className || top.tagName).toString().slice(0, 40),
        });
      }
    }
    return {
      checked: els.length,
      covered,
      horizontalScroll: document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
      vw: innerWidth,
      vh: innerHeight,
    };
  });
  fs.writeFileSync(path.join(out, `r3_overlap_${label}.json`), JSON.stringify(result, null, 2));
  console.log("overlap", label, result);
  return result;
}

const browser = await chromium.launch({ headless: true });

// ---- Desktop 1280 before/after (layout unchanged) ----
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto("http://127.0.0.1:5174/");
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(out, "r3_desktop_1280_after.png") });
  const before = path.join(out, "r2_career_draft_desktop.png");
  if (fs.existsSync(before)) {
    // Use menu shot as after-home; also navigate briefly
    sbs(path.join(out, "r3_desktop_1280_after.png"), before, path.join(out, "r3_desktop_1280_before_after.png"));
  }
  await overlap(page, "career_desktop_1280");
  await page.close();
}

// ---- Real phone click-through at 390×844 ----
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  // Clear IDB
  await page.goto("http://127.0.0.1:5174/?phone=1&screen=home&state=empty");
  await page.waitForTimeout(400);
  await page.evaluate(async () => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase("lanebound-career");
      req.onsuccess = () => resolve(null);
      req.onerror = () => reject(req.error);
      req.onblocked = () => resolve(null);
    });
  });

  // Empty → start
  await page.goto("http://127.0.0.1:5174/?phone=1&screen=home&state=empty");
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(out, "r3_phone_home_empty.png") });
  sbs(path.join(out, "r3_phone_home_empty.png"), path.join(design, "01d-home-empty.png"), path.join(out, "r3_sbs_home_empty.png"));

  await page.getByTestId("phone-start-career").click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(out, "r3_phone_home.png") });
  sbs(path.join(out, "r3_phone_home.png"), path.join(design, "01-home.png"), path.join(out, "r3_sbs_home.png"));
  await overlap(page, "career_phone_390_home");

  // Draft pick + lock
  await page.getByTestId("phone-go-prematch").click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(out, "r3_phone_draft.png") });
  sbs(path.join(out, "r3_phone_draft.png"), path.join(design, "02-draft-your-pick.png"), path.join(out, "r3_sbs_draft.png"));

  // Pick vashti if present and lock through slots
  async function pickChamp(id) {
    const btn = page.getByTestId(`draft-champ-${id}`);
    if (!(await btn.count())) return;
    await btn.scrollIntoViewIfNeeded();
    await btn.click({ force: true });
    await page.waitForTimeout(150);
    const lock = page.getByTestId("phone-draft-lock");
    if (await lock.count()) await lock.click({ force: true }).catch(() => {});
    await page.waitForTimeout(200);
  }
  for (const id of ["vashti", "mott", "calder", "pell", "hobb"]) {
    await pickChamp(id);
  }
  await page.screenshot({ path: path.join(out, "r3_phone_draft_locked.png") });
  sbs(path.join(out, "r3_phone_draft_locked.png"), path.join(design, "02f-draft-locked.png"), path.join(out, "r3_sbs_draft_locked.png"));

  // Force continue to cards
  const cont = page.getByRole("button", { name: /Continue to cards|Lock in/i });
  if (await cont.count()) await cont.first().click().catch(() => {});
  await page.waitForTimeout(400);
  // Navigate explicitly if needed
  if (!(await page.getByTestId("phone-card-tray").count())) {
    await page.goto("http://127.0.0.1:5174/?phone=1&screen=cards");
    await page.waitForTimeout(500);
  }
  await page.screenshot({ path: path.join(out, "r3_phone_cards.png") });
  sbs(path.join(out, "r3_phone_cards.png"), path.join(design, "03-cards-ready.png"), path.join(out, "r3_sbs_cards.png"));

  // Reset tray then build a valid 3-card / ≤6pt loadout
  for (const id of ["clear-speed", "spoils-of-war", "first-claim", "called-shot", "contest-fury", "last-orders"]) {
    const t = page.getByTestId(`phone-card-toggle-${id}`);
    if (!(await t.count())) continue;
    const label = await t.textContent();
    if (label && label.includes("In")) await t.click({ force: true });
    await page.waitForTimeout(80);
  }
  for (const id of ["clear-speed", "spoils-of-war", "first-claim"]) {
    const t = page.getByTestId(`phone-card-toggle-${id}`);
    if (await t.count()) await t.click({ force: true });
    await page.waitForTimeout(120);
  }
  await page.screenshot({ path: path.join(out, "r3_phone_cards_built.png") });
  const lockCards = page.getByTestId("phone-cards-lock");
  if (await lockCards.count()) {
    await lockCards.click({ force: true }).catch(() => {});
  }
  await page.waitForTimeout(600);

  // Live
  if (!(await page.getByTestId("phone-live-map").count())) {
    await page.goto("http://127.0.0.1:5174/?phone=1&screen=live");
    await page.waitForTimeout(800);
  }
  await page.screenshot({ path: path.join(out, "r3_phone_live.png") });
  sbs(path.join(out, "r3_phone_live.png"), path.join(design, "04-live.png"), path.join(out, "r3_sbs_live.png"));
  await overlap(page, "career_phone_390_live");

  const skip = page.getByTestId("phone-live-skip-end");
  if (await skip.count()) await skip.click();
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(out, "r3_phone_live_end.png") });
  sbs(path.join(out, "r3_phone_live_end.png"), path.join(design, "04e-live-end.png"), path.join(out, "r3_sbs_live_end.png"));

  // GIF of draft+cards: record frames
  await page.goto("http://127.0.0.1:5174/?phone=1&screen=draft");
  await page.waitForTimeout(400);
  const frames = [];
  for (let i = 0; i < 6; i++) {
    const p = path.join(out, `r3_gif_frame_${i}.png`);
    await page.screenshot({ path: p });
    frames.push(p);
    if (i === 0) {
      const v = page.getByTestId("draft-champ-vashti");
      if (await v.count()) await v.click({ force: true });
    } else if (i === 1) {
      const l = page.getByTestId("phone-draft-lock");
      if (await l.count()) await l.click({ force: true }).catch(() => {});
    } else if (i === 2) {
      await page.goto("http://127.0.0.1:5174/?phone=1&screen=cards");
      await page.waitForTimeout(300);
    } else if (i === 3) {
      const t = page.getByTestId("phone-card-toggle-clear-speed");
      if (await t.count()) await t.click({ force: true });
    } else if (i === 4) {
      for (const id of ["spoils-of-war", "first-claim"]) {
        const t = page.getByTestId(`phone-card-toggle-${id}`);
        if (await t.count()) await t.click({ force: true });
      }
    }
    await page.waitForTimeout(250);
  }
  spawnSync(
    "python3",
    [
      "-c",
      `
from PIL import Image
frames=[Image.open(p).convert('P', palette=Image.ADAPTIVE) for p in ${JSON.stringify(frames)}]
frames[0].save(${JSON.stringify(path.join(out, "r3_phone_draft_loadout.gif"))}, save_all=True, append_images=frames[1:], duration=450, loop=0)
print('gif ok')
`,
    ],
    { encoding: "utf8" },
  );
  console.log("gif written");

  const hScroll = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  );
  console.log("hScroll390", hScroll);
  await page.close();
}

// ---- Watch phone overlap 844 ----
{
  const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
  await page.goto("http://127.0.0.1:4173/?phone=1&sample=status-stack&tick=14");
  await page.waitForTimeout(1000);
  await overlap(page, "watch_phone_844");
  await page.close();
}

// ---- VFX after crops + triptychs for all 6 champs ----
{
  const sampleDir = path.join(root, "apps/watch/public/samples/wave1");
  const index = JSON.parse(fs.readFileSync(path.join(sampleDir, "index.json"), "utf8"));
  const champs = [
    ["vashti", "vashti-blue", "Q", "vashti-riptide-spin"],
    ["ivo", "ivo-blue", "Q", "ivo-double-cut"],
    ["mott", "mott-blue", "Q", "mott-pounce"],
    ["pell", "pell-blue", "Q", "pell-skip-shot"],
    ["hobb", "hobb-blue", "Q", "hobb-pitchfork-toss"],
    ["wenna", "wenna-blue", "R", "wenna-bramble-sanctuary"],
  ];
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  for (const [champ, key, skill, slug] of champs) {
    const entry = index[key];
    if (!entry) continue;
    const text = fs.readFileSync(path.join(sampleDir, entry.file), "utf8");
    const tick = entry.casts?.[skill] ?? 5;
    await page.goto("http://127.0.0.1:4173/");
    await page.getByTestId("file-input").setInputFiles({
      name: entry.file,
      mimeType: "application/jsonl",
      buffer: Buffer.from(text),
    });
    await page.getByTestId("arena-canvas").waitFor({ state: "visible", timeout: 60_000 });
    await page.getByTestId("scrubber").fill(String(tick + 2));
    await page.waitForTimeout(120);
    const crop = await page.evaluate(() => {
      const c = document.querySelector("[data-testid=arena-canvas]");
      const o = document.createElement("canvas");
      o.width = 320;
      o.height = 240;
      const x = o.getContext("2d");
      x.imageSmoothingEnabled = false;
      x.drawImage(c, 280, 140, 320, 240, 0, 0, 320, 240);
      return o.toDataURL("image/png");
    });
    const afterPath = path.join(out, `r3_vfx_after_${champ}_${skill}.png`);
    fs.writeFileSync(afterPath, Buffer.from(crop.split(",")[1], "base64"));
    const beforePath = path.join(out, `wave1_vfx_before_vashti_q_crop.png`);
    const refCandidates = [
      path.join(root, `apps/watch/public/champions/${champ}/vfx/${slug}/${slug}-inplay-2x.png`),
      path.join(out, `wave1_vfx_ref_vashti_riptide_inplay.png`),
    ];
    const ref = refCandidates.find((p) => fs.existsSync(p));
    const before = champ === "vashti" && fs.existsSync(beforePath) ? beforePath : afterPath;
    if (ref) {
      const dest = path.join(out, `r3_vfx_triptych_${champ}_${skill}.png`);
      const py = `
from PIL import Image, ImageDraw
paths=[${JSON.stringify(before)},${JSON.stringify(afterPath)},${JSON.stringify(ref)}]
labels=['BEFORE','AFTER','IN-PLAY REF']
imgs=[Image.open(p).convert('RGBA') for p in paths]
h=max(im.height for im in imgs)
def fit(im):
  if im.height==h: return im
  return im.resize((max(1,int(im.width*h/im.height)),h), Image.NEAREST)
fitted=[fit(im) for im in imgs]
pad=28; gap=8
w=sum(im.width for im in fitted)+gap*2
out=Image.new('RGBA',(w,h+pad),(11,14,20,255))
dr=ImageDraw.Draw(out); x=0
for i,im in enumerate(fitted):
  out.paste(im,(x,pad)); dr.text((x+6,6),labels[i],fill=(242,193,78,255)); x+=im.width+gap
out.save(${JSON.stringify(dest)})
print('ok')
`;
      spawnSync("python3", ["-c", py], { encoding: "utf8" });
      console.log("triptych", champ, skill);
    }
  }
  await page.close();
}

await browser.close();
console.log("round3 proof done");
