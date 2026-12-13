// Champions Spotlight tab: filterable 30-champion roster, live L1-L7 stats,
// structured P/Q/W/R breakdown, and interactive 2.5D arena ability preview canvas.
import { CHAMPS, CHAMP_IDS, ROLES } from '../data.js';
import { tierList } from '../meta.js';
import { champRows, compKeys } from '../stats.js';
import { state, go } from './state.js';
import { esc, $, $$, on, num, card } from './dom.js';
import { CHAMPIONS, CLASS_GROWTH } from '../../../../data/champions/defs.ts';
import { KITS } from '../../../../data/champions/kits.ts';
import {
  drawHdUltsGround,
  drawHdUltsAir,
  drawHdUnitAttackVfx,
  vfxProfile,
} from '../../../watch/src/lib/vfx-hd.ts';
import { MINI_25D_POSE_SLUGS } from '../../../watch/src/lib/assets.ts';

// Persistent UI state across re-renders
const ui = {
  role: '',
  q: '',
  champ: 'maelis',
  level: 5,
  slot: 'R', // 'P' | 'Q' | 'W' | 'R' | 'AA'
};

// Track active animation loop so navigating away cleanly cancels RAF
let activeRaf = 0;
function stopPreview() {
  if (activeRaf) {
    cancelAnimationFrame(activeRaf);
    activeRaf = 0;
  }
}

// Skill scale matching sim formula: 1 + 0.12 * (L - 1)
function skillScale(L) {
  return 1 + 0.12 * (L - 1);
}

function statsAt(slug, L) {
  const def = CHAMPIONS[slug];
  if (!def) return null;
  const g = CLASS_GROWTH[def.class];
  const dl = Math.max(0, L - 1);
  return {
    hp: Math.round(def.l1.hp + g.hp * dl),
    regen: +(def.l1.regen + g.regen * dl).toFixed(1),
    atk: Math.round(def.l1.atk + g.atk * dl),
    pow: Math.round(def.l1.pow + g.pow * dl),
    pres: Math.round(def.l1.pres + g.pres * dl),
    mres: Math.round(def.l1.mres + g.mres * dl),
    as: +(def.l1.as + g.as * dl).toFixed(2),
    crit: Math.round((def.l1.crit + g.crit * dl) * 100),
    range: def.l1.range,
    ms: def.l1.ms,
  };
}

function shapeLabel(ab) {
  if (!ab) return '';
  if (ab.chain) return `Chain Bounce (${ab.chain.bounces + 1} targets)`;
  if (ab.wall_segment) return `Terrain Wall (${ab.wall_segment.length}t)`;
  if (ab.dash_to_point) return 'Dash + Impact AoE';
  if (ab.pair_chain) return 'Tether Pair Chain';
  if (ab.cage_leash) return 'Anchor Cage Zone';
  if (ab.harvest_moon) return 'Hyper-Carry Buff';
  if (ab.swap) return 'Position Swap';
  if (ab.decoy) return 'Taunting Decoy';
  if (ab.channel_s) return `Channelled Cone (${ab.angle_deg ?? 60}°)`;
  switch (ab.shape) {
    case 'line': return ab.pierce === 'all' ? 'Piercing Line' : 'Linear Skillshot';
    case 'cone':
    case 'cone_target': return `${ab.angle_deg ?? 60}° Cone`;
    case 'streak': return 'Dash Strike';
    case 'self_dash': return 'Mobility Dash';
    case 'circle_point': return 'Ground AoE';
    case 'circle_self': return 'Self-Centred AoE';
    case 'circle_target': return 'Target AoE';
    case 'circle_ally': return 'Ally AoE';
    case 'target': return 'Point-and-Click';
    case 'ally_target': return 'Ally Target';
    case 'self': return 'Self Buff';
    default: return ab.shape;
  }
}

