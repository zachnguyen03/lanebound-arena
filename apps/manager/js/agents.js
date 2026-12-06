// P9 agents: relationship continuity for transfers and renewals. Additive on top of the
// existing player/club data, with every effect shown as a number in the UI.
import { overall, clamp } from './data.js';
import { team, userTeam, allPlayers, mail } from './world.js';

const FIRST = ['Adrian', 'Bexley', 'Calla', 'Dario', 'Elia', 'Fenn', 'Greta', 'Halden', 'Ivo', 'Junia', 'Kestrel', 'Lorne', 'Mira', 'Nolan', 'Ostara', 'Perrin', 'Quinn', 'Rhea', 'Sable', 'Tavin'];
const LAST = ['Vance', 'Orrin', 'Bright', 'Corvane', 'Delmar', 'Eastline', 'Farrow', 'Grimsby', 'Halloran', 'Ivory', 'Jarrell', 'Kestrel', 'Lumen', 'Marlow', 'Northway', 'Ostrow', 'Pell', 'Quint', 'Rooke', 'Sunder'];
const STYLES = ['player-first', 'market-savvy', 'club-friendly'];

function newAgent(W, clients, region, idx) {
  const id = `ag${W.nextPid++}`;
  const name = `${FIRST[idx % FIRST.length]} ${LAST[Math.floor(idx / FIRST.length) % LAST.length]}`;
  const rep = clients.length
    ? Math.round(clamp(clients.reduce((n, p) => n + overall(p), 0) / clients.length, 20, 95))
    : 40;
  const agent = { id, name, region, reputation: rep, clients: clients.map(p => p.id), style: STYLES[idx % STYLES.length] };
  W.agents[id] = agent;
  for (const p of clients) p.agentId = id;
  return agent;
}

/** Deterministically group unassigned players by region into agencies of 2-8 clients. */
export function assignAgents(W) {
  W.agents ??= {};
  const byRegion = {};
  for (const p of Object.values(W.players).filter(x => !x.retired && !x.agentId)) (byRegion[p.region] ??= []).push(p);
  const leftovers = [];
  let idx = Object.keys(W.agents).length;
  for (const region of Object.keys(byRegion).sort()) {
    const players = byRegion[region].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
    const groups = [];
    for (let i = 0; i < players.length; i += 5) groups.push(players.slice(i, i + 5));
    if (groups.length > 1 && groups.at(-1).length < 2) {
      const last = groups.pop(), prev = groups.at(-1);
      if (prev.length > 3) last.unshift(prev.pop());
      else prev.push(...last), groups.pop();
      if (last.length) groups.push(last);
    }
    if (groups.length === 1 && groups[0].length < 2) leftovers.push(...groups[0]);
    else for (const group of groups) newAgent(W, group, region, idx++);
  }
  if (leftovers.length >= 2) newAgent(W, leftovers, 'Global', idx++);
  else if (leftovers.length) {
    const target = Object.values(W.agents).sort((a, b) => a.clients.length - b.clients.length)[0];
    if (target) { target.clients.push(leftovers[0].id); leftovers[0].agentId = target.id; }
  }
  return W.agents;
}

export function agentOf(W, p) { return p?.agentId ? W.agents?.[p.agentId] : null; }

export function agentRel(W, t, agentId) {
  if (!t || !agentId) return { dealings: 0, trust: 35 };
  t.agentRels ??= {};
  return t.agentRels[agentId] ??= { dealings: 0, trust: 35 };
}

export const agentClosed = (W, rel) => !!rel?.closedUntil && W.year < rel.closedUntil;

export function agentLabel(rel) {
  if (!rel) return 'Unknown';
  if (agentClosed({ year: rel.closedUntil - 1 }, rel)) return 'Burned';
  if (rel.trust >= 70) return 'Trusted';
  if (rel.trust >= 50) return 'Warm';
  if (rel.trust >= 35) return 'Neutral';
  return 'Cold';
}

export function recordAgentDeal(W, t, agentId, accepted, bonusPct = 0) {
  if (!t || !agentId || !W.agents?.[agentId]) return;
  const rel = agentRel(W, t, agentId);
  if (agentClosed(W, rel)) return;
  rel.dealings++;
  rel.trust = clamp(rel.trust + (accepted ? 2 + (bonusPct >= 0.05 ? 1 : 0) : -1), 0, 100);
}

