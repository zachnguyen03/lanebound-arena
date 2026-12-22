import type { MinionKind, MobaTeam } from "@sim/moba/index";

const SPRITE_SIZE = 96;
const INK = "#09151D";
const SLATE_DARK = "#263540";
const SLATE_MID = "#3b4f5c";
const SLATE_LIGHT = "#6c8490";
const SLATE_HI = "#8ba3ae";
const GOLD_DARK = "#6b4a1f";
const GOLD_MID = "#d4a238";
const GOLD_LIGHT = "#f2c14e";
const CREAM = "#f2e7c9";
const CREAM_SHADE = "#d2be90";
const WOOD_DARK = "#3a281a";
const WOOD_MID = "#5d422a";

interface TeamPalette {
  core: string;
  mid: string;
  glow: string;
  deep: string;
  rgb: string;
}

const TEAM_PALETTE: Record<MobaTeam, TeamPalette> = {
  blue: {
    deep: "#1b4e8c",
    mid: "#4da3ff",
    glow: "#8bd8ff",
    core: "#e8faff",
    rgb: "77,163,255",
  },
  red: {
    deep: "#7a1d36",
    mid: "#e44e70",
    glow: "#f5477a",
    core: "#ffe3ea",
    rgb: "245,71,122",
  },
};

const spriteCache = new Map<string, HTMLCanvasElement>();

function makeCanvas(): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = SPRITE_SIZE;
  canvas.height = SPRITE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Could not acquire 2D context for minion sprite");
  }
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  return { canvas, ctx };
}

function slateGrad(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, SLATE_HI);
  g.addColorStop(0.42, SLATE_LIGHT);
  g.addColorStop(0.8, SLATE_MID);
  g.addColorStop(1, SLATE_DARK);
  return g;
}

function goldGrad(
  ctx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): CanvasGradient {
  const g = ctx.createLinearGradient(x0, y0, x1, y1);
  g.addColorStop(0, GOLD_LIGHT);
  g.addColorStop(0.55, GOLD_MID);
  g.addColorStop(1, GOLD_DARK);
  return g;
}

function drawArcaneOrb(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  r: number,
  pal: TeamPalette,
): void {
  const halo = ctx.createRadialGradient(x, y, r * 0.2, x, y, r * 2.2);
  halo.addColorStop(0, `rgba(${pal.rgb},0.65)`);
  halo.addColorStop(0.55, `rgba(${pal.rgb},0.22)`);
  halo.addColorStop(1, `rgba(${pal.rgb},0)`);
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(x, y, r * 2.2, 0, Math.PI * 2);
  ctx.fill();

  const orb = ctx.createRadialGradient(x - r * 0.28, y - r * 0.28, r * 0.1, x, y, r);
  orb.addColorStop(0, pal.core);
  orb.addColorStop(0.45, pal.glow);
  orb.addColorStop(1, pal.mid);
  ctx.fillStyle = orb;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2;
  ctx.stroke();
}

function drawBannerPennant(ctx: CanvasRenderingContext2D, pal: TeamPalette, kind: MinionKind): void {
  const poleX = kind === "siege" ? 64 : kind === "super" ? 67 : 63;
  const topY = kind === "siege" ? 14 : 9;
  const baseY = kind === "siege" ? 58 : 66;

  // Pole behind right shoulder
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5.5;
  ctx.beginPath();
  ctx.moveTo(poleX, baseY);
  ctx.lineTo(poleX, topY);
  ctx.stroke();

  ctx.strokeStyle = GOLD_MID;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(poleX, baseY);
  ctx.lineTo(poleX, topY);
  ctx.stroke();

  // Waving pennant cloth
  ctx.beginPath();
  ctx.moveTo(poleX + 1, topY + 2);
  ctx.quadraticCurveTo(poleX + 12, topY - 1, poleX + 23, topY + 6);
  ctx.quadraticCurveTo(poleX + 20, topY + 12, poleX + 25, topY + 17);
  ctx.lineTo(poleX + 17, topY + 15);
  ctx.quadraticCurveTo(poleX + 10, topY + 20, poleX + 1, topY + 18);
  ctx.closePath();

  const cloth = ctx.createLinearGradient(poleX, topY, poleX + 24, topY + 18);
  cloth.addColorStop(0, CREAM);
  cloth.addColorStop(0.55, CREAM_SHADE);
  cloth.addColorStop(1, GOLD_LIGHT);
  ctx.fillStyle = cloth;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Gold border trim along top/bottom edges
  ctx.strokeStyle = GOLD_MID;
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.moveTo(poleX + 2, topY + 4);
  ctx.quadraticCurveTo(poleX + 11, topY + 2, poleX + 20, topY + 7);
  ctx.stroke();

  // Team seal diamond in center of banner
  ctx.fillStyle = pal.mid;
  ctx.beginPath();
  ctx.moveTo(poleX + 11, topY + 7);
  ctx.lineTo(poleX + 15, topY + 11);
  ctx.lineTo(poleX + 11, topY + 15);
  ctx.lineTo(poleX + 7, topY + 11);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = GOLD_DARK;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Gold finial spear tip
  ctx.fillStyle = GOLD_LIGHT;
  ctx.beginPath();
  ctx.moveTo(poleX, topY - 5);
  ctx.lineTo(poleX + 3.2, topY + 1);
  ctx.lineTo(poleX, topY + 3.2);
  ctx.lineTo(poleX - 3.2, topY + 1);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke();
}

