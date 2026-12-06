// P10 Recruitment Focus: saved briefs, deterministic recommendations/near matches, and capped auto-scouting.
import { ROLES, overall, clamp } from './data.js';
import { userTeam, mail, wageCap, payroll, valueOf } from './world.js';
import { SCOUT_COST, scout, knowledge } from './club.js';

export const MAX_BRIEFS = 5;
export const MAX_AUTO_SCOUTS = 2;
const PRIORITIES = {
  'ready-now': { age: 23, potential: 0.35, ovr: 1.25 },
  balanced: { age: 21, potential: 0.55, ovr: 1 },
  upside: { age: 18, potential: 0.8, ovr: 0.8 },
};

export function recruitmentOf(W, t = userTeam(W)) {
  if (!t) return null;
  t.recruitment ??= { briefs: [], autoScout: false };
  t.recruitment.briefs ??= [];
  return t.recruitment;
}

export const briefsOf = (W, t) => recruitmentOf(W, t)?.briefs ?? [];

export function saveBrief(W, t, input = {}) {
  const rec = recruitmentOf(W, t);
  if (!rec) return 'No club selected.';
  if (rec.briefs.length >= MAX_BRIEFS) return `Keep at most ${MAX_BRIEFS} briefs.`;
  const brief = normaliseBrief({ ...input, id: `b${W.nextMsg++}` });
  rec.briefs.push(brief);
  return brief;
}

export function updateBrief(W, t, id, patch = {}) {
  const brief = briefsOf(W, t).find(b => b.id === id);
  if (!brief) return 'Brief not found.';
  Object.assign(brief, normaliseBrief({ ...brief, ...patch, id: brief.id }));
  return brief;
}

export function deleteBrief(W, t, id) {
  const rec = recruitmentOf(W, t);
  rec.briefs = rec.briefs.filter(b => b.id !== id);
  return rec.briefs;
}

export const setAutoScout = (W, t, on) => recruitmentOf(W, t).autoScout = !!on;

function normaliseBrief(b) {
  const roles = (b.roles ?? []).filter(r => ROLES.includes(r));
  return {
    id: b.id, name: b.name?.trim() || 'Untitled brief',
    roles: roles.length ? roles : [...ROLES], regions: b.regions ?? [],
    age: [Math.max(15, +b.age?.[0] ?? 15), Math.min(35, +b.age?.[1] ?? 25)],
    potential: [Math.max(40, +b.potential?.[0] ?? 50), Math.min(99, +b.potential?.[1] ?? 99)],
    budget: Math.max(0, Math.round(+b.budget ?? 0)),
    traits: b.traits ?? [], priority: PRIORITIES[b.priority] ? b.priority : 'balanced',
  };
}

// Uses the same knowledge as a normal market row: exact after scouting/own player, otherwise ranges.
function known(W, p, u) {
  const k = knowledge(W, p);
  return { ability: (k.ability[0] + k.ability[1]) / 2, potential: (k.potential[0] + k.potential[1]) / 2, exact: k.exact, scouting: k.scouting };
}

function scoreOf(W, p, brief, u) {
  const k = known(W, p, u), pri = PRIORITIES[brief.priority];
  const role = brief.roles.includes(p.role) ? p.role : brief.roles.find(r => r === p.role2);
  const roleFit = role ? overall(p, role) : overall(p) * 0.82;
  const ageFit = 1 - Math.min(1, Math.abs(p.age - pri.age) / 18);
  const potFit = clamp((k.potential - 50) / 49, 0, 1);
  const ovrFit = clamp((k.ability - 35) / 55, 0, 1);
  const room = Math.max(0, wageCap(u) - payroll(W, u));
  const wageFit = clamp(1 - Math.max(0, p.wage - room) / Math.max(1, room), 0, 1);
  const price = p.teamId ? valueOf(p) : 0;
  const priceFit = brief.budget ? clamp(1 - Math.max(0, price - brief.budget) / Math.max(1, brief.budget), 0, 1) : 1;
  const availability = (!p.teamId ? 0.12 : 0) + (p.listed ? 0.1 : 0) + (p.contractEnd <= W.year ? 0.07 : 0);
  const score = roleFit / 99 * pri.ovr * 0.48 + ovrFit * 0.20 + potFit * pri.potential * 0.18 + ageFit * 0.08 + wageFit * 0.04 + priceFit * 0.02 + availability;
  return { score: Math.round(score * 1000) / 1000, role, known: k, price };
}

function matchDimension(W, p, brief, u) {
  const k = known(W, p, u);
  const dims = [];
  if (p.teamId !== u?.id && !brief.roles.includes(p.role) && !brief.roles.includes(p.role2)) dims.push('role');
  if (p.age < brief.age[0] || p.age > brief.age[1]) dims.push('age');
  if (k.potential < brief.potential[0] || k.potential > brief.potential[1]) dims.push('potential');
  const price = p.teamId ? valueOf(p) : 0;
  if (brief.budget && price > brief.budget) dims.push('budget');
  if (brief.regions.length && !brief.regions.includes(p.region)) dims.push('region');
  return dims;
}

/** Read-only ranking; hidden attributes stay hidden, while exact/scouted players use their known values. */
export function recruitmentRecommendations(W, t = userTeam(W), { briefs = briefsOf(W, t), limit = 5, near = 3 } = {}) {
  const u = userTeam(W);
  if (!u || !t) return [];
  const pool = Object.values(W.players).filter(p => p && !p.retired && p.teamId !== u.id && !p.loan && !p.preContract);
  return briefs.map(brief => {
    const scored = pool.map(p => ({ p, ...scoreOf(W, p, brief, u), dims: matchDimension(W, p, brief, u) }));
    const recommendations = scored.filter(x => !x.dims.length).sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id, undefined, { numeric: true })).slice(0, limit);
    const nearMatches = scored.filter(x => x.dims.length === 1 && (brief.regions.length ? x.dims[0] !== 'region' : true))
      .sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id, undefined, { numeric: true })).slice(0, near);
    return { brief, recommendations, nearMatches };
  });
}

/** Weekly, capped auto-scouting for the user's saved briefs. Returns started/skipped counts. */
export function recruitmentFocusTick(W) {
  const u = userTeam(W), rec = recruitmentOf(W, u);
  if (!u || !rec?.autoScout) return { started: 0, skipped: 0, reasons: [] };
  const week = `${W.year}:${Math.floor(W.day / 7)}`;
  if (rec.lastAutoWeek === week) return { started: 0, skipped: 0, reasons: ['Already run this week'] };
  rec.lastAutoWeek = week;
  let started = 0, skipped = 0;
  const reasons = [];
  for (const { recommendations } of recruitmentRecommendations(W, u)) {
    for (const recItem of recommendations) {
      if (started >= MAX_AUTO_SCOUTS) return { started, skipped, reasons };
      const p = recItem.p;
      if (W.scouting?.[p.id]) { skipped++; continue; }
      if (u.cash < SCOUT_COST) { skipped++; reasons.push(`Not enough cash for ${p.name} (${SCOUT_COST}).`); continue; }
      const err = scout(W, p.id);
      if (err) { skipped++; reasons.push(err); continue; }
      started++;
      mail(W, `Focus scouting: ${p.name}`, `A saved Recruitment Focus brief started a ${SCOUT_COST} report.`, 'scouting', { pid: p.id });
    }
  }
  return { started, skipped, reasons };
}
