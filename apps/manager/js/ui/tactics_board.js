// Live Interactive SVG Tactical Arena Whiteboard for the Tactics War-Room.
import { esc, ROLE_SHORT } from './dom.js';

const SLOTS = ['top', 'jungle', 'mid', 'adc', 'support'];
const SLOT_TAG = { top: ROLE_SHORT.Top, jungle: ROLE_SHORT.Jungle, mid: ROLE_SHORT.Mid, adc: ROLE_SHORT.Carry, support: ROLE_SHORT.Support };
const AUTO_POS = {
  top: 'frontline',
  jungle: 'frontline',
  mid: 'backline_aggro',
  adc: 'backline_safe',
  support: 'bodyguard',
};
const ULT_PILL = {
  open_fight: 'OPEN',
  follow_cc: 'CC',
  sync_ally: 'SYNC',
  stagger: 'STAG',
  peel_save: 'PEEL',
  execute: 'EXEC',
  auto: '',
};
const DUTY_TAG = { north: 'N', centre: 'C', south: 'S', roam: 'R', auto: '' };
const FOCUS_TO_SLOT = {
  Top: 'top', Jungle: 'jungle', Mid: 'mid', Carry: 'adc', Support: 'support',
  top: 'top', jungle: 'jungle', mid: 'mid', adc: 'adc', support: 'support',
};

// Arena geometry inside viewBox="0 0 520 296" (24x16 Lanebound Arena)
const AX = 20, AY = 30, AW = 480, AH = 248;
const tx = u => AX + (u / 24) * AW;
const ty = v => AY + (v / 16) * AH;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const PILLARS = [
  { name: 'NW', x0: 5, x1: 7, y0: 2, y1: 4 },
  { name: 'NE', x0: 17, x1: 19, y0: 2, y1: 4 },
  { name: 'SW', x0: 5, x1: 7, y0: 12, y1: 14 },
  { name: 'SE', x0: 17, x1: 19, y0: 12, y1: 14 },
];

const RED_POS = {
  top: { x: 342, y: 118 },
  jungle: { x: 356, y: 186 },
  mid: { x: 392, y: 152 },
  adc: { x: 438, y: 132 },
  support: { x: 422, y: 182 },
};

function chamferPoly(x, y, w, h, c = 6) {
  return [
    `${(x + c).toFixed(1)},${y.toFixed(1)}`,
    `${(x + w - c).toFixed(1)},${y.toFixed(1)}`,
    `${(x + w).toFixed(1)},${(y + c).toFixed(1)}`,
    `${(x + w).toFixed(1)},${(y + h - c).toFixed(1)}`,
    `${(x + w - c).toFixed(1)},${(y + h).toFixed(1)}`,
    `${(x + c).toFixed(1)},${(y + h).toFixed(1)}`,
    `${x.toFixed(1)},${(y + h - c).toFixed(1)}`,
    `${x.toFixed(1)},${(y + c).toFixed(1)}`,
  ].join(' ');
}

