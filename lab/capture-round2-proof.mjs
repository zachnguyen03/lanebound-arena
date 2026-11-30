/**
 * Round-2 visual proof: status row, draft cards, VFX after, phone galleries,
 * side-by-side with design PNGs, and elementFromPoint overlap checks.
 */
import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const out = "/opt/cursor/artifacts";
const design = "/tmp/mobile-v1/screens";
fs.mkdirSync(out, { recursive: true });

function sideBySide(appPng, designPng, dest, label) {
  const py = `
from PIL import Image
app = Image.open(${JSON.stringify(appPng)}).convert("RGBA")
des = Image.open(${JSON.stringify(designPng)}).convert("RGBA")
# Match heights; keep aspect
h = max(app.height, des.height)
def fit(im, h):
    if im.height == h: return im
    w = max(1, int(im.width * h / im.height))
    return im.resize((w, h), Image.NEAREST)
a, d = fit(app, h), fit(des, h)
out = Image.new("RGBA", (a.width + d.width + 8, h), (11, 14, 20, 255))
out.paste(a, (0, 0))
out.paste(d, (a.width + 8, 0))
out.save(${JSON.stringify(dest)})
print("ok")
`;
  const r = spawnSync("python3", ["-c", py], { encoding: "utf8" });
  if (r.status !== 0) {
    fs.copyFileSync(appPng, dest);
    console.log("side-by-side fallback", label, r.stderr || r.stdout);
    return;
  }
  console.log("wrote", dest);
}

async function overlapCheck(page, label) {
  const result = await page.evaluate(() => {
    const interactive = [
      ...document.querySelectorAll(
        "button, a, input, [role=button], [data-testid^=btn], .ctl button, .fab, .tabbar button, .seg button",
      ),
    ].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    const hits = [];
    for (const el of interactive) {
      const r = el.getBoundingClientRect();
      const cx = r.left + r.width / 2;
      const cy = r.top + r.height / 2;
      if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) continue;
      const top = document.elementFromPoint(cx, cy);
      if (!top) {
        hits.push({ ok: false, reason: "null", testid: el.getAttribute("data-testid") });
        continue;
      }
      const covered = !(el === top || el.contains(top) || top.contains(el));
      if (covered) {
        hits.push({
          ok: false,
          testid: el.getAttribute("data-testid") || el.className,
          top: top.getAttribute("data-testid") || top.className || top.tagName,
        });
      }
    }
    const scrollX = document.documentElement.scrollWidth > document.documentElement.clientWidth + 1;
    return {
      checked: interactive.length,
      covered: hits,
      horizontalScroll: scrollX,
      vw: innerWidth,
      vh: innerHeight,
    };
  });
  const pathOut = path.join(out, `overlap_${label}.json`);
  fs.writeFileSync(pathOut, JSON.stringify(result, null, 2));
  console.log(
    "overlap",
    label,
    "checked",
    result.checked,
    "covered",
    result.covered.length,
    "hScroll",
    result.horizontalScroll,
  );
  return result;
}

const browser = await chromium.launch({ headless: true });

// ---- Desktop Watch: status stack + VFX after ----
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const sampleDir = path.join(root, "apps/watch/public/samples/wave1");
  const index = JSON.parse(fs.readFileSync(path.join(sampleDir, "index.json"), "utf8"));

  // Status stack
  {
    const entry = index["status-stack"];
    const text = fs.readFileSync(path.join(sampleDir, entry.file), "utf8");
    await page.goto("http://127.0.0.1:4173/");
    await page.getByTestId("file-input").setInputFiles({
      name: entry.file,
      mimeType: "application/jsonl",
      buffer: Buffer.from(text),
    });
    await page.getByTestId("arena-canvas").waitFor({ state: "visible", timeout: 60_000 });
    await page.getByTestId("scrubber").fill(String(entry.ticks.stack));
    await page.waitForTimeout(120);
    await page.screenshot({ path: path.join(out, "r2_status_row_desktop.png") });
    // Crop around center fight
    const crop = await page.evaluate(() => {
      const c = document.querySelector("[data-testid=arena-canvas]");
      const o = document.createElement("canvas");
      o.width = 320;
      o.height = 240;
      const x = o.getContext("2d");
      x.imageSmoothingEnabled = false;
      x.drawImage(c, 400, 140, 320, 240, 0, 0, 320, 240);
      return o.toDataURL("image/png");
    });
    fs.writeFileSync(
      path.join(out, "r2_status_row_desktop_crop.png"),
      Buffer.from(crop.split(",")[1], "base64"),
    );
  }

  // Vashti Q after crop
  {
    const entry = index["vashti-blue"];
    const text = fs.readFileSync(path.join(sampleDir, entry.file), "utf8");
    await page.goto("http://127.0.0.1:4173/");
    await page.getByTestId("file-input").setInputFiles({
      name: entry.file,
      mimeType: "application/jsonl",
      buffer: Buffer.from(text),
    });
    await page.getByTestId("arena-canvas").waitFor({ state: "visible", timeout: 60_000 });
    await page.getByTestId("scrubber").fill(String(entry.casts.Q + 2));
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
    fs.writeFileSync(
      path.join(out, "r2_vfx_after_vashti_q_crop.png"),
      Buffer.from(crop.split(",")[1], "base64"),
    );
    await overlapCheck(page, "watch_desktop_1280");
  }
  await page.close();
}

