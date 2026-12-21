// Champions -> Meta dashboard: patch command centre, tier board, meta landscape scatter,
// sortable analytics table and patch notes / archive. No DOM side effects outside `el`.
import { CHAMPS, CHAMP_IDS, ROLES, roleLabel } from '../data.js';
import { tierList, patchDataset, ensurePatchArchive, formatModSummary } from '../meta.js';
import { ARENAS, ARENA_IDS } from '../arenas.js';
import { fmtDate } from '../world.js';
import { esc, $, on, num } from './dom.js';
import { state } from './state.js';

const ui = {
  role: '',
  cls: '',
  arena: '',
  sort: 'presence',
  dir: -1,
  noteFilter: 'all',
  patchId: null,
};

const ROLE_COLOR = {
  Top: '#f08c4a',
  Jungle: '#3ddc97',
  Mid: '#c084fc',
  Carry: '#4da3ff',
  Support: '#f2c14e',
};

const TIER_META = {
  S: { short: 'Defining', label: 'Meta Defining', hint: 'Top 15% by presence, win rate and rating' },
  A: { short: 'Strong', label: 'Strong Picks', hint: 'Next 25% of the field' },
  B: { short: 'Solid', label: 'Solid / Situational', hint: 'Middle of the pack' },
  C: { short: 'Niche', label: 'Low Priority', hint: 'Bottom 25% — niche or struggling' },
};

const kdaOf = r => (r.gp ? (r.kpm + r.apm) / Math.max(r.dpm, 1 / 30) : null);

const TABLE_COLS = [
  { key: 'name', label: 'Champion', w: 15.1, title: 'Sort by champion name' },
  { key: 'tier', label: 'Tier', w: 5.6, title: 'Sort by meta tier' },
  { key: 'presence', label: 'Presence', n: 1, w: 8.6, title: 'Pick rate + ban rate: how often the champion is contested' },
  { key: 'pickRate', label: 'Pick%', n: 1, w: 6.6, title: 'Share of games where the champion is picked' },
  { key: 'banRate', label: 'Ban%', n: 1, w: 6, title: 'Share of games where the champion is banned' },
  { key: 'win', label: 'Win%', n: 1, w: 6, title: 'Win rate when picked (arrow = change vs previous patch)' },
  { key: 'kda', label: 'KDA', n: 1, w: 5.3, title: 'Kill–death–assist ratio: (kills + assists) ÷ max(deaths, one per game)' },
  { key: 'dmgPm', label: 'DMG/m', n: 1, w: 6.6, title: 'Damage to champions per minute — games with player telemetry' },
  { key: 'objPm', label: 'OBJ/m', n: 1, w: 6.6, title: 'Objective points captured per minute — map contribution' },
  { key: 'takenPm', label: 'TAKEN/m', n: 1, w: 8, title: 'Damage taken per minute — durability and frontline pressure' },
  { key: 'healPm', label: 'HEAL/m', n: 1, w: 7.3, title: 'Healing done per minute — sustain and support output' },
  { key: 'avgRating', label: 'Rating', n: 1, w: 7.3, title: 'Average player rating — games with player telemetry' },
  { key: 'mod', label: 'Patch', w: 11, title: 'Cumulative balance modifiers on this patch' },
];

const SORT_VAL = {
  score: r => r.score,
  name: r => CHAMPS[r.id]?.name ?? r.id,
  tier: r => ({ S: 4, A: 3, B: 2, C: 1 }[r.tier] ?? 0),
  presence: r => (r.games ? r.presence : null),
  pickRate: r => (r.games ? r.pickRate : null),
  banRate: r => (r.games ? r.banRate : null),
  win: r => (r.picks ? r.win : null),
  kda: r => kdaOf(r),
  dmgPm: r => (r.gp ? r.dmgPm : null),
  objPm: r => (r.gp ? r.objPm : null),
  takenPm: r => (r.gp ? r.takenPm : null),
  healPm: r => (r.gp ? r.healPm : null),
  avgRating: r => (r.gp ? r.avgRating : null),
  mod: r => r.meta ?? 0,
};