export function agentBurn(W, t, agentId, reason = 'a broken promise') {
  if (!t || !agentId || !W.agents?.[agentId]) return;
  const rel = agentRel(W, t, agentId);
  rel.trust = clamp(rel.trust - 35, 0, 100);
  rel.closedUntil = W.year + 1;
  rel.burnReason = reason;
}

export function removeAgentClient(W, p) {
  const a = agentOf(W, p);
  if (a) a.clients = a.clients.filter(id => id !== p.id);
}

/** A warm relationship makes contract terms more attractive, but only visibly. */
export function agentLikelihoodBonus(W, p, t) {
  const rel = agentRel(W, t, p?.agentId);
  if (agentClosed(W, rel)) return 0;
  return clamp(rel.trust / 250, 0, 0.4);
}

/** At trust 55+ the selling club's ask softens, up to 3% at 100. */
export function agentFeeFactor(W, p, t) {
  const rel = agentRel(W, t, p?.agentId);
  if (agentClosed(W, rel)) return 1;
  return 1 - Math.min(0.03, Math.max(0, rel.trust - 55) / 1500);
}

export function canAgentMediate(W, t, p) {
  if (!t || !p || p.teamId !== t.id || p.retired || !p.wantsOut) return false;
  const rel = agentRel(W, t, p.agentId);
  return !agentClosed(W, rel) && rel.trust >= 50 && !(p.promises ?? []).some(x => x.broken);
}

export function agentMediate(W, t, pid) {
  const p = W.players[pid];
  if (!t || !p || p.teamId !== t.id) return 'That player is not at your club.';
  if (!canAgentMediate(W, t, p)) return 'The agent cannot mediate this situation.';
  const rel = agentRel(W, t, p.agentId), a = agentOf(W, p);
  const volatile = (p.persona ?? []).includes('volatile');
  const ok = rel.trust >= 70 || (rel.trust >= 50 && (p.morale ?? 60) >= 40 && !volatile);
  if (!ok) {
    rel.trust = clamp(rel.trust - 5, 0, 100);
    p.morale = clamp((p.morale ?? 60) - 2, 20, 100);
    return `${a?.name ?? 'The agent'} could not calm ${p.name}.`;
  }
  p.morale = clamp((p.morale ?? 60) + 6, 20, 100);
  p.wantsOut = false;
  rel.trust = clamp(rel.trust + 3, 0, 100);
  mail(W, `${a?.name ?? 'Agent'} defused the situation`, `${p.name} is willing to stay for now. Trust ${rel.trust}/100.`, 'squad', { pid: p.id });
  return null;
}

/** Weekly inbox tips for listed players represented by trusted agents. */
export function agentHeadsUpWeekly(W) {
  const u = userTeam(W);
  if (!u) return [];
  const out = [];
  for (const p of Object.values(W.players)) {
    if (!p || p.retired || p.teamId === u.id || !p.listed || !p.agentId) continue;
    const rel = agentRel(W, u, p.agentId);
    if (agentClosed(W, rel) || rel.trust < 65) continue;
    rel.headsUp ??= {};
    if (rel.headsUp[p.id] === W.year) continue;
    rel.headsUp[p.id] = W.year;
    const a = agentOf(W, p);
    mail(W, `${a?.name ?? 'Agent'} heads-up`, `${p.name} is available at ${team(W, p.teamId)?.name ?? 'an unknown club'}.`, 'scouting', { pid: p.id });
    out.push(p);
    if (out.length >= 3) break;
  }
  return out;
}

/** v9 -> v10: add agents and per-club relationships without touching existing state. */
export function migrateV10(W) {
  W.agents ??= {};
  for (const t of W.teams) { t.agentRels ??= {}; t.recruitment ??= { briefs: [], autoScout: false }; }
  for (const a of Object.values(W.agents)) a.clients = (a.clients ?? []).filter(id => W.players[id] && !W.players[id].retired);
  for (const p of Object.values(W.players)) if (p.retired) removeAgentClient(W, p);
  assignAgents(W);
  return { ...W, v: 10 };
}