// ---- Career draft (no broken images) ----
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  // dump session
  const gen = spawnSync("npx", ["tsx", "lab/dump-career-session.ts"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 8 << 20,
  });
  const json = (gen.stdout || "")
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.startsWith("{"));
  if (!json) throw new Error("dump-career-session produced no JSON");
  await page.goto("http://127.0.0.1:5174/");
  await page.waitForTimeout(400);
  await page.evaluate(async (text) => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open("lanebound-career", 1);
      req.onupgradeneeded = () => {
        if (!req.result.objectStoreNames.contains("save")) req.result.createObjectStore("save");
      };
      req.onsuccess = () => {
        const tx = req.result.transaction("save", "readwrite");
        tx.objectStore("save").put(text, "current");
        tx.oncomplete = () => resolve(null);
        tx.onerror = () => reject(tx.error);
      };
      req.onerror = () => reject(req.error);
    });
  }, json);
  await page.reload();
  await page.waitForTimeout(800);
  await page.getByRole("button", { name: /Continue/i }).first().click();
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: /Continue/i }).first().click();
  await page.waitForTimeout(400);
  await page.getByRole("button", { name: /^Draft$/i }).click();
  await page.waitForTimeout(500);
  // Force error handlers by waiting for images
  await page.waitForTimeout(800);
  const broken = await page.evaluate(() =>
    [...document.querySelectorAll("img")].filter((i) => !i.complete || i.naturalWidth === 0).map((i) => i.src),
  );
  fs.writeFileSync(path.join(out, "r2_draft_broken_imgs.json"), JSON.stringify(broken, null, 2));
  await page.screenshot({ path: path.join(out, "r2_career_draft_desktop.png") });
  console.log("draft broken imgs", broken.length);
  await overlapCheck(page, "career_desktop_1280");
  await page.close();
}

// ---- Phone career gallery states (390×844) ----
{
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const states = [
    "01-home",
    "01b-home-success",
    "01c-home-loading",
    "01d-home-empty",
    "01e-home-error",
    "02-draft-your-pick",
    "02b-draft-their-turn",
    "02c-draft-loading",
    "02d-draft-error",
    "02e-draft-empty-filter",
    "02f-draft-locked",
    "03-cards-ready",
    "03b-cards-empty",
    "03c-cards-full",
    "03d-cards-invalid",
    "03e-cards-loading",
    "03f-cards-error",
    "03g-cards-revealed",
    "03h-cards-detail",
    "04-live",
    "04b-live-queued",
    "04c-live-loading",
    "04d-live-error",
    "04e-live-end",
  ];
  for (const id of states) {
    await page.goto(`http://127.0.0.1:5174/phone/${id}.html`);
    await page.waitForTimeout(200);
    const appPath = path.join(out, `r2_phone_${id}.png`);
    await page.screenshot({ path: appPath });
    const designPng = path.join(design, `${id}.png`);
    if (fs.existsSync(designPng)) {
      sideBySide(appPath, designPng, path.join(out, `r2_sbs_${id}.png`), id);
    }
  }
  await page.goto("http://127.0.0.1:5174/?phone=1");
  await page.waitForTimeout(600);
  await overlapCheck(page, "career_phone_390");
  const hScroll = await page.evaluate(
    () => document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
  );
  console.log("career phone hScroll", hScroll);
  await page.close();
}