const portrait = (id, size) => `<img class="cm-portrait" src="./champions/${esc(id)}/portrait.png" alt="" width="${size}" height="${size}" loading="lazy">`;
const pct0 = v => `${Math.round((v ?? 0) * 100)}%`;
const pct1 = v => `${num((v ?? 0) * 100, 1)}%`;
const signed = (v, digits = 0) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(digits)}`;

function noteKind(n) {
  if (n.kind === 'adjust' || n.dir === 0) return { key: 'adjust', icon: '⇄', label: 'Power Shift', cls: 'adjust' };
  if (n.dir < 0) {
    return n.severity === 'hard'
      ? { key: 'nerf', icon: '▼▼', label: 'Hard Nerf', cls: 'nerf' }
      : { key: 'nerf', icon: '▼', label: 'Nerf', cls: 'nerf' };
  }
  return n.severity === 'major'
    ? { key: 'buff', icon: '▲▲', label: 'Major Buff', cls: 'buff' }
    : { key: 'buff', icon: '▲', label: 'Buff', cls: 'buff' };
}

function modTitle(row) {
  const mods = formatModSummary(row.mod, 20);
  return mods.length ? mods.map(x => `${x.label} ${x.pct > 0 ? '+' : ''}${x.pct}%`).join(' · ') : 'No balance changes';
}

function modCell(row) {
  const mods = formatModSummary(row.mod, 20);
  if (!mods.length) return '<span class="dim">—</span>';
  const x = mods[0];
  const more = mods.length - 1;
  return `<span class="cm-mods" title="${esc(modTitle(row))}"><span class="cm-mod ${x.good ? 'good' : 'bad'}">${esc(x.label)} ${x.pct > 0 ? '+' : ''}${x.pct}%</span>${more > 0 ? `<span class="cm-mod-more">+${more}</span>` : ''}</span>`;
}

function wrClass(wr) {
  if (wr == null) return 'dim';
  return wr >= 52 ? 'good' : wr <= 48 ? 'bad' : '';
}

function metricCell(value, max, color = 'var(--c-action)') {
  const pct = max ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  return `<span class="cm-barval"><span class="num">${pct0(value)}</span><i><b style="width:${pct}%;background:${color}"></b></i></span>`;
}

function renderScatter(rows, mapInfo) {
  const games = rows[0]?.games ?? 0;
  const draftRows = rows.filter(r => r.picks > 0);
  if (!draftRows.length) {
    if (!rows.length) {
      return `<div class="cm-chart-empty">
        <div class="cm-empty-rings" aria-hidden="true"><i></i><i></i><i></i></div>
        <b>No champions match filters</b>
        <span class="dim small">Clear the role or class filter to bring the field back onto the landscape.</span>
      </div>`;
    }
    if (games) {
      return `<div class="cm-chart-empty">
        <div class="cm-empty-rings" aria-hidden="true"><i></i><i></i><i></i></div>
        <b>No picks for these filters</b>
        <span class="dim small">None of the filtered champions were picked on this patch${mapInfo ? ` on ${esc(mapInfo.name)}` : ''}. Clear a filter or check the tier board for the rest of the field.</span>
      </div>`;
    }
    return `<div class="cm-chart-empty">
      <div class="cm-empty-rings" aria-hidden="true"><i></i><i></i><i></i></div>
      <b>No draft data yet</b>
      <span class="dim small">${mapInfo ? `No games on ${esc(mapInfo.name)} yet on this patch — tier board` : 'Tier board'} ranks champions by active patch modifiers until matches are played. Presence and win rate populate after the first games.</span>
    </div>`;
  }
  const W = 460, H = 190;
  const pad = { l: 34, r: 12, t: 12, b: 24 };
  const pw = W - pad.l - pad.r, ph = H - pad.t - pad.b;
  const maxPres = Math.min(1, Math.max(0.35, Math.ceil(Math.max(...draftRows.map(r => r.presence)) * 10) / 10));
  const wins = draftRows.map(r => r.win);
  let lo = Math.min(0.45, Math.floor(((Math.min(...wins)) - 0.02) * 20) / 20);
  let hi = Math.max(0.55, Math.ceil(((Math.max(...wins)) + 0.02) * 20) / 20);
  if (hi - lo < 0.12) { const mid = (hi + lo) / 2; lo = mid - 0.06; hi = mid + 0.06; }
  const mx = p => pad.l + Math.max(0, Math.min(1, p / maxPres)) * pw;
  const my = w => pad.t + (1 - Math.max(0, Math.min(1, (w - lo) / (hi - lo)))) * ph;
  const yMid = my(0.5);
  const xMid = pad.l + pw / 2;

  const grid = [];
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (ph * i) / 4;
    const v = hi - ((hi - lo) * i) / 4;
    grid.push(`<line x1="${pad.l}" y1="${y.toFixed(1)}" x2="${W - pad.r}" y2="${y.toFixed(1)}" stroke="#252e40" stroke-width="1"/>`);
    grid.push(`<text x="${pad.l - 5}" y="${(y + 3).toFixed(1)}" fill="#8792a6" font-size="8" text-anchor="end">${Math.round(v * 100)}%</text>`);
  }
  for (let i = 0; i <= 4; i++) {
    const x = pad.l + (pw * i) / 4;
    const v = (maxPres * i) / 4;
    grid.push(`<line x1="${x.toFixed(1)}" y1="${pad.t}" x2="${x.toFixed(1)}" y2="${pad.t + ph}" stroke="#252e40" stroke-width="1"/>`);
    grid.push(`<text x="${x.toFixed(1)}" y="${H - 8}" fill="#8792a6" font-size="8" text-anchor="middle">${Math.round(v * 100)}%</text>`);
  }

  // Quadrants split at 50% win rate; labels stay readable even when the split is near an edge.
  const qy = Math.max(pad.t + 10, Math.min(pad.t + ph - 9, yMid));
  const quads = [
    { x: pad.l + 5, y: pad.t + 11, a: 'start', t: 'HIDDEN GEMS', c: '#3ddc97' },
    { x: W - pad.r - 5, y: pad.t + 11, a: 'end', t: 'META KINGS', c: '#f2c14e' },
    { x: pad.l + 5, y: pad.t + ph - 6, a: 'start', t: 'LOW PRIORITY', c: '#8792a6' },
    { x: W - pad.r - 5, y: pad.t + ph - 6, a: 'end', t: 'TRAP PICKS', c: '#ff5c6c' },
  ];
  const quadLabels = quads.map(q => `<text x="${q.x}" y="${q.y}" fill="${q.c}" font-size="7.5" font-weight="700" letter-spacing=".08em" opacity=".58" text-anchor="${q.a}">${q.t}</text>`).join('');

  const bubbles = draftRows.slice().sort((a, b) => a.picks - b.picks).map(r => {
    const c = CHAMPS[r.id] ?? {};
    const col = ROLE_COLOR[c.roles?.[0]] ?? c.color ?? '#4da3ff';
    const cx = mx(r.presence), cy = my(r.win);
    const cr = Math.max(3.2, Math.min(10.5, 3.2 + Math.sqrt(r.picks) * 0.85));
    const tip = `${c.name ?? r.id} — ${roleLabel(c.roles?.[0] ?? '')} · ${c.cls ?? ''}\nPresence ${pct0(r.presence)} (Pick ${pct0(r.pickRate)} · Ban ${pct0(r.banRate)})\nWin rate ${pct1(r.win)} from ${r.picks} pick${r.picks === 1 ? '' : 's'}`;
    return `<a href="#/champions/${esc(r.id)}" class="cm-bub" aria-label="${esc(c.name ?? r.id)}: ${esc(tip)}"><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="${cr.toFixed(1)}" fill="${col}" fill-opacity=".86" stroke="${col}" stroke-width="1.3"/><title>${esc(tip)}</title></a>`;
  }).join('');

  const labelled = draftRows.slice().sort((a, b) => b.score - a.score).slice(0, 4);
  const labels = labelled.map(r => {
    const cx = mx(r.presence), cy = my(r.win);
    const right = cx > pad.l + pw * 0.74;
    const x = cx + (right ? -8 : 8), y = Math.max(pad.t + 9, cy - 5);
    return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" fill="#eef2f8" font-size="8.5" font-weight="700" text-anchor="${right ? 'end' : 'start'}" stroke="#121722" stroke-width="2.6" paint-order="stroke" pointer-events="none">${esc(CHAMPS[r.id]?.name ?? r.id)}</text>`;
  }).join('');

  return `<svg class="cm-scatter" viewBox="0 0 ${W} ${H}" role="img" aria-label="Meta landscape scatter: presence versus win rate">
    ${grid.join('')}
    <line x1="${pad.l}" y1="${yMid.toFixed(1)}" x2="${W - pad.r}" y2="${yMid.toFixed(1)}" stroke="#3a4660" stroke-width="1" stroke-dasharray="4 4"/>
    <line x1="${xMid.toFixed(1)}" y1="${pad.t}" x2="${xMid.toFixed(1)}" y2="${pad.t + ph}" stroke="#3a4660" stroke-width="1" stroke-dasharray="4 4"/>
    ${quadLabels}
    ${bubbles}
    ${labels}
    <text x="${pad.l + 2}" y="${pad.t - 3}" fill="#8792a6" font-size="7.5" letter-spacing=".06em">WIN%</text>
    <text x="${W - pad.r - 2}" y="${H - 8}" fill="#8792a6" font-size="7.5" letter-spacing=".06em" text-anchor="end">PRESENCE →</text>
  </svg>`;
}