function passiveDesc(p) {
  if (!p || p.name === 'none') return 'This champion relies on pure kit execution with no separate passive.';
  const parts = [];
  if (p.far_tiles && p.far_bonus) parts.push(`+${Math.round(p.far_bonus * 100)}% damage vs targets ≥ ${p.far_tiles} tiles away.`);
  if (p.wellfed_base) parts.push(`Restores ${p.wellfed_base} + ${Math.round((p.wellfed_pct ?? 0) * 100)}% max HP out of combat.`);
  if (p.bedrock_hp && p.bedrock_res) parts.push(`Below ${Math.round(p.bedrock_hp * 100)}% HP, gains +${p.bedrock_res} PRes & MRes.`);
  if (p.kiln_amp) parts.push(`Enemies Hexed by Mirren take +${Math.round(p.kiln_amp * 100)}% damage from all sources.`);
  if (p.rewind_hp && p.rewind_shield) parts.push(`Dropping below ${Math.round(p.rewind_hp * 100)}% HP grants a ${Math.round(p.rewind_shield * 100)}% max-HP shield for ${p.rewind_dur_s}s.`);
  if (p.undertow) parts.push(`Heals for ${Math.round(p.undertow * 100)}% of post-mitigation skill damage dealt.`);
  if (p.isolation_amp) parts.push(`+${Math.round(p.isolation_amp * 100)}% damage against isolated targets (no allies within ${p.isolation_r} tiles).`);
  if (p.rhythm_as) parts.push(`Consecutive attacks stack +${Math.round(p.rhythm_as * 100)}% Attack Speed (up to ${p.rhythm_max} stacks).`);
  if (p.straw_dr) parts.push(`Takes ${Math.round(p.straw_dr * 100)}% reduced damage from enemy basic attacks.`);
  if (p.twofaces_dr) parts.push(`Gains ${Math.round(p.twofaces_dr * 100)}% damage reduction for ${p.twofaces_dur_s}s after casting.`);
  if (p.hedge_res) parts.push(`Healed or shielded allies gain +${p.hedge_res} resists for ${p.hedge_dur_s}s.`);
  if (p.breakwater_dr) parts.push(`Reduces incoming damage from sources ≥ ${p.breakwater_far} tiles away by ${Math.round(p.breakwater_dr * 100)}%.`);
  if (p.ballast) parts.push('Unstoppable — immune to knockbacks and pulls while charging with Breach.');
  if (p.grapple_count) parts.push(`Empowers next ${p.grapple_count} basic attacks after W/R for bonus damage.`);
  if (p.links_amp) parts.push(`Chained enemies take +${Math.round(p.links_amp * 100)}% bonus skill damage for ${p.links_dur_s}s.`);
  if (p.fold_count) parts.push(`Empowers next ${p.fold_count} basic attack(s) after casting any ability.`);
  if (p.gleaning_amp) parts.push(`Deals +${Math.round(p.gleaning_amp * 100)}% bonus damage against taunted or bound targets.`);
  if (p.rust_as) parts.push(`Basic attacks shred enemy attack speed by ${Math.round(p.rust_as * 100)}% per stack (max ${p.rust_max}).`);
  if (p.salt_circle_dr) parts.push(`Gains ${Math.round(p.salt_circle_dr * 100)}% damage reduction while standing near her salt field.`);
  if (p.updraft_ms) parts.push(`Nearby allies within ${p.updraft_r} tiles gain +${Math.round(p.updraft_ms * 100)}% move speed.`);
  if (p.lantern_lit_amp) parts.push(`Illuminated enemies take +${Math.round(p.lantern_lit_amp * 100)}% bonus damage for ${p.lantern_lit_dur_s}s.`);
  if (p.notes) parts.push(p.notes);
  return parts.join(' ') || 'Passive innate trait active from Level 1.';
}

function fmtFormula(obj, st, L, label) {
  if (!obj || obj === 'none') return '';
  const sc = skillScale(L);
  const raw = Math.round(((obj.base ?? 0) + (obj.atk ?? 0) * st.atk + (obj.pow ?? 0) * st.pow) * sc);
  const terms = [];
  if (obj.base) terms.push(`${obj.base}`);
  if (obj.atk) terms.push(`${Math.round(obj.atk * 100)}% ATK`);
  if (obj.pow) terms.push(`${Math.round(obj.pow * 100)}% POW`);
  if (obj.max_hp) terms.push(`${Math.round(obj.max_hp * 100)}% Max HP`);
  return `<div class="cs-formula"><span class="dim">${label}</span><b>${raw}</b><span class="dim small">(${terms.join(' + ')}) × ${sc.toFixed(2)}</span></div>`;
}

function modBadge(mod) {
  if (!mod) return '<span class="pill cs-bal">Balanced</span>';
  const entries = Object.entries(mod).filter(([, v]) => Math.abs(v) >= 0.005);
  if (!entries.length) return '<span class="pill cs-bal">Balanced</span>';
  const avg = entries.reduce((s, [, v]) => s + v, 0) / entries.length;
  const txt = entries.map(([k, v]) => `${k.toUpperCase()} ${v > 0 ? '+' : ''}${Math.round(v * 100)}%`).join(' · ');
  return `<span class="pill ${avg >= 0 ? 'cs-buff' : 'cs-nerf'}">${avg >= 0 ? '▲' : '▼'} ${esc(txt)}</span>`;
}

// ============================================================================
// Live 2.5D Ability Spotlight Preview Canvas
// ============================================================================

const spriteCache = new Map();
function loadImg(src) {
  if (spriteCache.has(src)) return spriteCache.get(src);
  const rec = { img: new Image(), ready: false, failed: false };
  rec.img.onload = () => { rec.ready = true; };
  rec.img.onerror = () => { rec.failed = true; };
  rec.img.src = src;
  spriteCache.set(src, rec);
  return rec;
}

