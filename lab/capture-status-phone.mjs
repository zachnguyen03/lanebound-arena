import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const out = "/opt/cursor/artifacts";
const design = "/tmp/mobile-v1/screens/spec-status-row-8x.png";
fs.mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage({ viewport: { width: 844, height: 390 } });
await page.goto(
  "http://127.0.0.1:4173/?phone=1&sample=status-stack&tick=14",
  { waitUntil: "networkidle" },
);
await page.getByTestId("arena-canvas").waitFor({ state: "visible", timeout: 60_000 });
await page.waitForTimeout(400);
await page.screenshot({ path: path.join(out, "r2_status_row_phone.png") });

// Crop around map center (follow camera should center fight)
const crop = await page.evaluate(() => {
  const c = document.querySelector("[data-testid=arena-canvas]");
  if (!c) return null;
  const o = document.createElement("canvas");
  o.width = 320;
  o.height = 200;
  const x = o.getContext("2d");
  x.imageSmoothingEnabled = false;
  // Follow crops the arena; take a center window of the visible viewport via full page crop instead
  return null;
});
void crop;

// Full viewport crop of map window region
await page.screenshot({
  path: path.join(out, "r2_status_row_phone_crop.png"),
  clip: { x: 200, y: 60, width: 440, height: 260 },
});

const py = `
from PIL import Image
app = Image.open("/opt/cursor/artifacts/r2_status_row_phone.png").convert("RGBA")
des = Image.open(${JSON.stringify(design)}).convert("RGBA")
h = max(app.height, des.height)
def fit(im, h):
    if im.height == h: return im
    w = max(1, int(im.width * h / im.height))
    return im.resize((w, h), Image.NEAREST)
a, d = fit(app, h), fit(des, h)
out = Image.new("RGBA", (a.width + d.width + 8, h), (11, 14, 20, 255))
out.paste(a, (0, 0)); out.paste(d, (a.width + 8, 0))
out.save("/opt/cursor/artifacts/r2_sbs_status_row.png")
print("ok")
`;
spawnSync("python3", ["-c", py], { encoding: "utf8" });

// Overlap on this interactive phone watch state
// Ensure chrome is visible (auto-hides after 3s).
await page.mouse.click(420, 200);
await page.waitForTimeout(100);
const result = await page.evaluate(() => {
  const interactive = [
    ...document.querySelectorAll(
      "button, a, input, [role=button], .ctl span, .fab, .seg button",
    ),
  ].filter((el) => {
    const r = el.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const pe = getComputedStyle(el).pointerEvents;
    if (pe === "none") return false;
    const peParent = el.parentElement ? getComputedStyle(el.parentElement).pointerEvents : "auto";
    if (peParent === "none") return false;
    return true;
  });
  const covered = [];
  for (const el of interactive) {
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    if (cx < 0 || cy < 0 || cx > innerWidth || cy > innerHeight) continue;
    const top = document.elementFromPoint(cx, cy);
    if (!top) continue;
    if (!(el === top || el.contains(top) || top.contains(el))) {
      covered.push({
        el: el.getAttribute("aria-label") || el.textContent?.trim()?.slice(0, 40) || el.className,
        top: top.getAttribute("aria-label") || top.className || top.tagName,
      });
    }
  }
  return {
    checked: interactive.length,
    covered,
    horizontalScroll:
      document.documentElement.scrollWidth > document.documentElement.clientWidth + 1,
    vw: innerWidth,
    vh: innerHeight,
  };
});
fs.writeFileSync(path.join(out, "overlap_watch_phone_status.json"), JSON.stringify(result, null, 2));
console.log(result);

// Also desktop status full shot + crop refresh
const desk = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const sampleDir = "/agent/repos/lanebound-arena/apps/watch/public/samples/wave1";
const text = fs.readFileSync(path.join(sampleDir, "status-stack.jsonl"), "utf8");
await desk.goto("http://127.0.0.1:4173/");
await desk.getByTestId("file-input").setInputFiles({
  name: "status-stack.jsonl",
  mimeType: "application/jsonl",
  buffer: Buffer.from(text),
});
await desk.getByTestId("arena-canvas").waitFor({ state: "visible", timeout: 60_000 });
await desk.getByTestId("scrubber").fill("14");
await desk.waitForTimeout(150);
await desk.screenshot({ path: path.join(out, "r2_status_row_desktop.png") });
const deskCrop = await desk.evaluate(() => {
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
  Buffer.from(deskCrop.split(",")[1], "base64"),
);
await desk.close();
await browser.close();
console.log("done");