export function championMetaView(el) {
  const W = state.W;
  if (!W) return;
  const arena = ui.arena && ARENAS[ui.arena] ? ui.arena : '';
  const mapInfo = arena ? ARENAS[arena] : null;
  ensurePatchArchive(W);
  const curPatch = W.patch ?? null;
  const curId = curPatch?.id ?? null;
  const patchEntries = (W.patches ?? []).slice().reverse().map(p => (p.id === curId && curPatch ? { ...p, notes: curPatch.notes ?? p.notes } : p));
  if (curPatch && !patchEntries.some(p => p.id === curId)) {
    patchEntries.unshift({ id: curId, year: curPatch.year, day: curPatch.day, notes: curPatch.notes ?? [] });
  }
  if (!ui.patchId || !patchEntries.some(p => p.id === ui.patchId)) ui.patchId = curId ?? patchEntries[0]?.id ?? null;
  const selectedId = ui.patchId;
  const selectedPatch = patchEntries.find(p => p.id === selectedId) ?? null;
  const isCurrentPatch = !!selectedId && selectedId === curId;
  const data = patchDataset(W, selectedId, arena ? { arena } : {});
  const tl = tierList(W, { patchId: selectedId, ...(arena ? { arena } : {}) });
  const games = data.n ?? tl[0]?.games ?? 0;
  const selNotes = data.notes ?? selectedPatch?.notes ?? [];
  const dataUnavailable = !isCurrentPatch && !data.available;
  const selectedDate = selectedPatch ?? (isCurrentPatch ? curPatch : null);

  // Previous-patch telemetry powers the small win-rate trend arrows when both samples exist.
  const selIdx = patchEntries.findIndex(p => p.id === selectedId);
  const prevEntry = selIdx >= 0 ? patchEntries[selIdx + 1] : null;
  const prevId = prevEntry?.id ?? null;
  const prevData = prevId ? patchDataset(W, prevId, arena ? { arena } : {}) : null;
  const hasPrev = !!prevData?.available && prevData.n > 0;
  const prevRows = hasPrev ? prevData.rows : null;

  const sortedAll = tl.slice().sort((a, b) => b.score - a.score);
  const rowById = Object.fromEntries(tl.map(r => [r.id, r]));
  const classes = [...new Set(Object.values(CHAMPS).map(c => c.cls).filter(Boolean))].sort();
  const filteredRows = tl.filter(r => {
    const c = CHAMPS[r.id];
    if (!c) return false;
    if (ui.role && c.roles[0] !== ui.role) return false;
    if (ui.cls && c.cls !== ui.cls) return false;
    return true;
  });

  const sortCfg = SORT_VAL[ui.sort] ?? SORT_VAL.score;
  const sortedRows = filteredRows.slice().sort((a, b) => {
    const av = sortCfg(a), bv = sortCfg(b);
    if (typeof av === 'string' || typeof bv === 'string') {
      return String(av ?? '').localeCompare(String(bv ?? '')) * ui.dir || b.score - a.score;
    }
    const an = av == null ? -Infinity : av, bn = bv == null ? -Infinity : bv;
    return (an - bn) * ui.dir || b.score - a.score;
  });

  const byTier = { S: [], A: [], B: [], C: [] };
  filteredRows.forEach(r => { if (byTier[r.tier]) byTier[r.tier].push(r); });
  const tierCard = r => {
    const c = CHAMPS[r.id] ?? { name: r.id, roles: [''], cls: '' };
    const hasGames = !!r.games;
    const pres = hasGames ? pct0(r.presence) : '—';
    const wr = r.picks ? pct0(r.win) : '—';
    const modSum = formatModSummary(r.mod, 12);
    const modDir = modSum.length ? (modSum[0].good ? 'mod-up' : 'mod-down') : '';
    const tip = `${c.name} — ${roleLabel(c.roles?.[0] ?? '')} · ${c.cls}\nTier ${r.tier} (${TIER_META[r.tier]?.label ?? ''})\nPresence ${pres} · Pick ${hasGames ? pct0(r.pickRate) : '—'} · Ban ${hasGames ? pct0(r.banRate) : '—'}\nWin rate ${r.picks ? pct1(r.win) : '—'} (${r.picks} pick${r.picks === 1 ? '' : 's'}, ${r.bans} ban${r.bans === 1 ? '' : 's'})${modSum.length ? `\nPatch: ${modSum.map(x => `${x.label} ${x.pct > 0 ? '+' : ''}${x.pct}%`).join(' · ')}` : ''}`;
    return `<a class="cm-tcard ${modDir}" href="#/champions/${esc(r.id)}" title="${esc(tip)}">
      <span class="cm-tc-top">${portrait(r.id, 18)}<b>${esc(c.name)}</b></span>
      <span class="cm-tc-stats"><em>${pres}</em>${r.picks ? `<i>${wr}</i>` : ''}</span>
    </a>`;
  };

  // KPI: ranking leader, ban magnet, best win rate and patch headline.
  const leader = sortedAll[0] ?? null;
  const mostBanned = sortedAll.slice().sort((a, b) => b.bans - a.bans || b.score - a.score)[0] ?? null;
  const maxPicks = Math.max(0, ...sortedAll.map(r => r.picks));
  const minPicks = maxPicks >= 6 ? 6 : 1;
  const bestWr = sortedAll.filter(r => r.picks >= minPicks).sort((a, b) => b.win - a.win || b.picks - a.picks)[0] ?? null;
  const biggestNote = selNotes.slice().sort((a, b) => (b.pct ?? 0) - (a.pct ?? 0))[0] ?? null;
  const bigKind = biggestNote ? noteKind(biggestNote) : null;
  const patchCounts = { buff: 0, nerf: 0, adjust: 0 };
  selNotes.forEach(n => { patchCounts[noteKind(n).key] += 1; });

  const kpiChamp = (id, sub) => {
    const c = CHAMPS[id] ?? { name: id, roles: [''], cls: '' };
    return `<span class="cm-kpi-champ">${portrait(id, 30)}<span><b>${esc(c.name)}</b><small>${esc(sub)}</small></span></span>`;
  };

  const kpis = [
    `<div class="cm-kpi cm-kpi-blue">
      <div class="cm-kpi-top"><span>Games Analyzed</span><i>Patch ${esc(selectedId ?? '—')}</i></div>
      <div class="cm-kpi-value">${games ? games.toLocaleString() : '0'}<small>games</small></div>
      <div class="cm-kpi-foot">${games ? `${mapInfo ? `${esc(mapInfo.name)} · ` : ''}${CHAMP_IDS.length} champions · pick/ban + telemetry` : 'Awaiting the first draft of the patch'}</div>
    </div>`,
    `<div class="cm-kpi cm-kpi-gold">
      <div class="cm-kpi-top"><span>Meta Leader</span><i>Score ${leader ? num(leader.score, 2) : '—'}</i></div>
      ${leader ? kpiChamp(leader.id, `${roleLabel(CHAMPS[leader.id]?.roles?.[0] ?? '')} · Tier ${leader.tier}${leader.games ? ` · ${pct0(leader.presence)} P/B` : ''}`) : '<div class="cm-kpi-value">—<small>no data</small></div>'}
      <div class="cm-kpi-foot">${leader?.picks ? `${pct1(leader.win)} win rate across ${leader.picks} pick${leader.picks === 1 ? '' : 's'}` : 'Ranked by active patch modifiers'}</div>
    </div>`,
    `<div class="cm-kpi cm-kpi-red">
      <div class="cm-kpi-top"><span>Most Banned</span><i>${mostBanned?.bans ? `${mostBanned.bans} bans` : '—'}</i></div>
      ${mostBanned && mostBanned.bans ? kpiChamp(mostBanned.id, `${roleLabel(CHAMPS[mostBanned.id]?.roles?.[0] ?? '')} · ${pct0(mostBanned.banRate)} ban rate`) : '<div class="cm-kpi-value">—<small>no bans yet</small></div>'}
      <div class="cm-kpi-foot">${mostBanned?.bans ? `Picked ${mostBanned.picks} time${mostBanned.picks === 1 ? '' : 's'} alongside the ban pressure` : 'Ban rates will show once games are played'}</div>
    </div>`,
    `<div class="cm-kpi cm-kpi-green">
      <div class="cm-kpi-top"><span>Best Win Rate</span><i>${maxPicks >= 6 ? 'min 6 picks' : 'small sample'}</i></div>
      ${bestWr ? kpiChamp(bestWr.id, `${pct1(bestWr.win)} WR · ${bestWr.picks} pick${bestWr.picks === 1 ? '' : 's'}`) : '<div class="cm-kpi-value">—<small>no picks yet</small></div>'}
      <div class="cm-kpi-foot">${bestWr ? `Tier ${bestWr.tier} · ${pct0(bestWr.presence)} presence · ${bestWr.gp ? `DMG/m ${Math.round(bestWr.dmgPm)}` : 'no telemetry sample'}` : 'Win rates appear after champions are drafted'}</div>
    </div>`,
    `<div class="cm-kpi cm-kpi-purple">
      <div class="cm-kpi-top"><span>Patch Swing</span><i>${selNotes.length ? `${patchCounts.buff}▲ ${patchCounts.nerf}▼ ${patchCounts.adjust}⇄` : '—'}</i></div>
      ${biggestNote && bigKind ? kpiChamp(biggestNote.id, `${bigKind.icon} ${bigKind.label} · ${biggestNote.dir < 0 ? '−' : biggestNote.dir > 0 ? '+' : '±'}${biggestNote.pct ?? 0}% draft`) : '<div class="cm-kpi-value">—<small>no changes</small></div>'}
      <div class="cm-kpi-foot">${selNotes.length ? `Patch ${esc(selectedId)} touches ${selNotes.length} champion${selNotes.length === 1 ? '' : 's'}` : 'No balance changes recorded for this patch'}</div>
    </div>`,
  ].join('');

  const roleButtons = [
    `<button type="button" class="cm-fbtn ${!ui.role ? 'on' : ''}" data-cm-role="">All roles</button>`,
    ...ROLES.map(r => `<button type="button" class="cm-fbtn ${ui.role === r ? 'on' : ''}" data-cm-role="${esc(r)}" style="--rc:${ROLE_COLOR[r]}"><i style="background:${ROLE_COLOR[r]}"></i>${esc(roleLabel(r))}</button>`),
  ].join('');
  const mapSelect = `<span class="cm-mapwrap" style="--mc:${mapInfo?.accent ?? 'var(--c-line-2)'}" title="${esc(mapInfo ? mapInfo.rule : 'Filter analytics by map type')}">
    <i></i>
    <select id="cm-map" class="cm-sel" aria-label="Filter map type">
      <option value="">All maps</option>
      ${ARENA_IDS.map(id => `<option value="${esc(id)}" ${arena === id ? 'selected' : ''}>${esc(ARENAS[id].name)}</option>`).join('')}
    </select>
  </span>`;

  const tableHead = TABLE_COLS.map(col => {
    const active = ui.sort === col.key;
    return `<th class="${col.n ? 'n' : ''} ${active ? 'sort' : ''}" data-cm-sort="${col.key}" title="${esc(col.title ?? `Sort by ${col.label}`)}">${esc(col.label)}<i class="cm-sarrow">${active ? (ui.dir > 0 ? '▲' : '▼') : ''}</i></th>`;
  }).join('');

  const rowsHtml = sortedRows.map(r => {
    const c = CHAMPS[r.id] ?? { name: r.id, roles: [''], cls: '' };
    const role = c.roles?.[0] ?? '';
    const hasGames = !!r.games;
    const wr = r.picks ? r.win * 100 : null;
    let trend = null;
    if (hasPrev && prevRows && r.picks >= 4) {
      const p = prevRows[r.id];
      if (p && p.picks >= 4) {
        const d = (r.win - p.win) * 100;
        if (Math.abs(d) >= 1) trend = d;
      }
    }
    return `<tr data-cm-row="${esc(r.id)}" title="Open ${esc(c.name)} in Champion Spotlight">
      <td><a class="cm-champ" href="#/champions/${esc(r.id)}">${portrait(r.id, 20)}<span><b>${esc(c.name)}</b><small><i style="background:${ROLE_COLOR[role] ?? '#8792a6'}"></i>${esc(roleLabel(role))} · ${esc(c.cls ?? '')}</small></span></a></td>
      <td><span class="cs-tier t-${esc(r.tier)}">${esc(r.tier)}</span></td>
      <td class="n">${hasGames ? metricCell(r.presence, 1, 'var(--c-action)') : '<span class="dim">—</span>'}</td>
      <td class="n num">${hasGames ? pct0(r.pickRate) : '—'}</td>
      <td class="n num">${hasGames ? pct0(r.banRate) : '—'}</td>
      <td class="n num ${wrClass(wr)}">${r.picks ? pct1(r.win) : '—'}${trend != null ? `<span class="cm-trend ${trend > 0 ? 'good' : 'bad'}" title="Win rate ${signed(trend, 1)} pts vs Patch ${esc(prevId)}">${trend > 0 ? '▲' : '▼'}</span>` : ''}</td>
      <td class="n num" title="${r.gp ? `Kills ${num(r.kpm, 2)} / Deaths ${num(r.dpm, 2)} / Assists ${num(r.apm, 2)} per min` : 'No player telemetry sample'}">${r.gp ? num(kdaOf(r), 2) : '—'}</td>
      <td class="n num">${r.gp ? Math.round(r.dmgPm) : '—'}</td>
      <td class="n num">${r.gp ? num(r.objPm, 2) : '—'}</td>
      <td class="n num">${r.gp ? Math.round(r.takenPm) : '—'}</td>
      <td class="n num">${r.gp ? Math.round(r.healPm) : '—'}</td>
      <td class="n num">${r.gp ? num(r.avgRating, 2) : '—'}</td>
      <td>${modCell(r)}</td>
    </tr>`;
  }).join('');

  const noteCounts = { all: selNotes.length, buff: 0, nerf: 0, adjust: 0 };
  selNotes.forEach(n => { noteCounts[noteKind(n).key] += 1; });
  const visibleNotes = selNotes.filter(n => ui.noteFilter === 'all' || noteKind(n).key === ui.noteFilter);

  const noteHtml = n => {
    const k = noteKind(n);
    const c = CHAMPS[n.id] ?? { name: n.text?.split(':')[0] ?? n.id, roles: [''], cls: '' };
    const stat = rowById[n.id];
    const changes = Array.isArray(n.changes) ? n.changes : [];
    const pctTxt = `${n.dir < 0 ? '−' : n.dir > 0 ? '+' : '±'}${n.pct ?? 0}%`;
    return `<article class="cm-note cm-note-${k.cls}">
      <div class="cm-note-head">
        <a class="cm-note-who" href="#/champions/${esc(n.id)}">${portrait(n.id, 28)}<span><b>${esc(c.name)}</b><small>${esc(roleLabel(c.roles?.[0] ?? ''))} · ${esc(c.cls ?? '')}</small></span></a>
        <span class="cm-badge cm-badge-${k.cls}">${k.icon} ${k.label}</span>
        <span class="cm-note-pct ${k.cls === 'buff' ? 'good' : k.cls === 'nerf' ? 'bad' : 'gold'}" title="Estimated move in draft value">${pctTxt}</span>
      </div>
      ${n.reason ? `<p class="cm-reason" title="${esc(n.reason)}">${esc(n.reason)}</p>` : ''}
      ${changes.length
        ? `<div class="cm-changes">${changes.map(ch => `<span class="cm-change ${ch.dir > 0 ? 'good' : 'bad'}" title="${esc(ch.text)}">${ch.dir > 0 ? '▲' : '▼'} ${esc(ch.text)}</span>`).join('')}</div>`
        : (n.text && !n.changes ? `<p class="cm-reason">${esc(String(n.text).replace(/^[^:]+:\s*/, ''))}</p>` : '')}
      <div class="cm-note-foot">
        ${stat && stat.picks
          ? `<span>WR <b class="${wrClass(stat.win * 100)}">${pct1(stat.win)}</b></span><span>Presence <b>${pct0(stat.presence)}</b></span><span>${stat.picks} pick${stat.picks === 1 ? '' : 's'}</span>`
          : `<span class="dim">${dataUnavailable ? 'Statistics unavailable for this patch' : 'No games on this patch yet'}</span>`}
        <span class="sp"></span>
        <a class="cm-note-link" href="#/champions/${esc(n.id)}">Spotlight ▸</a>
      </div>
    </article>`;
  };

  const legendRole = ROLES.map(r => `<span><i style="background:${ROLE_COLOR[r]}"></i>${esc(roleLabel(r))}</span>`).join('');

  el.innerHTML = `<div class="cm-dash">
    <header class="cm-head">
      <div class="cm-title">
        <div class="cm-kicker"><span class="cm-pulse"></span> ${isCurrentPatch ? 'LIVE META' : 'PATCH ARCHIVE'} · PATCH ${esc(selectedId ?? '—')}${selectedDate ? ` <span class="dim">· ${esc(fmtDate(selectedDate.year ?? W.year, selectedDate.day ?? 0))}</span>` : ''}</div>
        <div class="cm-title-row"><h2 class="disp">Champions Meta</h2><span class="cm-chip">${patchEntries.length} patch${patchEntries.length === 1 ? '' : 'es'} tracked</span></div>
        <p class="cm-sub">${dataUnavailable ? `Statistics for Patch ${esc(selectedId ?? '—')} are no longer available in this save — notes are still shown below.` : games ? `${games.toLocaleString()} games ${mapInfo ? `on ${esc(mapInfo.name)}` : 'across all leagues & events'} · pick/ban, win rate & combat telemetry${hasPrev ? ` · trends vs Patch ${esc(prevId)}` : ''}` : `No games ${mapInfo ? `on ${esc(mapInfo.name)} ` : ''}on this patch yet — tier board ranks by active patch modifiers until drafts are played`}</p>
      </div>
      <div class="cm-tools">
        <div class="cm-filter-row" role="group" aria-label="Filter role">${roleButtons}</div>
        ${mapSelect}
        <select id="cm-cls" class="cm-sel" aria-label="Filter champion class">
          <option value="">All classes</option>
          ${classes.map(c => `<option value="${esc(c)}" ${ui.cls === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
        </select>
      </div>
    </header>

    <div class="cm-kpis">${kpis}</div>

    <div class="cm-grid">
      <div class="cm-left">
        <section class="card cm-tiers">
          <div class="ch"><h3>Meta Tier Board</h3><span class="meta">${filteredRows.length} / ${tl.length} champions · click to open spotlight · presence · WR</span></div>
          <div class="cm-tier-rows">
            ${['S', 'A', 'B', 'C'].map(t => `<div class="cm-trow cm-t-${t}">
              <div class="cm-tlab" title="${esc(TIER_META[t].hint)}"><b>${t}</b><span>${esc(TIER_META[t].short)}</span></div>
              <div class="cm-tcards">${byTier[t].length ? byTier[t].map(tierCard).join('') : '<span class="cm-tempty dim small">No champions in this tier</span>'}</div>
            </div>`).join('')}
          </div>
        </section>

        <section class="card cm-tablecard">
          <div class="ch"><h3>Champion Analytics</h3><span class="meta">${filteredRows.length} shown · sort headers · KDA / combat / objective / durability telemetry</span></div>
          <div class="cm-tbl-scroll">
            <table class="cm-tbl">
              <colgroup>${TABLE_COLS.map(col => `<col style="width:${col.w}%">`).join('')}</colgroup>
              <thead><tr>${tableHead}</tr></thead>
              <tbody>${rowsHtml || `<tr><td colspan="${TABLE_COLS.length}" class="cm-empty-cell">No champions match these filters. Clear the role or class filter to see the full roster.</td></tr>`}</tbody>
            </table>
          </div>
        </section>
      </div>

      <div class="cm-right">
        <section class="card cm-chartcard">
          <div class="ch"><h3>Meta Landscape</h3><span class="meta">${filteredRows.filter(r => r.picks > 0).length} contested · bubble = picks</span></div>
          <div class="cm-chart-body">${renderScatter(filteredRows, mapInfo)}</div>
          <div class="cm-chart-foot">
            <span class="cm-legend-roles">${legendRole}</span>
            <span class="dim">Presence → · Win rate ↑ · Dashed split at 50% WR</span>
          </div>
        </section>

        <section class="card cm-patch">
          <div class="ch"><h3>Patch Notes</h3><span class="meta">${isCurrentPatch ? `Live · Patch ${esc(selectedId ?? '—')}` : `Archive · Patch ${esc(selectedId ?? '—')}`}</span></div>
          <div class="cm-patch-tools">
            <div class="cm-nfilters" role="group" aria-label="Filter patch notes">
              ${[['all', 'All'], ['buff', 'Buffs'], ['nerf', 'Nerfs'], ['adjust', 'Shifts']].map(([k, label]) =>
                `<button type="button" class="cm-nfbtn ${ui.noteFilter === k ? 'on' : ''}" data-cm-nfilter="${k}">${label}<i>${noteCounts[k]}</i></button>`
              ).join('')}
            </div>
            <select id="cm-patch-sel" class="cm-sel cm-sel-sm" aria-label="Patch history">
              ${patchEntries.map(p => `<option value="${esc(p.id)}" ${p.id === ui.patchId ? 'selected' : ''}>${esc(p.id)} · ${esc(fmtDate(p.year ?? W.year, p.day ?? 0, { day: 'numeric', month: 'short' }))}</option>`).join('')}
            </select>
          </div>
          <div class="cm-notes-scroll">
            ${!isCurrentPatch ? `<div class="cm-arch-note">Archived patch · rankings, table and chart above reflect Patch ${esc(selectedId ?? '—')}${dataUnavailable ? ' · statistics no longer available' : ''}.</div>` : ''}
            ${visibleNotes.length ? visibleNotes.map(noteHtml).join('') : `<div class="cm-empty-notes"><b>No ${ui.noteFilter === 'all' ? '' : ui.noteFilter + ' '}notes for this patch</b><span class="dim small">Try another filter or pick a different patch from the history selector.</span></div>`}
          </div>
        </section>
      </div>
    </div>
  </div>`;

  // Interactions: every control re-renders this view in place.
  const render = () => championMetaView(el);
  on(el, '[data-cm-role]', 'click', btn => { ui.role = btn.dataset.cmRole; render(); });
  $('#cm-map', el)?.addEventListener('change', e => { ui.arena = e.target.value; render(); });
  $('#cm-cls', el)?.addEventListener('change', e => { ui.cls = e.target.value; render(); });
  on(el, 'th[data-cm-sort]', 'click', th => {
    const key = th.dataset.cmSort;
    if (ui.sort === key) ui.dir *= -1;
    else { ui.sort = key; ui.dir = key === 'name' ? 1 : -1; }
    render();
  });
  on(el, 'tr[data-cm-row]', 'click', (tr, e) => {
    if (e.target.closest('a, button, select')) return;
    location.hash = `#/champions/${tr.dataset.cmRow}`;
  });
  on(el, '[data-cm-nfilter]', 'click', btn => { ui.noteFilter = btn.dataset.cmNfilter; render(); });
  $('#cm-patch-sel', el)?.addEventListener('change', e => { ui.patchId = e.target.value; ui.noteFilter = 'all'; render(); });
}