function drawMeleeMinion(ctx: CanvasRenderingContext2D, pal: TeamPalette, banner: boolean): void {
  if (banner) drawBannerPennant(ctx, pal, "melee");

  // Cloak / cape back peeking under cuirass
  ctx.fillStyle = pal.deep;
  ctx.beginPath();
  ctx.moveTo(35, 48);
  ctx.lineTo(61, 48);
  ctx.lineTo(64, 72);
  ctx.lineTo(32, 72);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.5;
  ctx.stroke();

  // Boots grounded at y = 82
  for (const bx of [37, 51]) {
    ctx.fillStyle = SLATE_DARK;
    ctx.beginPath();
    ctx.roundRect(bx, 68, 10, 14, 3);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    ctx.fillStyle = GOLD_MID;
    ctx.fillRect(bx + 2, 70, 6, 2.5);
  }

  // Right weapon arm + raised short blade
  ctx.save();
  ctx.translate(65, 50);
  ctx.rotate(0.28);
  // Blade
  ctx.beginPath();
  ctx.moveTo(-2, 0);
  ctx.lineTo(-4, -22);
  ctx.lineTo(1, -29);
  ctx.lineTo(6, -22);
  ctx.lineTo(4, 0);
  ctx.closePath();
  const blade = ctx.createLinearGradient(-4, 0, 6, 0);
  blade.addColorStop(0, "#9ab0ba");
  blade.addColorStop(0.5, "#dbe9ef");
  blade.addColorStop(1, "#5c7380");
  ctx.fillStyle = blade;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.2;
  ctx.stroke();
  // Crossguard
  ctx.fillStyle = goldGrad(ctx, -8, -1, 10, 4);
  ctx.beginPath();
  ctx.roundRect(-8, -2, 18, 5, 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.stroke();
  ctx.restore();

  // Cuirass torso
  ctx.beginPath();
  ctx.moveTo(32, 46);
  ctx.lineTo(64, 46);
  ctx.lineTo(60, 70);
  ctx.lineTo(36, 70);
  ctx.closePath();
  ctx.fillStyle = slateGrad(ctx, 32, 46, 64, 70);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Gold belt & trim
  ctx.fillStyle = goldGrad(ctx, 35, 62, 61, 67);
  ctx.fillRect(36, 61, 24, 5);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 61, 24, 5);

  // Team sash diamond on chest
  ctx.fillStyle = pal.mid;
  ctx.beginPath();
  ctx.moveTo(48, 49);
  ctx.lineTo(54, 55);
  ctx.lineTo(48, 60);
  ctx.lineTo(42, 55);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = GOLD_LIGHT;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Shoulder pauldrons
  for (const px of [32, 64]) {
    ctx.beginPath();
    ctx.arc(px, 47, 8, Math.PI * 0.9, Math.PI * 2.1);
    ctx.closePath();
    ctx.fillStyle = slateGrad(ctx, px - 8, 40, px + 8, 50);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.2;
    ctx.stroke();
    ctx.strokeStyle = GOLD_MID;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.arc(px, 47, 6.2, Math.PI * 1.05, Math.PI * 1.95);
    ctx.stroke();
  }

  // Hooded / helmed head
  ctx.beginPath();
  ctx.moveTo(32, 42);
  ctx.quadraticCurveTo(32, 21, 48, 19);
  ctx.quadraticCurveTo(64, 21, 64, 42);
  ctx.quadraticCurveTo(56, 48, 48, 48);
  ctx.quadraticCurveTo(40, 48, 32, 42);
  ctx.closePath();
  ctx.fillStyle = slateGrad(ctx, 32, 19, 64, 48);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Helmet crest
  ctx.fillStyle = goldGrad(ctx, 44, 15, 52, 28);
  ctx.beginPath();
  ctx.moveTo(45, 22);
  ctx.quadraticCurveTo(48, 13, 51, 22);
  ctx.lineTo(50, 29);
  ctx.lineTo(46, 29);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Dark visor recess
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.roundRect(37, 30, 22, 10, 4);
  ctx.fill();

  // Glowing visor eyes
  for (const ex of [43, 53]) {
    ctx.fillStyle = pal.glow;
    ctx.beginPath();
    ctx.ellipse(ex, 35, 3.2, 2.2, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.core;
    ctx.beginPath();
    ctx.arc(ex, 34.6, 1.3, 0, Math.PI * 2);
    ctx.fill();
  }

  // Kite shield on the left
  ctx.save();
  ctx.translate(27, 56);
  ctx.rotate(-0.12);
  ctx.beginPath();
  ctx.moveTo(-12, -14);
  ctx.lineTo(12, -14);
  ctx.lineTo(11, 2);
  ctx.quadraticCurveTo(9, 13, 0, 19);
  ctx.quadraticCurveTo(-9, 13, -11, 2);
  ctx.closePath();
  ctx.fillStyle = slateGrad(ctx, -12, -14, 12, 18);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.8;
  ctx.stroke();

  // Gold rim
  ctx.beginPath();
  ctx.moveTo(-9, -11);
  ctx.lineTo(9, -11);
  ctx.lineTo(8.2, 1);
  ctx.quadraticCurveTo(6.5, 10, 0, 15);
  ctx.quadraticCurveTo(-6.5, 10, -8.2, 1);
  ctx.closePath();
  ctx.strokeStyle = GOLD_LIGHT;
  ctx.lineWidth = 2.1;
  ctx.stroke();

  // Luminous team emblem on shield
  ctx.fillStyle = pal.mid;
  ctx.beginPath();
  ctx.moveTo(0, -6);
  ctx.lineTo(5.5, 1);
  ctx.lineTo(0, 8.5);
  ctx.lineTo(-5.5, 1);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = pal.core;
  ctx.beginPath();
  ctx.arc(0, 0.5, 1.9, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawCasterMinion(ctx: CanvasRenderingContext2D, pal: TeamPalette, banner: boolean): void {
  if (banner) drawBannerPennant(ctx, pal, "caster");

  // Flowing robe body grounded at y = 82
  ctx.beginPath();
  ctx.moveTo(39, 36);
  ctx.lineTo(57, 36);
  ctx.quadraticCurveTo(66, 58, 67, 81);
  ctx.quadraticCurveTo(48, 84, 29, 81);
  ctx.quadraticCurveTo(30, 58, 39, 36);
  ctx.closePath();
  const robe = ctx.createLinearGradient(29, 36, 67, 82);
  robe.addColorStop(0, SLATE_LIGHT);
  robe.addColorStop(0.48, SLATE_MID);
  robe.addColorStop(1, SLATE_DARK);
  ctx.fillStyle = robe;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Inner team stole / front drape
  ctx.beginPath();
  ctx.moveTo(43, 41);
  ctx.lineTo(53, 41);
  ctx.lineTo(56, 79);
  ctx.lineTo(40, 79);
  ctx.closePath();
  ctx.fillStyle = pal.deep;
  ctx.fill();
  ctx.strokeStyle = GOLD_MID;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Center gold rune trim
  ctx.strokeStyle = GOLD_LIGHT;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(48, 44);
  ctx.lineTo(48, 76);
  ctx.stroke();

  // Hem gold trim
  ctx.strokeStyle = GOLD_MID;
  ctx.lineWidth = 2.4;
  ctx.beginPath();
  ctx.moveTo(32, 76.5);
  ctx.quadraticCurveTo(48, 79.5, 64, 76.5);
  ctx.stroke();

  // Layered shoulder mantle
  ctx.beginPath();
  ctx.moveTo(30, 48);
  ctx.quadraticCurveTo(37, 38, 48, 38);
  ctx.quadraticCurveTo(59, 38, 66, 48);
  ctx.quadraticCurveTo(58, 54, 48, 52);
  ctx.quadraticCurveTo(38, 54, 30, 48);
  ctx.closePath();
  ctx.fillStyle = slateGrad(ctx, 30, 38, 66, 54);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.2;
  ctx.stroke();

  // Gold clasp at collar
  ctx.fillStyle = GOLD_LIGHT;
  ctx.beginPath();
  ctx.arc(48, 44, 3.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.6;
  ctx.stroke();

  // Pointed acolyte hood
  ctx.beginPath();
  ctx.moveTo(34, 40);
  ctx.quadraticCurveTo(33, 25, 48, 12);
  ctx.quadraticCurveTo(54, 18, 62, 26);
  ctx.quadraticCurveTo(64, 35, 61, 41);
  ctx.quadraticCurveTo(48, 46, 34, 40);
  ctx.closePath();
  ctx.fillStyle = slateGrad(ctx, 34, 12, 62, 44);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Gold hood edge
  ctx.strokeStyle = GOLD_MID;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(36, 37);
  ctx.quadraticCurveTo(48, 22, 60, 37);
  ctx.stroke();

  // Deep hood shadow face
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.ellipse(48, 34, 9.5, 6.8, 0, 0, Math.PI * 2);
  ctx.fill();

  // Glowing arcane eyes
  for (const ex of [44, 52]) {
    ctx.fillStyle = pal.glow;
    ctx.beginPath();
    ctx.ellipse(ex, 34, 2.7, 2.1, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.core;
    ctx.beginPath();
    ctx.arc(ex, 33.5, 1.1, 0, Math.PI * 2);
    ctx.fill();
  }

  // Tall crystal staff on the right side
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(71, 81);
  ctx.lineTo(75, 29);
  ctx.stroke();

  ctx.strokeStyle = GOLD_DARK;
  ctx.lineWidth = 3.2;
  ctx.beginPath();
  ctx.moveTo(71, 81);
  ctx.lineTo(75, 29);
  ctx.stroke();

  // Gold cradle claw around orb
  ctx.strokeStyle = INK;
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.arc(75, 22, 9.2, 0.25 * Math.PI, 0.75 * Math.PI);
  ctx.stroke();
  ctx.strokeStyle = GOLD_LIGHT;
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.arc(75, 22, 9.2, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.stroke();

  // Glowing arcane crystal orb
  drawArcaneOrb(ctx, 75, 20, 6.8, pal);
}

function drawWheel(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  // Tire
  ctx.fillStyle = SLATE_DARK;
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.6;
  ctx.stroke();

  // Inner wood/slate face
  ctx.fillStyle = WOOD_DARK;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 3.6, 0, Math.PI * 2);
  ctx.fill();

  // Spokes
  ctx.strokeStyle = SLATE_LIGHT;
  ctx.lineWidth = 2.2;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(cx - Math.cos(a) * (r - 3.5), cy - Math.sin(a) * (r - 3.5));
    ctx.lineTo(cx + Math.cos(a) * (r - 3.5), cy + Math.sin(a) * (r - 3.5));
    ctx.stroke();
  }

  // Gold rim highlight & hub
  ctx.strokeStyle = GOLD_MID;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.arc(cx, cy, r - 2.2, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = GOLD_LIGHT;
  ctx.beginPath();
  ctx.arc(cx, cy, 4, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.8;
  ctx.stroke();
}

function drawSiegeMinion(ctx: CanvasRenderingContext2D, pal: TeamPalette, banner: boolean): void {
  if (banner) drawBannerPennant(ctx, pal, "siege");

  // Rear axle timber & undercarriage
  ctx.fillStyle = WOOD_MID;
  ctx.beginPath();
  ctx.roundRect(18, 52, 58, 16, 4);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.8;
  ctx.stroke();

  // Slate armor side plates
  ctx.fillStyle = slateGrad(ctx, 20, 48, 72, 66);
  ctx.beginPath();
  ctx.moveTo(22, 65);
  ctx.lineTo(28, 45);
  ctx.lineTo(66, 45);
  ctx.lineTo(74, 65);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.6;
  ctx.stroke();

  // Heavy angled bronze-and-slate cannon barrel
  ctx.save();
  ctx.translate(46, 44);
  ctx.rotate(-0.24);
  ctx.beginPath();
  ctx.moveTo(-26, -11);
  ctx.lineTo(28, -14);
  ctx.lineTo(31, -17);
  ctx.lineTo(35, -17);
  ctx.lineTo(35, 17);
  ctx.lineTo(31, 17);
  ctx.lineTo(28, 14);
  ctx.lineTo(-26, 11);
  ctx.closePath();
  const barrel = ctx.createLinearGradient(0, -16, 0, 16);
  barrel.addColorStop(0, SLATE_HI);
  barrel.addColorStop(0.35, SLATE_LIGHT);
  barrel.addColorStop(0.75, SLATE_MID);
  barrel.addColorStop(1, SLATE_DARK);
  ctx.fillStyle = barrel;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Gold barrel bands
  for (const bx of [-16, 2, 20]) {
    ctx.fillStyle = goldGrad(ctx, bx, -14, bx + 5, 14);
    ctx.fillRect(bx, -13, 5.5, 26);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(bx, -13, 5.5, 26);
  }

  // Team arcane side seam glow
  ctx.fillStyle = pal.glow;
  ctx.fillRect(-10, -2, 29, 4);

  // Breech cap knob
  ctx.fillStyle = GOLD_MID;
  ctx.beginPath();
  ctx.arc(-30, 0, 5.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.6;
  ctx.stroke();

  // Glowing arcane muzzle core
  drawArcaneOrb(ctx, 32, 0, 6.2, pal);
  ctx.restore();

  // Front & rear spoked iron wheels grounded at y = 82 (center y = 69, r = 13)
  drawWheel(ctx, 30, 69, 13);
  drawWheel(ctx, 64, 69, 13);
}

function drawSuperMinion(ctx: CanvasRenderingContext2D, pal: TeamPalette, banner: boolean): void {
  if (banner) drawBannerPennant(ctx, pal, "super");

  // Flowing heavy back cape
  ctx.fillStyle = pal.deep;
  ctx.beginPath();
  ctx.moveTo(26, 40);
  ctx.lineTo(70, 40);
  ctx.lineTo(76, 74);
  ctx.lineTo(20, 74);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3.8;
  ctx.stroke();

  // Massive armored greaves grounded at y = 82
  for (const bx of [31, 51]) {
    ctx.fillStyle = slateGrad(ctx, bx, 64, bx + 14, 82);
    ctx.beginPath();
    ctx.roundRect(bx, 63, 14, 19, 3);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 3.8;
    ctx.stroke();

    ctx.fillStyle = goldGrad(ctx, bx, 66, bx + 14, 70);
    ctx.fillRect(bx + 1, 66, 12, 3.5);
  }

  // Twin-bladed halberd / war hammer raised on right
  ctx.save();
  ctx.translate(74, 48);
  ctx.rotate(0.2);
  // Shaft
  ctx.strokeStyle = INK;
  ctx.lineWidth = 7.5;
  ctx.beginPath();
  ctx.moveTo(0, 26);
  ctx.lineTo(0, -34);
  ctx.stroke();
  ctx.strokeStyle = GOLD_DARK;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.moveTo(0, 26);
  ctx.lineTo(0, -34);
  ctx.stroke();

  // Twin axe blades
  ctx.beginPath();
  ctx.moveTo(-2, -26);
  ctx.quadraticCurveTo(-15, -34, -14, -16);
  ctx.quadraticCurveTo(-9, -11, -2, -16);
  ctx.lineTo(2, -16);
  ctx.quadraticCurveTo(9, -11, 14, -16);
  ctx.quadraticCurveTo(15, -34, 2, -26);
  ctx.closePath();
  ctx.fillStyle = slateGrad(ctx, -14, -34, 14, -12);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 3;
  ctx.stroke();

  // Arcane edge sheen
  ctx.strokeStyle = pal.glow;
  ctx.lineWidth = 1.6;
  ctx.beginPath();
  ctx.moveTo(-11, -27);
  ctx.quadraticCurveTo(-13, -21, -10, -15);
  ctx.moveTo(11, -27);
  ctx.quadraticCurveTo(13, -21, 10, -15);
  ctx.stroke();

  // Center gold head cap
  ctx.fillStyle = GOLD_LIGHT;
  ctx.beginPath();
  ctx.moveTo(0, -38);
  ctx.lineTo(4.5, -27);
  ctx.lineTo(0, -21);
  ctx.lineTo(-4.5, -27);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.2;
  ctx.stroke();
  ctx.restore();

  // Broad armored torso
  ctx.beginPath();
  ctx.moveTo(23, 38);
  ctx.lineTo(73, 38);
  ctx.lineTo(66, 68);
  ctx.lineTo(30, 68);
  ctx.closePath();
  ctx.fillStyle = slateGrad(ctx, 23, 38, 73, 68);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4.4;
  ctx.stroke();

  // Gold sternum armor straps & waist belt
  ctx.fillStyle = goldGrad(ctx, 28, 59, 68, 65);
  ctx.fillRect(29, 59, 38, 6);
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2;
  ctx.strokeRect(29, 59, 38, 6);

  // Glowing chest core
  drawArcaneOrb(ctx, 48, 50, 5.5, pal);

  // Heavy horned pauldrons
  for (const dir of [-1, 1] as const) {
    const px = 48 + dir * 24;
    ctx.beginPath();
    ctx.ellipse(px, 41, 12, 9.5, dir * 0.25, 0, Math.PI * 2);
    ctx.fillStyle = slateGrad(ctx, px - 12, 32, px + 12, 50);
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4;
    ctx.stroke();

    // Gold trim arc
    ctx.strokeStyle = GOLD_LIGHT;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(px, 41, 8.5, Math.PI * 1.1, Math.PI * 1.9);
    ctx.stroke();

    // Curved horn
    ctx.beginPath();
    ctx.moveTo(px + dir * 5, 34);
    ctx.quadraticCurveTo(px + dir * 13, 25, px + dir * 11, 17);
    ctx.quadraticCurveTo(px + dir * 5, 22, px + dir * 1, 32);
    ctx.closePath();
    ctx.fillStyle = CREAM;
    ctx.fill();
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2.6;
    ctx.stroke();
  }

  // Heavy juggernaut helm
  ctx.beginPath();
  ctx.moveTo(35, 38);
  ctx.lineTo(36, 22);
  ctx.quadraticCurveTo(48, 15, 60, 22);
  ctx.lineTo(61, 38);
  ctx.quadraticCurveTo(48, 43, 35, 38);
  ctx.closePath();
  ctx.fillStyle = slateGrad(ctx, 35, 16, 61, 41);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.stroke();

  // Tall gold crest
  ctx.beginPath();
  ctx.moveTo(43, 21);
  ctx.lineTo(48, 9);
  ctx.lineTo(53, 21);
  ctx.lineTo(51, 29);
  ctx.lineTo(45, 29);
  ctx.closePath();
  ctx.fillStyle = goldGrad(ctx, 43, 9, 53, 29);
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 2.4;
  ctx.stroke();

  // Visor recess + glowing eyes
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.roundRect(38, 28, 20, 8, 3);
  ctx.fill();

  for (const ex of [43.5, 52.5]) {
    ctx.fillStyle = pal.glow;
    ctx.beginPath();
    ctx.ellipse(ex, 32, 3.2, 1.9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = pal.core;
    ctx.beginPath();
    ctx.arc(ex, 31.8, 1.2, 0, Math.PI * 2);
    ctx.fill();
  }
}

export function getMinionSprite(
  kind: MinionKind,
  team: MobaTeam,
  banner = false,
): HTMLCanvasElement {
  const key = `${kind}:${team}:${banner ? 1 : 0}`;
  const cached = spriteCache.get(key);
  if (cached) return cached;

  const { canvas, ctx } = makeCanvas();
  const pal = TEAM_PALETTE[team];

  switch (kind) {
    case "melee":
      drawMeleeMinion(ctx, pal, banner);
      break;
    case "caster":
      drawCasterMinion(ctx, pal, banner);
      break;
    case "siege":
      drawSiegeMinion(ctx, pal, banner);
      break;
    case "super":
      drawSuperMinion(ctx, pal, banner);
      break;
  }

  spriteCache.set(key, canvas);
  return canvas;
}