// ---- Phone Watch gallery (844×390) ----
{
  const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
  const states = [
    "05-watch",
    "05b-watch-whole",
    "05c-watch-hidden",
    "05d-watch-loading",
    "05e-watch-error",
    "05f-watch-end",
    "05g-watch-safe",
  ];
  for (const id of states) {
    // watch gallery is on watch preview — phone HTML may live under career or watch public
    const urls = [
      `http://127.0.0.1:4173/phone/${id}.html`,
      `http://127.0.0.1:5174/phone/${id}.html`,
    ];
    let ok = false;
    for (const u of urls) {
      const res = await page.goto(u);
      if (res && res.ok()) {
        ok = true;
        break;
      }
    }
    if (!ok) {
      console.log("missing phone html", id);
      continue;
    }
    await page.waitForTimeout(200);
    const appPath = path.join(out, `r2_phone_${id}.png`);
    await page.screenshot({ path: appPath });
    const designPng = path.join(design, `${id}.png`);
    if (fs.existsSync(designPng)) {
      sideBySide(appPath, designPng, path.join(out, `r2_sbs_${id}.png`), id);
    }
  }
  await page.goto("http://127.0.0.1:4173/?phone=1");
  await page.waitForTimeout(800);
  await overlapCheck(page, "watch_phone_844");
  await page.close();
}

// ---- Phone status row (Watch landscape with fixture) ----
{
  const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
  const sampleDir = path.join(root, "apps/watch/public/samples/wave1");
  const index = JSON.parse(fs.readFileSync(path.join(sampleDir, "index.json"), "utf8"));
  const entry = index["status-stack"];
  const text = fs.readFileSync(path.join(sampleDir, entry.file), "utf8");
  await page.goto("http://127.0.0.1:4173/?phone=1");
  await page.waitForTimeout(500);
  // Try file input if present
  const fi = page.getByTestId("file-input");
  if (await fi.count()) {
    await fi.setInputFiles({
      name: entry.file,
      mimeType: "application/jsonl",
      buffer: Buffer.from(text),
    });
    await page.waitForTimeout(800);
    const scrub = page.getByTestId("scrubber");
    if (await scrub.count()) await scrub.fill(String(entry.ticks.stack));
  }
  await page.screenshot({ path: path.join(out, "r2_status_row_phone.png") });
  sideBySide(
    path.join(out, "r2_status_row_phone.png"),
    path.join(design, "spec-status-row-8x.png"),
    path.join(out, "r2_sbs_status_row.png"),
    "status-row",
  );
  await page.close();
}

await browser.close();

// VFX before / after / in-play reference strip
{
  const before = path.join(out, "wave1_vfx_before_vashti_q_crop.png");
  const after = path.join(out, "r2_vfx_after_vashti_q_crop.png");
  const ref = path.join(out, "wave1_vfx_ref_vashti_riptide_inplay.png");
  if (fs.existsSync(before) && fs.existsSync(after) && fs.existsSync(ref)) {
    const py = `
from PIL import Image, ImageDraw, ImageFont
imgs = []
labels = ["BEFORE", "AFTER", "IN-PLAY REF"]
paths = [${JSON.stringify(before)}, ${JSON.stringify(after)}, ${JSON.stringify(ref)}]
for p in paths:
    imgs.append(Image.open(p).convert("RGBA"))
h = max(im.height for im in imgs)
def fit(im):
    if im.height == h: return im
    w = max(1, int(im.width * h / im.height))
    return im.resize((w, h), Image.NEAREST)
fitted = [fit(im) for im in imgs]
pad = 28
gap = 8
w = sum(im.width for im in fitted) + gap * 2
out_im = Image.new("RGBA", (w, h + pad), (11, 14, 20, 255))
draw = ImageDraw.Draw(out_im)
x = 0
for i, im in enumerate(fitted):
    out_im.paste(im, (x, pad))
    draw.text((x + 6, 6), labels[i], fill=(242, 193, 78, 255))
    x += im.width + gap
out_im.save(${JSON.stringify(path.join(out, "r2_vfx_before_after_ref.png"))})
print("ok")
`;
    spawnSync("python3", ["-c", py], { encoding: "utf8" });
    console.log("wrote r2_vfx_before_after_ref.png");
  }
}

console.log("done");