/** Andrew's monotone chain convex hull for 2D points [{x, y}]. */
function convexHull(pts) {
  if (pts.length <= 2) return pts;
  const s = pts.slice().sort((a, b) => (a.x === b.x ? a.y - b.y : a.x - b.x));
  const cross = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower = [];
  for (const p of s) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper = [];
  for (let i = s.length - 1; i >= 0; i--) {
    const p = s[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return lower.concat(upper);
}

function shortName(name) {
  if (!name) return '—';
  const clean = String(name).trim();
  return clean.length > 9 ? `${clean.slice(0, 8)}…` : clean;
}

function computeBluePositions(bp) {
  const postureShift = bp.posture === 'engage' ? 28 : bp.posture === 'kite_back' ? -28 : 0;
  const spread = bp.spacing === 'tight' ? 0.68 : bp.spacing === 'wide' ? 1.32 : 1.0;
  const cx = 172 + postureShift;
  const cy = AY + AH / 2; // 154

  const resolvedPos = {};
  const groups = {};
  const bodyguards = [];

  for (const slot of SLOTS) {
    const raw = bp.slots?.[slot]?.position ?? 'auto';
    const pos = raw === 'auto' ? AUTO_POS[slot] : raw;
    resolvedPos[slot] = pos;
    if (pos === 'bodyguard') {
      bodyguards.push(slot);
    } else {
      (groups[pos] ??= []).push(slot);
    }
  }

  const baseOffsets = {
    frontline: { dx: 44, dy: 0, stepY: 40 },
    flank_north: { dx: 34, dy: -66, stepY: 26 },
    flank_south: { dx: 34, dy: 66, stepY: 26 },
    backline_aggro: { dx: -14, dy: 0, stepY: 38 },
    backline_safe: { dx: -56, dy: 0, stepY: 42 },
  };

  const coords = {};
  for (const [pos, list] of Object.entries(groups)) {
    const cfg = baseOffsets[pos] ?? baseOffsets.backline_aggro;
    list.forEach((slot, idx) => {
      const fanY = (idx - (list.length - 1) / 2) * cfg.stepY;
      const x = clamp(cx + cfg.dx * spread, AX + 26, AX + AW * 0.54);
      const y = clamp(cy + (cfg.dy + fanY) * spread, AY + 24, AY + AH - 26);
      coords[slot] = { x, y, pos };
    });
  }

  // Place bodyguards anchored near their protected ally
  const bgCountByTarget = {};
  for (const slot of bodyguards) {
    const target = bp.slots?.[slot]?.bodyguard_slot || 'adc';
    const anchor = coords[target] ?? { x: cx - 50 * spread, y: cy };
    const k = bgCountByTarget[target] ?? 0;
    bgCountByTarget[target] = k + 1;
    const sign = k % 2 === 0 ? 1 : -1;
    const tier = Math.floor(k / 2);
    const x = clamp(anchor.x + (26 + tier * 14) * spread, AX + 26, AX + AW * 0.54);
    const y = clamp(anchor.y + sign * (26 + tier * 16) * spread, AY + 24, AY + AH - 26);
    coords[slot] = { x, y, pos: 'bodyguard', bgTarget: target };
  }

  return coords;
}

export function renderTacticsBoard({ bp, plan, starters = [], players = {}, selectedSlot = null }) {
  const bluePos = computeBluePositions(bp);
  const planFocusSlot = plan?.focus && plan.focus !== 'auto' ? FOCUS_TO_SLOT[plan.focus] ?? null : null;

  // Grid lines
  let gridLines = '';
  for (let u = 2; u < 24; u += 2) {
    const x = tx(u).toFixed(1);
    const isMid = u === 12;
    gridLines += `<line x1="${x}" y1="${AY}" x2="${x}" y2="${AY + AH}" stroke="${isMid ? '#2A364F' : '#151D2C'}" stroke-width="${isMid ? 1.2 : 0.75}" ${isMid ? 'stroke-dasharray="4 4"' : ''}/>`;
  }
  for (let v = 2; v < 16; v += 2) {
    const y = ty(v).toFixed(1);
    gridLines += `<line x1="${AX}" y1="${y}" x2="${AX + AW}" y2="${y}" stroke="#151D2C" stroke-width="0.75"/>`;
  }

  // 4 chamfered pillars
  const pillarsSvg = PILLARS.map(p => {
    const x = tx(p.x0), y = ty(p.y0), w = tx(p.x1) - x, h = ty(p.y1) - y;
    return `<g class="tact-pillar">
      <polygon points="${chamferPoly(x, y, w, h, 5)}" fill="#161D2A" stroke="#2D3A52" stroke-width="1.2"/>
      <polygon points="${chamferPoly(x + 3, y + 3, w - 6, h - 6, 3)}" fill="none" stroke="#222C3F" stroke-width="0.8"/>
      <text x="${(x + w / 2).toFixed(1)}" y="${(y + h / 2 + 3).toFixed(1)}" text-anchor="middle" fill="#465572" font-family="var(--f-mono)" font-size="8" font-weight="600">${p.name}</text>
    </g>`;
  }).join('');

  // 3 capture points (North, Centre Pit, South)
  const northPt = { x: tx(12), y: ty(2.5) };
  const pitPt = { x: tx(12), y: ty(8) };
  const southPt = { x: tx(12), y: ty(13.5) };
  const pointsSvg = `
    <g class="tact-cap-pts">
      <circle cx="${northPt.x}" cy="${northPt.y}" r="13" fill="rgba(77,163,255,0.05)" stroke="#2E3D59" stroke-width="1" stroke-dasharray="3 2"/>
      <polygon points="${northPt.x},${northPt.y - 5} ${northPt.x + 5},${northPt.y} ${northPt.x},${northPt.y + 5} ${northPt.x - 5},${northPt.y}" fill="#1D273B" stroke="#5F7399" stroke-width="1"/>
      <text x="${northPt.x}" y="${northPt.y - 16}" text-anchor="middle" fill="#6E7F9E" font-family="var(--f-mono)" font-size="8" letter-spacing="0.08em">NORTH</text>

      <circle cx="${pitPt.x}" cy="${pitPt.y}" r="28" fill="url(#tact-pit-glow)"/>
      <circle cx="${pitPt.x}" cy="${pitPt.y}" r="21" fill="rgba(242,193,78,0.06)" stroke="#F2C14E" stroke-width="1.4" stroke-opacity="0.72" stroke-dasharray="5 3"/>
      <circle cx="${pitPt.x}" cy="${pitPt.y}" r="11" fill="#181B24" stroke="#F2C14E" stroke-width="1.2" stroke-opacity="0.9"/>
      <circle cx="${pitPt.x}" cy="${pitPt.y}" r="3.5" fill="#F2C14E"/>
      <text x="${pitPt.x}" y="${pitPt.y + 32}" text-anchor="middle" fill="#F2C14E" font-family="var(--f-mono)" font-size="8" font-weight="700" letter-spacing="0.1em">CENTRE PIT</text>

      <circle cx="${southPt.x}" cy="${southPt.y}" r="13" fill="rgba(77,163,255,0.05)" stroke="#2E3D59" stroke-width="1" stroke-dasharray="3 2"/>
      <polygon points="${southPt.x},${southPt.y - 5} ${southPt.x + 5},${southPt.y} ${southPt.x},${southPt.y + 5} ${southPt.x - 5},${southPt.y}" fill="#1D273B" stroke="#5F7399" stroke-width="1"/>
      <text x="${southPt.x}" y="${southPt.y + 22}" text-anchor="middle" fill="#6E7F9E" font-family="var(--f-mono)" font-size="8" letter-spacing="0.08em">SOUTH</text>
    </g>`;

  // Formation envelope polygon connecting the 5 blue tokens
  const hullPts = convexHull(SLOTS.map(s => bluePos[s]));
  const hullStr = hullPts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const hullColor = bp.spacing === 'tight' ? '#4DA3FF' : bp.spacing === 'wide' ? '#38BDF8' : '#5EA8FF';
  const envelopeSvg = `<polygon class="tact-envelope" points="${hullStr}" fill="rgba(77,163,255,0.07)" stroke="${hullColor}" stroke-opacity="0.45" stroke-width="1.2" stroke-dasharray="4 3"/>`;

  // Directional posture indicator on field
  const centroidX = SLOTS.reduce((acc, s) => acc + bluePos[s].x, 0) / SLOTS.length;
  let postureVecSvg = '';
  if (bp.posture === 'engage') {
    const px = Math.min(centroidX + 54, pitPt.x - 24);
    postureVecSvg = `<g opacity="0.65">
      <path d="M${(px - 10).toFixed(1)},146 L${(px - 2).toFixed(1)},154 L${(px - 10).toFixed(1)},162" fill="none" stroke="#FF5C6C" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M${px.toFixed(1)},146 L${(px + 8).toFixed(1)},154 L${px.toFixed(1)},162" fill="none" stroke="#FF5C6C" stroke-width="1.8" stroke-linecap="round"/>
    </g>`;
  } else if (bp.posture === 'kite_back') {
    const px = Math.max(centroidX - 66, AX + 18);
    postureVecSvg = `<g opacity="0.65">
      <path d="M${(px + 10).toFixed(1)},146 L${(px + 2).toFixed(1)},154 L${(px + 10).toFixed(1)},162" fill="none" stroke="#38BDF8" stroke-width="1.8" stroke-linecap="round"/>
      <path d="M${px.toFixed(1)},146 L${(px - 8).toFixed(1)},154 L${px.toFixed(1)},162" fill="none" stroke="#38BDF8" stroke-width="1.8" stroke-linecap="round"/>
    </g>`;
  } else {
    const px = Math.min(centroidX + 46, pitPt.x - 28);
    postureVecSvg = `<line x1="${px.toFixed(1)}" y1="112" x2="${px.toFixed(1)}" y2="196" stroke="#4DA3FF" stroke-opacity="0.28" stroke-width="1.5" stroke-dasharray="3 3"/>`;
  }

  // Tactical Vectors: Flank Arrows, Peel Shield + Bodyguard Tethers, Ult Sync Arcs, Focus Beams
  let vectorsSvg = '';
  const targetedRed = new Set();
  if (planFocusSlot && RED_POS[planFocusSlot]) targetedRed.add(planFocusSlot);

  // 1. Peel shield around ADC when peel_priority !== 'none'
  if (bp.peel_priority && bp.peel_priority !== 'none' && bluePos.adc) {
    const a = bluePos.adc;
    const isFull = bp.peel_priority === 'full';
    vectorsSvg += `<g class="tact-peel-ring">
      <circle cx="${a.x.toFixed(1)}" cy="${a.y.toFixed(1)}" r="${isFull ? 27 : 23}" fill="rgba(61,220,151,${isFull ? 0.11 : 0.06})" stroke="#3DDC97" stroke-width="${isFull ? 1.6 : 1.2}" ${isFull ? 'filter="url(#tact-glow-emerald)"' : 'stroke-dasharray="4 3"'}/>
      ${isFull ? `<circle cx="${a.x.toFixed(1)}" cy="${a.y.toFixed(1)}" r="32" fill="none" stroke="#3DDC97" stroke-opacity="0.32" stroke-width="1" stroke-dasharray="3 3"/>` : ''}
    </g>`;
  }

  // 2. Bodyguard tethers
  for (const slot of SLOTS) {
    const so = bp.slots?.[slot];
    const p = bluePos[slot];
    if (p.pos === 'bodyguard') {
      const targetSlot = so?.bodyguard_slot || 'adc';
      const t = bluePos[targetSlot];
      if (t && targetSlot !== slot) {
        const mx = (p.x + t.x) / 2, my = (p.y + t.y) / 2;
        vectorsSvg += `<g class="tact-tether">
          <line x1="${p.x.toFixed(1)}" y1="${p.y.toFixed(1)}" x2="${t.x.toFixed(1)}" y2="${t.y.toFixed(1)}" stroke="#3DDC97" stroke-width="2" stroke-opacity="0.82"/>
          <polygon points="${mx.toFixed(1)},${(my - 4).toFixed(1)} ${(mx + 4).toFixed(1)},${my.toFixed(1)} ${mx.toFixed(1)},${(my + 4).toFixed(1)} ${(mx - 4).toFixed(1)},${my.toFixed(1)}" fill="#0C111B" stroke="#3DDC97" stroke-width="1.2"/>
        </g>`;
      }
    }
  }

  // 3. Flank Arrows curving around North/South pillars
  for (const slot of SLOTS) {
    const p = bluePos[slot];
    if (p.pos === 'flank_north') {
      const end = RED_POS.adc;
      const ctrlX = tx(15.5), ctrlY = AY + 8;
      vectorsSvg += `<path class="tact-flank" d="M${p.x.toFixed(1)},${p.y.toFixed(1)} Q${ctrlX.toFixed(1)},${ctrlY.toFixed(1)} ${(end.x - 16).toFixed(1)},${(end.y - 12).toFixed(1)}" fill="none" stroke="#38BDF8" stroke-width="1.7" stroke-dasharray="5 3" stroke-opacity="0.82" marker-end="url(#tact-arr-cyan)"/>`;
    } else if (p.pos === 'flank_south') {
      const end = RED_POS.support;
      const ctrlX = tx(15.5), ctrlY = AY + AH - 8;
      vectorsSvg += `<path class="tact-flank" d="M${p.x.toFixed(1)},${p.y.toFixed(1)} Q${ctrlX.toFixed(1)},${ctrlY.toFixed(1)} ${(end.x - 16).toFixed(1)},${(end.y + 12).toFixed(1)}" fill="none" stroke="#38BDF8" stroke-width="1.7" stroke-dasharray="5 3" stroke-opacity="0.82" marker-end="url(#tact-arr-cyan)"/>`;
    }
  }

  // 4. Ult Sync Arcs (deduplicated per pair)
  const syncPairs = new Set();
  for (const slot of SLOTS) {
    const so = bp.slots?.[slot];
    if (so?.ult === 'sync_ally' && so.sync_slot && so.sync_slot !== slot && bluePos[so.sync_slot]) {
      const key = [slot, so.sync_slot].sort().join(':');
      if (syncPairs.has(key)) continue;
      syncPairs.add(key);
      const a = bluePos[slot], b = bluePos[so.sync_slot];
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
      const dx = b.x - a.x, dy = b.y - a.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len, ny = dx / len;
      const bulge = Math.min(28, Math.max(16, len * 0.24));
      const qx = mx + nx * bulge, qy = my + ny * bulge;
      const labelX = 0.25 * a.x + 0.5 * qx + 0.25 * b.x;
      const labelY = 0.25 * a.y + 0.5 * qy + 0.25 * b.y;
      vectorsSvg += `<g class="tact-sync">
        <path d="M${a.x.toFixed(1)},${a.y.toFixed(1)} Q${qx.toFixed(1)},${qy.toFixed(1)} ${b.x.toFixed(1)},${b.y.toFixed(1)}" fill="none" stroke="#F2C14E" stroke-width="2" stroke-opacity="0.9" filter="url(#tact-glow-gold)"/>
        <rect x="${(labelX - 15).toFixed(1)}" y="${(labelY - 6.5).toFixed(1)}" width="30" height="13" rx="2" fill="#17130A" stroke="#F2C14E" stroke-width="1"/>
        <text x="${labelX.toFixed(1)}" y="${(labelY + 3).toFixed(1)}" text-anchor="middle" fill="#F2C14E" font-family="var(--f-mono)" font-size="7.5" font-weight="700">SYNC</text>
      </g>`;
    }
  }

  // 5. Target Focus Beams (scaled by focus_convergence)
  const convStyle = bp.focus_convergence === 'hard'
    ? { w: 2.2, op: 0.88, dash: '' }
    : bp.focus_convergence === 'loose'
      ? { w: 1.15, op: 0.38, dash: '4 3' }
      : { w: 1.6, op: 0.64, dash: '6 2' };

  for (const slot of SLOTS) {
    const so = bp.slots?.[slot];
    const from = bluePos[slot];
    let targetSlot = null;
    let color = '#FF5C6C';
    let marker = 'url(#tact-arr-red)';
    if (so?.target === 'priority_slot' && so.priority_slot && RED_POS[so.priority_slot]) {
      targetSlot = so.priority_slot;
    } else if (so?.target === 'team_focus' && planFocusSlot && RED_POS[planFocusSlot]) {
      targetSlot = planFocusSlot;
      color = '#FFB547';
      marker = 'url(#tact-arr-amber)';
    }
    if (targetSlot) {
      targetedRed.add(targetSlot);
      const to = RED_POS[targetSlot];
      const dx = to.x - from.x, dy = to.y - from.y;
      const dist = Math.hypot(dx, dy) || 1;
      const x1 = from.x + (dx / dist) * 16;
      const y1 = from.y + (dy / dist) * 16;
      const x2 = to.x - (dx / dist) * 18;
      const y2 = to.y - (dy / dist) * 18;
      vectorsSvg += `<line class="tact-beam" x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${color}" stroke-width="${convStyle.w}" stroke-opacity="${convStyle.op}" ${convStyle.dash ? `stroke-dasharray="${convStyle.dash}"` : ''} marker-end="${marker}"/>`;
    }
  }

  // Ghosted Red Enemy Silhouettes
  const redSvg = SLOTS.map(slot => {
    const p = RED_POS[slot];
    const isTarget = targetedRed.has(slot);
    return `<g class="tact-enemy ${isTarget ? 'is-target' : ''}">
      ${isTarget ? `<circle cx="${p.x}" cy="${p.y}" r="18" fill="rgba(255,92,108,0.10)" stroke="#FF5C6C" stroke-width="1.2" stroke-dasharray="3 2"/>
        <line x1="${p.x - 22}" y1="${p.y}" x2="${p.x - 14}" y2="${p.y}" stroke="#FF5C6C" stroke-width="1.2"/>
        <line x1="${p.x + 14}" y1="${p.y}" x2="${p.x + 22}" y2="${p.y}" stroke="#FF5C6C" stroke-width="1.2"/>
        <line x1="${p.x}" y1="${p.y - 22}" x2="${p.x}" y2="${p.y - 14}" stroke="#FF5C6C" stroke-width="1.2"/>
        <line x1="${p.x}" y1="${p.y + 14}" x2="${p.x}" y2="${p.y + 22}" stroke="#FF5C6C" stroke-width="1.2"/>` : ''}
      <circle cx="${p.x}" cy="${p.y}" r="12" fill="rgba(255,92,108,0.12)" stroke="#FF5C6C" stroke-opacity="${isTarget ? 0.92 : 0.45}" stroke-width="${isTarget ? 1.6 : 1.1}" stroke-dasharray="${isTarget ? '' : '2 2'}"/>
      <text x="${p.x}" y="${p.y + 3}" text-anchor="middle" fill="${isTarget ? '#FF9AA4' : '#B5636E'}" font-family="var(--f-mono)" font-size="8" font-weight="700">${SLOT_TAG[slot]}</text>
    </g>`;
  }).join('');

  // Dynamic 5 Blue Player Tokens
  const blueSvg = SLOTS.map((slot, idx) => {
    const p = bluePos[slot];
    const so = bp.slots?.[slot] ?? {};
    const player = players?.[starters[idx]];
    const pName = shortName(player?.name ?? SLOT_TAG[slot]);
    const isSel = selectedSlot === slot;
    const ultText = ULT_PILL[so.ult] ?? '';
    const dutyText = DUTY_TAG[so.map_duty] ?? '';
    const ultColor = so.ult === 'sync_ally' ? '#F2C14E'
      : so.ult === 'peel_save' ? '#3DDC97'
        : so.ult === 'open_fight' ? '#FF5C6C'
          : '#93C5FD';

    return `<g class="tact-token ${isSel ? 'is-selected' : ''}" data-slot-select="${slot}" style="cursor:pointer" role="button" tabindex="0" aria-label="${SLOT_TAG[slot]} ${esc(player?.name ?? '')}">
      ${isSel ? `<circle class="tact-sel-ring" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="20" fill="none" stroke="#F2C14E" stroke-width="2" filter="url(#tact-glow-gold)"/>` : ''}
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="14.5" fill="#0E1A2D" stroke="${isSel ? '#F2C14E' : '#4DA3FF'}" stroke-width="${isSel ? 2.2 : 1.8}"/>
      <circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="11.5" fill="rgba(77,163,255,0.16)" stroke="none"/>
      <text x="${p.x.toFixed(1)}" y="${(p.y + 3.2).toFixed(1)}" text-anchor="middle" fill="#EEF2F8" font-family="var(--f-display)" font-size="10.5" font-weight="700" letter-spacing="0.04em">${SLOT_TAG[slot]}</text>
      <rect x="${(p.x - 24).toFixed(1)}" y="${(p.y + 15.5).toFixed(1)}" width="48" height="11.5" rx="2" fill="rgba(11,14,20,0.84)"/>
      <text x="${p.x.toFixed(1)}" y="${(p.y + 23.8).toFixed(1)}" text-anchor="middle" fill="${isSel ? '#F2C14E' : '#C9D4E6'}" font-family="var(--f-ui)" font-size="8.5" font-weight="600">${esc(pName)}</text>
      ${ultText ? `<g transform="translate(${(p.x + 9).toFixed(1)},${(p.y - 19).toFixed(1)})">
        <rect x="0" y="0" width="24" height="11" rx="2" fill="#0B0E14" stroke="${ultColor}" stroke-width="0.9"/>
        <text x="12" y="8" text-anchor="middle" fill="${ultColor}" font-family="var(--f-mono)" font-size="6.8" font-weight="700">${ultText}</text>
      </g>` : ''}
      ${dutyText ? `<g transform="translate(${(p.x - 21).toFixed(1)},${(p.y - 19).toFixed(1)})">
        <rect x="0" y="0" width="12" height="11" rx="2" fill="#1A2130" stroke="#4DA3FF" stroke-width="0.8"/>
        <text x="6" y="8" text-anchor="middle" fill="#EEF2F8" font-family="var(--f-mono)" font-size="7" font-weight="700">${dutyText}</text>
      </g>` : ''}
      <circle class="tact-hit" cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="22" fill="transparent"/>
    </g>`;
  }).join('');

  // Top-left & Top-right HUD Chips
  const postureLabel = bp.posture === 'engage' ? 'ENGAGE ▸▸' : bp.posture === 'kite_back' ? '◂◂ KITE BACK' : 'FRONT-TO-BACK';
  const postureCol = bp.posture === 'engage' ? '#FF5C6C' : bp.posture === 'kite_back' ? '#38BDF8' : '#F2C14E';
  const patienceLabel = bp.engage_patience === 'instant' ? 'INSTANT' : bp.engage_patience === 'wait_cc' ? 'WAIT CC' : 'COUNTER';
  const spacingLabel = (bp.spacing ?? 'balanced').toUpperCase();

  return `<svg viewBox="0 0 520 296" class="tact-svg" role="img" aria-label="Interactive Teamfight Tactical Whiteboard">
    <defs>
      <linearGradient id="tact-blue-wash" x1="0" y1="0" x2="1" y2="0">
        <stop offset="0%" stop-color="#4DA3FF" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#4DA3FF" stop-opacity="0"/>
      </linearGradient>
      <linearGradient id="tact-red-wash" x1="1" y1="0" x2="0" y2="0">
        <stop offset="0%" stop-color="#FF5C6C" stop-opacity="0.16"/>
        <stop offset="100%" stop-color="#FF5C6C" stop-opacity="0"/>
      </linearGradient>
      <radialGradient id="tact-pit-glow" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stop-color="#F2C14E" stop-opacity="0.22"/>
        <stop offset="100%" stop-color="#F2C14E" stop-opacity="0"/>
      </radialGradient>
      <filter id="tact-glow-gold" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="2.2" result="b"/>
        <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
      <filter id="tact-glow-emerald" x="-30%" y="-30%" width="160%" height="160%">
        <feGaussianBlur stdDeviation="2" result="b"/>
        <feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge>
      </filter>
      <marker id="tact-arr-cyan" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M0,1 L7,4 L0,7 Z" fill="#38BDF8"/>
      </marker>
      <marker id="tact-arr-red" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M0,1 L7,4 L0,7 Z" fill="#FF5C6C"/>
      </marker>
      <marker id="tact-arr-amber" viewBox="0 0 8 8" refX="6" refY="4" markerWidth="6" markerHeight="6" orient="auto">
        <path d="M0,1 L7,4 L0,7 Z" fill="#FFB547"/>
      </marker>
    </defs>

    <!-- Outer frame -->
    <rect x="0" y="0" width="520" height="296" fill="#0C111B"/>

    <!-- Top HUD Chips -->
    <g class="tact-hud">
      <rect x="20" y="6" width="96" height="17" rx="2" fill="#121722" stroke="${postureCol}" stroke-opacity="0.7" stroke-width="1"/>
      <text x="68" y="17.5" text-anchor="middle" fill="${postureCol}" font-family="var(--f-mono)" font-size="8.5" font-weight="700" letter-spacing="0.06em">${postureLabel}</text>

      <rect x="122" y="6" width="76" height="17" rx="2" fill="#121722" stroke="#2D3A52" stroke-width="1"/>
      <text x="160" y="17.5" text-anchor="middle" fill="#A1ACBF" font-family="var(--f-mono)" font-size="8.2" font-weight="600" letter-spacing="0.06em">${patienceLabel}</text>

      <rect x="404" y="6" width="96" height="17" rx="2" fill="#121722" stroke="#2D3A52" stroke-width="1"/>
      <text x="452" y="17.5" text-anchor="middle" fill="#93C5FD" font-family="var(--f-mono)" font-size="8.2" font-weight="700" letter-spacing="0.06em">SPACE: ${spacingLabel}</text>
    </g>

    <!-- Arena Field -->
    <rect x="${AX}" y="${AY}" width="${AW}" height="${AH}" fill="#0E1420" stroke="#252E40" stroke-width="1.2"/>
    <rect x="${AX}" y="${AY}" width="${AW * 0.42}" height="${AH}" fill="url(#tact-blue-wash)"/>
    <rect x="${AX + AW * 0.58}" y="${AY}" width="${AW * 0.42}" height="${AH}" fill="url(#tact-red-wash)"/>
    <rect x="${AX}" y="${AY}" width="4" height="${AH}" fill="#4DA3FF" fill-opacity="0.65"/>
    <rect x="${AX + AW - 4}" y="${AY}" width="4" height="${AH}" fill="#FF5C6C" fill-opacity="0.65"/>

    ${gridLines}
    ${pillarsSvg}
    ${pointsSvg}
    ${envelopeSvg}
    ${postureVecSvg}
    ${vectorsSvg}
    ${redSvg}
    ${blueSvg}

    <!-- Bottom side labels -->
    <text x="${AX + 4}" y="290" fill="#4DA3FF" fill-opacity="0.7" font-family="var(--f-mono)" font-size="7.5" letter-spacing="0.08em">BLUE FORMATION · SELECT TOKEN TO INSPECT</text>
    <text x="${AX + AW - 4}" y="290" text-anchor="end" fill="#FF5C6C" fill-opacity="0.65" font-family="var(--f-mono)" font-size="7.5" letter-spacing="0.08em">RED PROJECTION</text>
  </svg>`;
}