function mountSpotlightCanvas(canvas, slug, slotKey) {
  stopPreview();
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const kit = KITS[slug];
  const def = CHAMPIONS[slug];
  const prof = vfxProfile(slug);
  const ab = slotKey === 'Q' || slotKey === 'W' || slotKey === 'R' ? kit?.[slotKey] : null;
  const hasPoses = MINI_25D_POSE_SLUGS.has(slug);
  const poseRec = hasPoses ? loadImg(`./champions/${slug}/mini-25d-poses.png`) : null;
  const miniRec = loadImg(`./champions/${slug}/mini-25d.png`);

  // Exact Watch world(x, y) mapping: px = x * 44, py = y * 32 so drawHdUltsGround/Air align 1:1!
  const W = canvas.width;
  const H = canvas.height;
  const TILE_W = 44;
  const TILE_H = 32;
  const world = (wx, wy) => ({
    px: wx * TILE_W,
    py: wy * TILE_H,
  });

  const isMelee = (def?.l1.range ?? 1.5) <= 2.4;
  const casterHomeX = isMelee && slotKey === 'AA' ? 6.6 : 4.2;
  const casterY = 5.4;
  // Target dummies arranged so line/cone/chain/AoE previews look dramatic and accurate!
  const dummies = [
    { id: 'red:mid', x: 9.4, y: 5.4, hp: 1000, maxHp: 1000 },
    { id: 'red:adc', x: 11.2, y: 4.3, hp: 900, maxHp: 900 },
    { id: 'red:support', x: 11.0, y: 6.5, hp: 950, maxHp: 950 },
  ];
  const primary = dummies[0];
  const allyDummy = { id: 'blue:adc', x: 7.2, y: 5.6, hp: 820, maxHp: 1000 };

  const castS = slotKey === 'AA' ? 0.25 : slotKey === 'P' ? 0.3 : (ab?.cast_s ?? 0.45);
  const loopDur = slotKey === 'R' ? 2.6 : 2.1;
  const t0 = performance.now();

  function drawArenaFloor() {
    // Rich dark stone Lanebound arena tile floor
    const bg = ctx.createRadialGradient(W * 0.5, H * 0.48, 30, W * 0.5, H * 0.5, W * 0.62);
    bg.addColorStop(0, '#1e2636');
    bg.addColorStop(0.65, '#131924');
    bg.addColorStop(1, '#0b0f17');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle stone grid tiles
    ctx.strokeStyle = 'rgba(130, 155, 195, 0.09)';
    ctx.lineWidth = 1;
    for (let x = 0; x <= 14; x++) {
      const p0 = world(x, 0);
      ctx.beginPath(); ctx.moveTo(p0.px, 0); ctx.lineTo(p0.px, H); ctx.stroke();
    }
    for (let y = 0; y <= 10; y++) {
      const p0 = world(0, y);
      ctx.beginPath(); ctx.moveTo(0, p0.py); ctx.lineTo(W, p0.py); ctx.stroke();
    }

    // Center golden objective ring hint
    const mid = world(7.0, 5.0);
    ctx.strokeStyle = 'rgba(232, 192, 104, 0.16)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.ellipse(mid.px, mid.py, 76, 48, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawDummy(d, team, hitFlash) {
    const { px, py } = world(d.x, d.y);
    const col = team === 'red' ? '#f5477a' : '#4da3ff';
    // Ground shadow + team ring
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.beginPath(); ctx.ellipse(px, py + 4, 18, 10, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(px, py + 2, 17, 10, 0, 0, Math.PI * 2); ctx.stroke();

    // Stylized training dummy post + shield torso
    ctx.fillStyle = hitFlash > 0 ? '#ffffff' : team === 'red' ? '#3a2330' : '#1d2d44';
    ctx.strokeStyle = hitFlash > 0 ? '#ffe082' : col;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.roundRect(px - 10, py - 34, 20, 28, 6);
    ctx.fill(); ctx.stroke();
    // Head
    ctx.beginPath();
    ctx.arc(px, py - 40, 8, 0, Math.PI * 2);
    ctx.fill(); ctx.stroke();

    // Mini HP bar
    const bw = 34, bx = px - bw / 2, by = py - 56;
    ctx.fillStyle = 'rgba(8,10,16,0.85)';
    ctx.fillRect(bx - 1, by - 1, bw + 2, 6);
    ctx.fillStyle = team === 'red' ? '#ef4444' : '#38bdf8';
    const frac = Math.max(0.2, 1 - hitFlash * 0.35);
    ctx.fillRect(bx, by, bw * frac, 4);
    ctx.restore();
  }

  function drawChampSprite(cx, cy, poseIdx, bobY) {
    const { px, py } = world(cx, cy);
    // Ground shadow + blue ally ring
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.beginPath(); ctx.ellipse(px, py + 5, 24, 13, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#4da3ff';
    ctx.lineWidth = 2.4;
    ctx.beginPath(); ctx.ellipse(px, py + 3, 22, 12, 0, 0, Math.PI * 2); ctx.stroke();

    const drawH = 82;
    const drawW = 82;
    if (poseRec?.ready) {
      const fw = poseRec.img.naturalWidth / 4;
      const fh = poseRec.img.naturalHeight;
      ctx.drawImage(poseRec.img, poseIdx * fw, 0, fw, fh, px - drawW / 2, py - drawH + 14 + bobY, drawW, drawH);
    } else if (miniRec?.ready) {
      ctx.drawImage(miniRec.img, px - drawW / 2, py - drawH + 14 + bobY, drawW, drawH);
    }
    ctx.restore();
  }

  function drawTelegraphAndSkillFx(t, cx, cy) {
    if (!ab) return;
    const ox = world(cx, cy).px;
    const oy = world(cx, cy).py;
    const tx = world(primary.x, primary.y).px;
    const ty = world(primary.y ? primary.x : 8.6, primary.y).py;
    const ang = Math.atan2(ty - oy, tx - ox);
    const inCast = t < castS;
    const hitT = t - castS;
    const hitU = Math.max(0, Math.min(1, hitT / 0.7));
    const fade = t < loopDur - 0.35 ? 1 : Math.max(0, (loopDur - t) / 0.35);

    ctx.save();
    ctx.globalAlpha = fade;

    // Shape telegraph during windup (or subtle lingering guide)
    const teleAlpha = inCast ? 0.55 + 0.35 * (t / castS) : Math.max(0, 0.32 * (1 - hitU));
    if (teleAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = teleAlpha;
      const col = slotKey === 'R' ? '#f5c451' : prof.primary;
      ctx.strokeStyle = col;
      ctx.fillStyle = slotKey === 'R' ? 'rgba(245, 196, 81, 0.14)' : `rgba(${prof.rgb}, 0.14)`;
      ctx.lineWidth = 2;

      if (ab.shape === 'line') {
        const len = Math.min(8.2, ab.length ?? ab.range) * TILE_W * 0.85;
        const hw = Math.max(14, (ab.width ?? 0.7) * TILE_H * 0.55);
        ctx.translate(ox, oy);
        ctx.rotate(ang);
        ctx.fillRect(0, -hw, len, hw * 2);
        ctx.strokeRect(0, -hw, len, hw * 2);
      } else if (ab.shape === 'cone' || ab.shape === 'cone_target') {
        const len = Math.min(7.5, ab.range) * TILE_W * 0.82;
        const halfA = ((ab.angle_deg ?? 60) * 0.5 * Math.PI) / 180;
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.arc(ox, oy, len, ang - halfA, ang + halfA);
        ctx.closePath();
        ctx.fill(); ctx.stroke();
      } else if (ab.shape === 'circle_point' || ab.shape === 'circle_target' || ab.shape === 'circle_ally') {
        const center = ab.shape === 'circle_ally' ? world(allyDummy.x, allyDummy.y) : { px: tx, py: ty };
        const r = Math.max(1.2, ab.radius ?? 2.2);
        ctx.beginPath();
        ctx.ellipse(center.px, center.py, r * TILE_W * 0.72, r * TILE_H * 0.72, 0, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      } else if (ab.shape === 'circle_self' || ab.shape === 'self') {
        const r = Math.max(1.6, ab.radius ?? 2.4);
        ctx.beginPath();
        ctx.ellipse(ox, oy, r * TILE_W * 0.7, r * TILE_H * 0.7, 0, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      } else if (ab.shape === 'streak' || ab.shape === 'self_dash') {
        const len = Math.min(5.2, ab.dash_tiles ?? ab.range ?? 3) * TILE_W * 0.85;
        ctx.setLineDash([7, 5]);
        ctx.beginPath();
        ctx.moveTo(ox, oy);
        ctx.lineTo(ox + Math.cos(ang) * len, oy + Math.sin(ang) * len);
        ctx.stroke();
      } else if (ab.shape === 'target' || ab.shape === 'ally_target') {
        const center = ab.shape === 'ally_target' ? world(allyDummy.x, allyDummy.y) : { px: tx, py: ty };
        ctx.beginPath();
        ctx.ellipse(center.px, center.py, 26, 16, 0, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      }
      ctx.restore();
    }

    // Active Q/W impact/projectile VFX after windup
    if (slotKey !== 'R' && hitT > 0) {
      ctx.globalCompositeOperation = 'lighter';
      if (ab.shape === 'line' || ab.shape === 'target') {
        const travel = Math.min(1, hitT / 0.36);
        const px = ox + (tx - ox) * travel;
        const py = oy - 20 + (ty - oy) * travel;
        const tailX = ox + (tx - ox) * Math.max(0, travel - 0.35);
        const tailY = oy - 20 + (ty - oy) * Math.max(0, travel - 0.35);
        const g = ctx.createLinearGradient(tailX, tailY, px, py);
        g.addColorStop(0, `rgba(${prof.rgb}, 0)`);
        g.addColorStop(0.7, prof.primary);
        g.addColorStop(1, '#ffffff');
        ctx.strokeStyle = g;
        ctx.lineWidth = 6;
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(tailX, tailY); ctx.lineTo(px, py); ctx.stroke();
        if (travel >= 0.92) {
          const burstR = 14 + (hitT - 0.32) * 70;
          ctx.strokeStyle = prof.primary;
          ctx.lineWidth = 3 * (1 - hitU);
          ctx.beginPath(); ctx.arc(tx, ty - 18, Math.min(44, burstR), 0, Math.PI * 2); ctx.stroke();
        }
      } else if (ab.shape === 'cone' || ab.shape === 'cone_target') {
        const len = Math.min(7.0, ab.range) * TILE_W * 0.8 * Math.min(1, hitT / 0.25);
        const halfA = ((ab.angle_deg ?? 60) * 0.5 * Math.PI) / 180;
        const g = ctx.createRadialGradient(ox, oy - 16, 8, ox, oy - 16, Math.max(12, len));
        g.addColorStop(0, '#ffffff');
        g.addColorStop(0.5, prof.primary);
        g.addColorStop(1, `rgba(${prof.rgb}, 0)`);
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.moveTo(ox, oy - 16);
        ctx.arc(ox, oy - 16, len, ang - halfA, ang + halfA);
        ctx.closePath();
        ctx.fill();
      } else {
        const center = (ab.shape === 'circle_self' || ab.shape === 'self' || ab.shape === 'self_dash')
          ? { px: ox, py: oy }
          : (ab.shape === 'circle_ally' || ab.shape === 'ally_target')
            ? world(allyDummy.x, allyDummy.y)
            : { px: tx, py: ty };
        const r = 18 + hitU * 62;
        ctx.strokeStyle = prof.primary;
        ctx.lineWidth = 4 * (1 - hitU * 0.7);
        ctx.beginPath();
        ctx.ellipse(center.px, center.py, r, r * 0.62, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    ctx.restore();
  }

  function frame(now) {
    const elapsed = ((now - t0) / 1000) % loopDur;
    const inCast = elapsed < castS;
    const hitT = elapsed - castS;

    // Caster movement for dash/streak skills
    let cx = casterHomeX;
    let cy = casterY;
    if ((ab?.shape === 'streak' || ab?.dash_to_point) && hitT > 0) {
      const dp = Math.min(1, hitT / 0.22);
      cx = casterHomeX + (primary.x - 1.1 - casterHomeX) * dp;
    } else if (ab?.shape === 'self_dash' && hitT > 0) {
      const dp = Math.min(1, hitT / 0.22);
      cx = casterHomeX + 2.2 * dp;
    }

    // Determine pose index: 0=idle, 1=windup, 2=strike, 3=cast
    let poseIdx = 0;
    if (slotKey === 'AA') {
      poseIdx = inCast ? 1 : hitT < 0.35 ? 2 : 0;
    } else if (slotKey === 'P') {
      poseIdx = 0;
    } else if (ab) {
      poseIdx = inCast ? 1 : hitT < 0.55 ? (slotKey === 'R' ? 3 : 2) : 0;
    }
    const bobY = Math.sin(elapsed * 5.2) * 1.8;

    drawArenaFloor();

    // Build minimal MatchViewState for authentic Watch HD Ult rendering when previewing R!
    const anchorSelf = ab && (ab.shape === 'circle_self' || ab.shape === 'self');
    const anchorX = anchorSelf ? cx : primary.x;
    const anchorY = anchorSelf ? cy : primary.y;
    const fakeUnits = {
      'blue:mid': { id: 'blue:mid', champ: slug, team: 'blue', x: cx, y: cy, alive: true, facing: 'right', hp: 1000, maxHp: 1000 },
      ...Object.fromEntries(dummies.map(d => [d.id, { id: d.id, champ: 'brannoch', team: 'red', x: d.x, y: d.y, alive: true, facing: 'left', hp: d.hp, maxHp: d.maxHp }])),
    };
    const fakeState = { t: elapsed, units: fakeUnits };
    const fakeUlts = slotKey === 'R' ? [{
      id: 'preview-ult',
      unitId: 'blue:mid',
      champ: slug,
      team: 'blue',
      startedAt: 0,
      endsAt: loopDur - 0.15,
      hitT: castS,
      anchorX,
      anchorY,
      dirX: primary.x - casterHomeX,
      dirY: primary.y - casterY,
      facingLeft: false,
    }] : [];

    // Ground pass
    if (slotKey === 'R') {
      drawHdUltsGround(ctx, fakeState, fakeUlts);
    }
    drawTelegraphAndSkillFx(elapsed, cx, cy);

    // Passive aura shimmer when viewing Passive
    if (slotKey === 'P') {
      const cpos = world(cx, cy);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = prof.primary;
      ctx.lineWidth = 2.2;
      ctx.globalAlpha = 0.55 + 0.3 * Math.sin(elapsed * 5);
      ctx.beginPath();
      ctx.ellipse(cpos.px, cpos.py + 2, 34 + Math.sin(elapsed * 4) * 4, 20 + Math.sin(elapsed * 4) * 2.5, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Draw Ally dummy if ally-targeted ability
    if (ab && (ab.shape === 'ally_target' || ab.shape === 'circle_ally')) {
      drawDummy(allyDummy, 'blue', 0);
    }

    // Draw Target Dummies
    const hitFlash = hitT > 0.05 && hitT < 0.45 ? 1 - (hitT - 0.05) / 0.4 : 0;
    for (let i = 0; i < dummies.length; i++) {
      const f = i === 0 ? hitFlash : (ab?.chain || ab?.shape === 'line' || ab?.shape === 'cone' || ab?.shape === 'circle_point' ? hitFlash * 0.85 : 0);
      drawDummy(dummies[i], 'red', f);
    }

    // Draw Champion 2.5D Sprite
    drawChampSprite(cx, cy, poseIdx, bobY);

    // Air pass: AA slash/projectile OR real Watch HD Ultimate Air centerpiece!
    if (slotKey === 'AA' && hitT > 0 && hitT < 0.48) {
      const cpos = world(cx, cy);
      const tpos = world(primary.x, primary.y);
      const slash = Math.max(0, 1 - hitT / 0.32);
      drawHdUnitAttackVfx(ctx, fakeUnits['blue:mid'], cpos.px, cpos.py, 1, slash, 0);
      if (!isMelee) {
        const p = Math.min(1, hitT / 0.28);
        const bx = cpos.px + 24 + (tpos.px - cpos.px - 24) * p;
        const by = cpos.py - 26 + (tpos.py - cpos.py) * p;
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.strokeStyle = prof.primary;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(bx - 18, by);
        ctx.lineTo(bx, by);
        ctx.stroke();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(bx, by, 3.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    } else if (slotKey === 'R') {
      drawHdUltsAir(ctx, fakeState, fakeUlts, W, H);
    }

    // Subtle HUD badge inside preview canvas
    ctx.save();
    ctx.fillStyle = 'rgba(10, 14, 22, 0.78)';
    ctx.strokeStyle = slotKey === 'R' ? 'rgba(245, 196, 81, 0.7)' : 'rgba(148, 163, 184, 0.28)';
    ctx.lineWidth = 1;
    const badgeTxt = slotKey === 'AA'
      ? `BASIC ATTACK · ${isMelee ? 'MELEE' : 'RANGED'} (${def?.l1.range}t)`
      : slotKey === 'P'
        ? `PASSIVE · ${kit?.passive?.name ?? 'Innate'}`
        : `${slotKey} · ${ab?.name ?? ''} · ${shapeLabel(ab)}`;
    ctx.font = '700 11px "Segoe UI", system-ui, sans-serif';
    const tw = ctx.measureText(badgeTxt).width;
    ctx.beginPath();
    ctx.roundRect(12, 12, tw + 20, 24, 5);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = slotKey === 'R' ? '#f5c451' : '#e2e8f0';
    ctx.fillText(badgeTxt, 22, 28);

    // Pose indicator pill (bottom-left)
    const poseNames = ['IDLE', 'WINDUP', 'STRIKE', 'CAST'];
    const pTxt = hasPoses ? `4-POSE 2.5D · ${poseNames[poseIdx]}` : `2.5D MINIATURE · ${poseNames[poseIdx]}`;
    ctx.font = '600 10px "Segoe UI", system-ui, sans-serif';
    ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
    ctx.fillText(pTxt, 14, H - 12);
    ctx.restore();

    activeRaf = requestAnimationFrame(frame);
  }

  activeRaf = requestAnimationFrame(frame);
}

// ============================================================================
// Main Screen Renderer
// ============================================================================

export function championsView(el, args) {
  stopPreview();
  const W = state.W;
  if (args?.[0] && CHAMPS[args[0]]) ui.champ = args[0];
  if (!CHAMPS[ui.champ]) ui.champ = CHAMP_IDS[0];

  const tl = W ? tierList(W) : [];
  const tierById = Object.fromEntries(tl.map(r => [r.id, r]));
  const patch = W?.patches?.at(-1) ?? null;
  const seasonStats = W ? champRows(W, compKeys(W, { scope: 'season' })) : [];
  const statById = Object.fromEntries(seasonStats.map(r => [r.id, r]));

  const filtered = CHAMP_IDS.filter(id => {
    const c = CHAMPS[id];
    if (ui.role && !c.roles.includes(ui.role)) return false;
    if (ui.q) {
      const q = ui.q.toLowerCase();
      if (!c.name.toLowerCase().includes(q) && !c.cls.toLowerCase().includes(q) && !c.roles.join(' ').toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const slug = ui.champ;
  const c = CHAMPS[slug];
  const def = CHAMPIONS[slug];
  const kit = KITS[slug];
  const st = statsAt(slug, ui.level);
  const tr = tierById[slug];
  const sr = statById[slug];
  const isMelee = (def?.l1.range ?? 1.5) <= 2.4;

  // Stat bars (max benchmarks across the 30-champion roster at L7)
  const statRows = st ? [
    ['Health', st.hp, 1850, '#3fb950', `${st.hp} HP`],
    ['HP Regen', st.regen, 12, '#56d4dd', `${st.regen} /s`],
    ['Attack (ATK)', st.atk, 125, '#f08c4a', `${st.atk}`],
    ['Power (POW)', st.pow, 125, '#c084fc', `${st.pow}`],
    ['Phys Resist', st.pres, 75, '#e3b341', `${st.pres}`],
    ['Magic Resist', st.mres, 70, '#60a5fa', `${st.mres}`],
    ['Attack Speed', st.as, 1.15, '#fbbf24', `${st.as} /s`],
    ['Crit Chance', st.crit, 25, '#f87171', `${st.crit}%`],
    ['Attack Range', st.range, 7.5, '#94a3b8', `${st.range} tiles`],
    ['Move Speed', st.ms, 3.8, '#38bdf8', `${st.ms} t/s`],
  ] : [];

  // Active ability breakdown
  const renderAbilityDetails = () => {
    if (ui.slot === 'P') {
      const p = kit?.passive;
      return `<div class="cs-ab-body">
        <div class="cs-ab-head">
          <span class="cs-key">P</span>
          <div>
            <div class="cs-ab-name">${esc(p?.name === 'none' ? 'No Separate Passive' : (p?.name ?? 'Passive'))}</div>
            <div class="dim small">Innate Passive · Active from Level 1</div>
          </div>
        </div>
        <p class="cs-ab-desc">${esc(passiveDesc(p))}</p>
      </div>`;
    }
    if (ui.slot === 'AA') {
      return `<div class="cs-ab-body">
        <div class="cs-ab-head">
          <span class="cs-key">AA</span>
          <div>
            <div class="cs-ab-name">Basic Attack</div>
            <div class="dim small">${isMelee ? 'Melee' : 'Ranged'} · Physical · ${st.range} tiles range</div>
          </div>
        </div>
        <div class="cs-formulas">
          <div class="cs-formula"><span class="dim">Hit Damage (L${ui.level})</span><b>${st.atk}</b><span class="dim small">(100% ATK · ${st.crit}% crit chance)</span></div>
          <div class="cs-formula"><span class="dim">Attack Speed</span><b>${st.as}/s</b><span class="dim small">(${(1 / st.as).toFixed(2)}s interval)</span></div>
        </div>
      </div>`;
    }
    const ab = kit?.[ui.slot];
    if (!ab) return '';
    const pills = [
      `<span class="pill">${esc(shapeLabel(ab))}</span>`,
      ab.school ? `<span class="pill cs-sch-${ab.school}">${ab.school === 'magic' ? 'Magic' : 'Physical'}</span>` : '',
      `<span class="pill">CD ${ab.CD_s}s</span>`,
      `<span class="pill">Cast ${ab.cast_s}s</span>`,
      ab.range ? `<span class="pill">Range ${ab.range}t</span>` : '',
      ab.radius ? `<span class="pill">Radius ${ab.radius}t</span>` : '',
      ab.width ? `<span class="pill">Width ${ab.width}t</span>` : '',
      ab.angle_deg ? `<span class="pill">Arc ${ab.angle_deg}°</span>` : '',
      ab.knockback ? `<span class="pill cs-cc">Knockback ${ab.knockback}t</span>` : '',
      ab.pull ? `<span class="pill cs-cc">Pull ${ab.pull}t</span>` : '',
      ...(ab.cc ?? []).map(x => `<span class="pill cs-cc">${esc(x.kind.toUpperCase())} ${x.duration_s}s</span>`),
      ab.slow ? `<span class="pill cs-cc">Slow ${Math.round(ab.slow.pct * 100)}% (${ab.slow.duration_s}s)</span>` : '',
      ab.chain ? `<span class="pill cs-ult-pill">Chains ×${ab.chain.bounces + 1} (${ab.chain.range}t)</span>` : '',
    ].filter(Boolean).join('');

    const formulas = [
      ab.damage && ab.damage !== 'none' ? fmtFormula(ab.damage, st, ui.level, `Damage (L${ui.level})`) : '',
      ab.heal ? fmtFormula(ab.heal, st, ui.level, `Heal (L${ui.level})`) : '',
      ab.shield ? fmtFormula(ab.shield, st, ui.level, `Shield (${ab.shield.duration_s}s)`) : '',
    ].filter(Boolean).join('');

    const notes = [
      ...(ab.special ?? []),
      ab.notes ?? '',
    ].filter(Boolean);

    return `<div class="cs-ab-body">
      <div class="cs-ab-head">
        <span class="cs-key ${ui.slot === 'R' ? 'ult' : ''}">${ui.slot}</span>
        <div>
          <div class="cs-ab-name">${esc(ab.name)}</div>
          <div class="dim small">Unlocks at ${ab.unlock} · ${ui.slot === 'R' ? 'Ultimate Ability' : 'Basic Ability'}</div>
        </div>
      </div>
      <div class="cs-pills">${pills}</div>
      ${formulas ? `<div class="cs-formulas">${formulas}</div>` : ''}
      ${notes.length ? `<ul class="cs-notes">${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    </div>`;
  };

  el.innerHTML = `<div class="pad cs-wrap">
    <aside class="card cs-roster">
      <div class="ch">
        <h3>Champions</h3>
        <span class="meta">${filtered.length} / ${CHAMP_IDS.length}</span>
      </div>
      <div class="cs-filters">
        <input type="search" id="cs-search" class="cs-search" placeholder="Search champion or class..." value="${esc(ui.q)}" />
        <div class="cs-role-bar">
          ${[['', 'All'], ...ROLES.map(r => [r, r.slice(0, 3)])].map(([v, l]) =>
            `<button type="button" class="cs-rbtn ${ui.role === v ? 'on' : ''}" data-role="${esc(v)}">${esc(l)}</button>`
          ).join('')}
        </div>
      </div>
      <div class="cs-list">
        ${filtered.map(id => {
          const x = CHAMPS[id];
          const t = tierById[id];
          const onCls = id === slug ? 'on' : '';
          return `<button type="button" class="cs-item ${onCls}" data-champ="${esc(id)}">
            <img class="cs-thumb" src="./champions/${esc(id)}/portrait.png" alt="${esc(x.name)}" loading="lazy" />
            <div class="cs-imeta">
              <div class="cs-iname">${esc(x.name)}</div>
              <div class="dim small">${esc(x.roles[0])} · ${esc(x.cls)}</div>
            </div>
            ${t ? `<span class="cs-tier t-${esc(t.tier)}">${esc(t.tier)}</span>` : ''}
          </button>`;
        }).join('')}
      </div>
    </aside>

    <section class="cs-main">
      <div class="card cs-hero">
        <div class="cs-hero-left">
          <img class="cs-portrait" src="./champions/${esc(slug)}/portrait.png" alt="${esc(c.name)}" />
          <div class="cs-hero-info">
            <div class="cs-title-row">
              <h2>${esc(c.name)}</h2>
              ${tr ? `<span class="cs-tier-lg t-${esc(tr.tier)}">Tier ${esc(tr.tier)}</span>` : ''}
            </div>
            <div class="cs-sub-pills">
              <span class="pill">${esc(c.roles.join(' / '))}</span>
              <span class="pill">${esc(c.cls)}</span>
              <span class="pill">${isMelee ? 'Melee' : 'Ranged'} (${def?.l1.range}t)</span>
              ${modBadge(tr?.mod)}
            </div>
            <div class="dim small mt-s">
              ${patch ? `Patch ${esc(patch.id)}` : 'Live Roster'}
              ${sr?.games ? ` · Season: <b>${num(sr.presence, 0)}%</b> presence (${sr.picks}P ${sr.bans}B) · <b>${sr.picks ? num(sr.winPct, 0) + '%' : '–'}</b> WR` : ' · No season matches recorded yet'}
            </div>
          </div>
        </div>
      </div>

      <div class="cs-grid">
        <div class="card cs-spotlight">
          <div class="ch">
            <h3>Ability Spotlight</h3>
            <span class="meta">Interactive 2.5D Preview</span>
          </div>
          <div class="cs-ab-tabs">
            ${[
              ['P', kit?.passive?.name === 'none' ? 'Passive' : (kit?.passive?.name ?? 'Passive')],
              ['Q', kit?.Q?.name ?? 'Q'],
              ['W', kit?.W?.name ?? 'W'],
              ['R', kit?.R?.name ?? 'R'],
              ['AA', 'Auto'],
            ].map(([k, lbl]) => `
              <button type="button" class="cs-ab-tab ${ui.slot === k ? 'on' : ''} ${k === 'R' ? 'ult' : ''}" data-slot="${k}">
                <span class="cs-tkey">${k}</span>
                <span class="cs-tlbl">${esc(lbl)}</span>
              </button>`).join('')}
          </div>
          <div class="cs-stage-wrap">
            <canvas id="cs-preview" width="640" height="290"></canvas>
            <button type="button" class="btn btn-ghost btn-xs cs-replay" id="cs-replay" title="Replay ability animation">↻ Replay</button>
          </div>
          ${renderAbilityDetails()}
        </div>

        <div class="card cs-stats">
          <div class="ch">
            <h3>Base Stats &amp; Scaling</h3>
            <label class="cs-lvl-ctrl">
              <span>Level <b>${ui.level}</b></span>
              <input type="range" id="cs-lvl" min="1" max="7" step="1" value="${ui.level}" />
            </label>
          </div>
          <div class="cs-stat-list">
            ${statRows.map(([label, val, max, col, txt]) => `
              <div class="cs-stat-row">
                <span class="cs-stat-lbl">${label}</span>
                <span class="cs-stat-bar"><i style="width:${Math.min(100, (val / max) * 100)}%;background:${col}"></i></span>
                <span class="cs-stat-val">${txt}</span>
              </div>
            `).join('')}
          </div>
          <div class="pad-s dim small" style="border-top:1px solid var(--c-border)">
            Skill scaling at L${ui.level}: <b>×${skillScale(ui.level).toFixed(2)}</b> · Class growth: <b>${esc(c.cls)}</b>
          </div>
        </div>
      </div>
    </section>
  </div>`;

  // Wire interactions
  const search = $('#cs-search', el);
  search?.addEventListener('input', e => {
    ui.q = e.target.value;
    const pos = e.target.selectionStart;
    championsView(el, [ui.champ]);
    const nextSearch = $('#cs-search', el);
    if (nextSearch) { nextSearch.focus(); nextSearch.setSelectionRange(pos, pos); }
  });

  on(el, '.cs-rbtn', 'click', btn => {
    ui.role = btn.dataset.role;
    championsView(el, [ui.champ]);
  });

  on(el, '.cs-item', 'click', btn => {
    ui.champ = btn.dataset.champ;
    history.replaceState(null, '', `#/champions/${ui.champ}`);
    championsView(el, [ui.champ]);
  });

  on(el, '.cs-ab-tab', 'click', btn => {
    ui.slot = btn.dataset.slot;
    championsView(el, [ui.champ]);
  });

  $('#cs-lvl', el)?.addEventListener('input', e => {
    ui.level = +e.target.value;
    championsView(el, [ui.champ]);
  });

  const canvas = $('#cs-preview', el);
  if (canvas) mountSpotlightCanvas(canvas, slug, ui.slot);

  $('#cs-replay', el)?.addEventListener('click', () => {
    if (canvas) mountSpotlightCanvas(canvas, slug, ui.slot);
  });
}

// Clean up animation loop on route changes
window.addEventListener('hashchange', () => {
  if (!location.hash.startsWith('#/champions')) stopPreview();
});
