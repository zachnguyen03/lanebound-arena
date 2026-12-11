// Competitions (League pyramid 19, Bracket 06, International 20, Schedule 12, Awards 07) and the Stats centre (14, 14b, 14c, Teams, Games, Economy).
import { ROLES, CHAMPS, REGIONS, REGION_INFO, TIERS, EVENTS, overall } from '../data.js';
import {
  userTeam, team, allPlayers, sortedTable, currentSplit, fmtDate, dayOfDate, weekday, involvesUser, tierName, QUOTA,
  compKeys, archiveYears, playerRows, teamRows, champRows, cardRows, gameRows, ledger, toCSV, tierList,
  datahub, flagOf, nationalityOf, styleLine, isUnavailable,
  ensureWorldCup, nationalRankings, selectWorldCupField, iso3Of, macroRegionOf, nationColor,
} from '../career.js';
import { state } from './state.js';
import { esc, $, on, money, num, crest, sprite, empty, card, table, wireTables, download, select, seg, modal, ROLE_SHORT } from './dom.js';
import { champSprite, pLink, tLink, cLink } from './screens.js';

const rr = () => state.rerender();
const ui = { region: null, split: null, event: null, month: null, scope: 'season', year: null, sregion: '', tier: '0', role: '', minGp: 3, awardYear: null, award: null, wcYear: null, wcView: 'tournament' };
const regionPick = () => select('region', REGIONS.map(r => [r, REGION_INFO[r].tag]), ui.region);
const splitPick = () => seg('split', [['spring', 'Spring'], ['summer', 'Summer']], ui.split);
function wirePickers(el) {
  $('select[data-region]', el)?.addEventListener('change', e => { ui.region = e.target.value; rr(); });
  on(el, '[data-split]', 'click', b => { ui.split = b.dataset.split; rr(); });
}

export function competitions(el, args, sub) {
  const W = state.W, u = userTeam(W);
  ui.region ??= u.region; ui.split ??= currentSplit(W);
  ({ league, world, bracket, international, worldcup, schedule, awards, meta })[sub ?? 'league'](el, W, u);
  wirePickers(el);
}

// ---------- Meta: patch notes, tier list, champion kits ----------
const pctS = v => `${v > 0 ? '+' : ''}${Math.round(v * 100)}%`;
function meta(el, W, u) {
  const tl = tierList(W), p = W.patch, role = ui.metaRole ?? '';
  const rows = tl.filter(r => !role || CHAMPS[r.id].roles.includes(role));
  const modTxt = m => (m ? Object.entries(m).map(([k, v]) => `<span class="${(k === 'cd' ? -v : v) > 0 ? 'good' : 'bad'}">${{ hp: 'HP', atk: 'ATK', cd: 'CD' }[k]} ${pctS(v)}</span>`).join(' ') : '');
  el.innerHTML = `<div class="pad split-wide">
    ${card(`Patch ${esc(p?.id ?? '—')}`, `${(W.patches ?? []).length} patches tracked`, `<div class="pad-s">${(W.patches ?? []).slice().reverse().slice(0, 4).map(x => `<div class="mb"><b>${esc(x.id)}</b> <span class="dim small">${fmtDate(x.year, x.day)} ${x.year}</span><ul class="small">${x.notes.map(n => `<li class="${n.dir > 0 ? 'good' : 'bad'}">${n.dir > 0 ? '▲' : '▼'} ${esc(n.text)}</li>`).join('')}</ul></div>`).join('') || '<p class="dim">No patches yet.</p>'}
      <p class="dim small">Patches land at the season start, the summer split and before the Grand Convergence. They nerf the most dominant champions and buff the weakest; older changes fade by 30% each patch.</p></div>`)}
    ${card('Tier list', `${tl[0]?.games ?? 0} top-league games on this patch ${select('metarole', [['', 'All roles'], ...ROLES.map(r => [r, r])], role)}`, `<div class="scroll"><table><thead><tr><th>Tier</th><th>Champion</th><th>Class</th><th class="n">Presence</th><th class="n">Win%</th><th>Patch</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><b class="${r.tier === 'S' ? 'gold' : ''}">${r.tier}</b></td><td><span class="tm">${champSprite(r.id, 22)} ${esc(CHAMPS[r.id].name)}</span> <span class="dim small">${CHAMPS[r.id].roles.map(x => x.slice(0, 3)).join('/')}</span></td><td class="small">${CHAMPS[r.id].cls}</td><td class="n">${r.games ? `${Math.round(r.presence * 100)}%` : '–'}</td><td class="n">${r.picks ? num(r.win * 100, 0) : '–'}</td><td class="small">${modTxt(r.mod)}</td></tr>`).join('')}</tbody></table></div>
      <p class="pad-s dim small">Tiers rank presence plus win rate on this patch.</p>`)}</div>`;
  $('select[data-metarole]', el).onchange = e => { ui.metaRole = e.target.value; rr(); };
}

// ---------- Current League Hub (user's league: table, playoffs, stats, fixtures, news) ----------
function league(el, W, u) {
  const myR = REGIONS.indexOf(u.region);
  const sp = ui.split ?? currentSplit(W);
  const compKey = `${W.year}-${sp}-${myR}-${u.tier}`;
  const c = W.comps[compKey];
  const po = u.tier === 0 ? W.comps[`${W.year}-${sp}-po-${myR}`] : null;
  const rows = c ? sortedTable(c.table) : [];
  const n = rows.length;
  const myRank = rows.findIndex(x => x.id === u.id) + 1;
  const myRow = rows[myRank - 1];
  const mark = i => u.tier === 0 ? (i < 6 ? 'po' : i === n - 1 ? 'down' : i === n - 2 ? 'playin' : '') : u.tier === 1 ? (i === 0 ? 'up' : i === 1 ? 'playin' : i === n - 1 ? 'down' : '') : (i === 0 ? 'up' : '');

  const leagueTeamIds = new Set(c?.teams ?? []);
  const allSeries = Object.values(W.series).filter(s => s.comp === compKey || (po && s.comp === po.key));
  const playedSeries = allSeries.filter(s => s.winner).sort((a, b) => b.day - a.day);
  const upcomingSeries = allSeries.filter(s => !s.winner).sort((a, b) => a.day - b.day);
  const totalRegSeries = n > 1 ? n * (n - 1) : 0;
  const playedReg = Object.values(W.series).filter(s => s.comp === compKey && s.winner).length;

  // Player stats & champion meta scoped to this league comp
  const pStats = c ? Object.values(W.players)
    .filter(p => !p.retired && p.stats?.[compKey]?.gp >= 1)
    .map(p => {
      const a = p.stats[compKey];
      return {
        p,
        t: team(W, a.team ?? p.teamId),
        gp: a.gp,
        rating: a.rating / a.gp,
        kda: (a.k + a.a) / Math.max(1, a.d),
        kpg: a.k / a.gp,
        dpm: a.mins ? Math.round(a.dmg / a.mins) : 0,
        mvp: a.mvp ?? 0,
      };
    }) : [];
  const mvpTop = pStats.slice().sort((a, b) => b.rating - a.rating || b.mvp - a.mvp).slice(0, 6);
  const topKda = pStats.slice().sort((a, b) => b.kda - a.kda)[0];
  const topKpg = pStats.slice().sort((a, b) => b.kpg - a.kpg)[0];
  const topDpm = pStats.slice().sort((a, b) => b.dpm - a.dpm)[0];

  // Top picked champions in this league
  const cCounts = {};
  for (const g of W.games ?? []) {
    if (g.comp !== compKey && (!po || g.comp !== po.key)) continue;
    for (const side of [0, 1]) {
      const won = (side === 0 ? g.blue : g.red) === g.winner;
      for (const id of g.picks?.[side] ?? []) {
        const e = (cCounts[id] ??= { id, gp: 0, w: 0 });
        e.gp++; if (won) e.w++;
      }
    }
  }
  const topChamps = Object.values(cCounts).sort((a, b) => b.gp - a.gp || b.w - a.w).slice(0, 4);

  // League news (prefer stories mentioning clubs in this league/region, fallback to recent news)
  const newsAll = (W.inbox ?? []).filter(m => m.cat === 'news');
  const regNews = newsAll.filter(m =>
    (m.data?.clubs ?? []).some(id => leagueTeamIds.has(id)) ||
    m.title.includes(REGION_INFO[u.region].league) ||
    m.title.includes(u.name)
  );
  const newsList = (regNews.length ? regNews : newsAll).slice(0, 7);

  // Compact Playoff Bracket card (only when playoffs exist)
  const poCard = po ? card(
    `${esc(po.name)}`,
    po.done ? `Champion: <b class="gold">${esc(team(W, po.champion)?.name ?? '')}</b> · <a href="#/competitions/bracket">Full bracket ▸</a>` : `<span class="gold">Playoffs live</span> · <a href="#/competitions/bracket">Full bracket ▸</a>`,
    `<div class="lg-body"><div class="lg-po-grid">${po.matches.map(m => {
      const s = m.sid && W.series[m.sid];
      const aT = s ? team(W, s.a) : null, bT = s ? team(W, s.b) : null;
      const mine = s && (s.a === u.id || s.b === u.id);
      const href = s?.games?.length ? `#/report/${s.games.at(-1)}` : '#/competitions/bracket';
      return `<a class="lg-po-m ${mine ? 'mine' : ''}" href="${href}">
        <div class="row between small dim"><span>${esc(m.label)}</span><span>${s?.winner ? 'Final' : s ? fmtDate(W.year, s.day) : `Bo${m.bo}`}</span></div>
        <div class="row between small"><span class="tm ${s?.winner === s?.a ? 'good' : ''}">${aT ? `${crest(aT, 14)} <b>${esc(aT.tag)}</b>` : '<span class="dim">TBD</span>'}</span><b class="num">${s ? s.wins[s.a] : '–'}</b></div>
        <div class="row between small"><span class="tm ${s?.winner === s?.b ? 'good' : ''}">${bT ? `${crest(bT, 14)} <b>${esc(bT.tag)}</b>` : '<span class="dim">TBD</span>'}</span><b class="num">${s ? s.wins[s.b] : '–'}</b></div>
      </a>`;
    }).join('')}</div></div>`
  ) : '';

  const seriesRow = s => {
    const aT = team(W, s.a), bT = team(W, s.b), mine = s.a === u.id || s.b === u.id;
    const score = s.winner ? `<b class="num">${s.wins[s.a]}–${s.wins[s.b]}</b>` : `<span class="dim small">Bo${s.bestOf}</span>`;
    const link = s.games?.length ? `<a class="small" href="#/report/${s.games.at(-1)}">▸</a>` : '';
    return `<tr class="${mine ? 'me' : ''}">
      <td class="dim small">${fmtDate(W.year, s.day)}</td>
      <td class="${s.winner === s.a ? 'good' : ''}">${aT ? `<span class="tm">${crest(aT, 15)} <b>${esc(aT.tag)}</b></span>` : '?'}</td>
      <td class="n">${score}</td>
      <td class="${s.winner === s.b ? 'good' : ''}">${bT ? `<span class="tm">${crest(bT, 15)} <b>${esc(bT.tag)}</b></span>` : '?'}</td>
      <td class="n">${link}</td>
    </tr>`;
  };

  el.innerHTML = `<div class="lg-dash">
    <div class="lg-head">
      <div class="row" style="gap:10px;align-items:center">
        ${crest(u, 28)}
        <div>
          <h2 class="disp lg">${esc(tierName(u.region, u.tier))} · ${sp === 'spring' ? 'Spring' : 'Summer'} ${W.year}</h2>
          <span class="small dim">${myRow ? `Standing <b>#${myRank}/${n}</b> (${myRow.w}-${myRow.l}) · Target: <b>${esc(u.target)}</b>` : `Target: <b>${esc(u.target)}</b>`}${po ? ` · <b class="gold">${po.done ? 'Playoffs complete' : 'Playoffs active'}</b>` : c ? ` · ${playedReg}/${totalRegSeries} series played` : ''}</span>
        </div>
      </div>
      <div class="row" style="gap:10px;align-items:center">
        <span class="legend small"><i class="po"></i>Playoffs <i class="up"></i>Promo <i class="playin"></i>Play-in <i class="down"></i>Rel</span>
        ${splitPick()}
      </div>
    </div>

    <div class="lg-grid">
      <div class="lg-col">
        ${card('Standings', c ? (c.done ? 'Final' : `${playedReg}/${totalRegSeries} series`) : 'Not started', c ? `<div class="lg-body"><table><thead><tr><th>#</th><th>Team</th><th class="n">W-L</th><th class="n">Games</th><th class="n">K-D</th></tr></thead><tbody>${rows.map((x, i) => `<tr class="${x.id === u.id ? 'me' : ''} ${mark(i)}"><td class="num dim">${i + 1}</td><td>${tLink(team(W, x.id))}</td><td class="n num"><b>${x.w}-${x.l}</b></td><td class="n num dim">${x.gw}-${x.gl}</td><td class="n num ${x.k - x.d > 0 ? 'good' : x.k - x.d < 0 ? 'bad' : 'dim'}">${x.k - x.d >= 0 ? '+' : ''}${x.k - x.d}</td></tr>`).join('')}</tbody></table></div>` : `<div class="lg-body">${empty('Split not started', `The ${sp} split hasn't begun yet.`)}</div>`)}
      </div>

      <div class="lg-col">
        ${poCard}
        ${card('Recent & upcoming series', `<a href="#/competitions/schedule">Schedule ▸</a>`, `<div class="lg-body">
          ${upcomingSeries.length ? `<h4 class="caps dim lg-h4">Upcoming</h4><table><tbody>${upcomingSeries.slice(0, po ? 4 : 6).map(seriesRow).join('')}</tbody></table>` : ''}
          ${playedSeries.length ? `<h4 class="caps dim lg-h4 ${upcomingSeries.length ? 'mt' : ''}">Latest results</h4><table><tbody>${playedSeries.slice(0, po ? 5 : 8).map(seriesRow).join('')}</tbody></table>` : (!upcomingSeries.length ? empty('No series yet') : '')}
        </div>`)}
      </div>

      <div class="lg-col">
        ${card('League leaders', `<a href="#/stats/players">All stats ▸</a>`, `<div class="lg-body">
          ${mvpTop.length ? `<table><thead><tr><th>#</th><th>Player</th><th class="n">KDA</th><th class="n">Rtg</th><th class="n">MVP</th></tr></thead><tbody>${mvpTop.map((x, i) => `<tr class="${x.t?.id === u.id ? 'me' : ''}"><td class="num dim">${i + 1}</td><td><span class="tm">${sprite(x.p.id, x.t?.color, 20)} ${pLink(x.p)} <span class="dim small">${esc(x.t?.tag ?? '')}</span></span></td><td class="n num dim">${x.kda.toFixed(1)}</td><td class="n num"><b>${x.rating.toFixed(1)}</b></td><td class="n num gold">${x.mvp || '–'}</td></tr>`).join('')}</tbody></table>
          <div class="lg-stat-strip mt">
            ${topKda ? `<div class="kv small"><span>Best KDA</span><b>${pLink(topKda.p)} <span class="num good">${topKda.kda.toFixed(1)}</span></b></div>` : ''}
            ${topKpg ? `<div class="kv small"><span>Kills / game</span><b>${pLink(topKpg.p)} <span class="num">${topKpg.kpg.toFixed(1)}</span></b></div>` : ''}
            ${topDpm ? `<div class="kv small"><span>DMG / min</span><b>${pLink(topDpm.p)} <span class="num">${topDpm.dpm}</span></b></div>` : ''}
          </div>` : '<span class="dim small">Play matches to populate league leaders.</span>'}
          ${topChamps.length ? `<div class="lg-champs mt"><span class="caps dim">Most picked</span><div class="row wrap" style="gap:6px;margin-top:4px">${topChamps.map(ch => `<span class="lg-ch">${champSprite(ch.id, 18)} <b>${esc(CHAMPS[ch.id]?.name ?? ch.id)}</b> <span class="dim num small">${ch.gp}g · ${Math.round((ch.w / ch.gp) * 100)}%</span></span>`).join('')}</div></div>` : ''}
        </div>`)}

        ${card('League news', `<a href="#/inbox">Inbox ▸</a>`, `<div class="lg-body">${newsList.length ? `<div class="lg-news">${newsList.map(m => `<a class="lg-news-item" href="#/inbox"><div class="row between small"><b class="lg-ntitle">${esc(m.title)}</b><span class="dim">${fmtDate(m.year, m.day)}</span></div><div class="dim small lg-nbody">${esc(m.body)}</div></a>`).join('')}</div>` : '<span class="dim small">No league headlines yet.</span>'}</div>`)}
      </div>
    </div>
  </div>`;
}

// ---------- World league pyramid (19) ----------
function world(el, W, u) {
  const r = REGIONS.indexOf(ui.region);
  const tbl = tier => {
    const c = W.comps[`${W.year}-${ui.split}-${r}-${tier}`];
    if (!c) return card(esc(tierName(ui.region, tier)), '', `<div class="pad-s">${empty('Not started', `The ${ui.split} split hasn't begun.`)}</div>`);
    const rows = sortedTable(c.table), n = rows.length;
    const mark = i => tier === 0 ? (i < 6 ? 'po' : i === n - 1 ? 'down' : i === n - 2 ? 'playin' : '') : tier === 1 ? (i === 0 ? 'up' : i === 1 ? 'playin' : i === n - 1 ? 'down' : '') : (i === 0 ? 'up' : '');
    return card(esc(tierName(ui.region, tier)), c.done ? 'Final' : `${Object.values(W.series).filter(s => s.comp === c.key && s.winner).length} of ${(n * (n - 1))} played`, `<table><thead><tr><th>#</th><th>Team</th><th class="n">W-L</th><th class="n">Games</th><th class="n">K-D</th></tr></thead><tbody>${rows.map((x, i) => `<tr class="${x.id === u.id ? 'me' : ''} ${mark(i)}"><td>${i + 1}</td><td>${tLink(team(W, x.id))}</td><td class="n">${x.w}-${x.l}</td><td class="n">${x.gw}-${x.gl}</td><td class="n">${x.k - x.d >= 0 ? '+' : ''}${x.k - x.d}</td></tr>`).join('')}</tbody></table>`);
  };
  el.innerHTML = `<div class="pad"><div class="filters">${regionPick()}${splitPick()}<span class="sp"></span><span class="legend"><i class="po"></i>Playoffs <i class="up"></i>Promotion <i class="playin"></i>Play-in <i class="down"></i>Relegation</span></div>
    <div class="g3">${[0, 1, 2].map(tbl).join('')}</div><p class="dim small mt">Promotion and relegation use the Summer tables: ${esc(REGION_INFO[ui.region].league)} last ↔ ${esc(REGION_INFO[ui.region].tiers[1])} first, ${esc(REGION_INFO[ui.region].league)} 2nd-last v ${esc(REGION_INFO[ui.region].tiers[1])} 2nd in a Bo5 play-in, ${esc(REGION_INFO[ui.region].tiers[1])} last ↔ ${esc(REGION_INFO[ui.region].tiers[2])} first.</p></div>`;
}

// ---------- Bracket (06) ----------
// Positioned match cards with elbow connectors (winners' paths). Double elimination uses the design's fixed layout;
// single-elimination knockouts lay out as a tree (leaves evenly spaced, each match centred on its feeders).
const BW = 220, BH = 60, PITCH = 252;
const DOUBLE_LAYOUT = {
  sections: [{ title: 'Upper bracket', y: 0, cols: ['Round 1', 'Semifinals', 'Upper final'] }, { title: 'Lower bracket', y: 330, cols: ['Round 1', 'Round 2', 'Round 3', 'Lower final'] }],
  pos: { M2: [0, 108], M1: [0, 248], M3: [1, 78], M4: [1, 218], M6: [2, 148], M5: [0, 420], M7: [1, 420], M8: [2, 480], M9: [3, 480], GF: [4, 236] },
  height: 560,
};
function treeLayout(c) {
  const labels = [...new Set(c.matches.map(m => m.label))], pos = {};
  const col = m => labels.indexOf(m.label);
  c.matches.filter(m => col(m) === 0).forEach((m, i) => { pos[m.id] = [0, 64 + i * 110]; });
  for (let k = 1; k < labels.length; k++) for (const m of c.matches.filter(x => col(x) === k)) {
    const ys = [m.a, m.b].map(src => pos[src.slice(2)]?.[1]).filter(y => y != null);
    pos[m.id] = [k, ys.length ? ys.reduce((a, b) => a + b, 0) / ys.length : 64];
  }
  const h = Math.max(...Object.values(pos).map(p => p[1])) + BH + 20;
  return { sections: [{ title: c.kind === 'intl' ? 'Knockouts' : 'Bracket', y: 0, cols: labels }], pos, height: h };
}
function bracketView(W, c, u, L) {
  const P = L.pos, mm = id => c.matches.find(m => m.id === id);
  const teamsOf = m => { const s = m?.sid && W.series[m.sid]; return s ? [s.a, s.b] : [null, null]; };
  const tagOf = id => team(W, id)?.tag;
  const holder = (src, target) => {
    if (src[0] === 'S') return `Seed ${src.slice(1)}`;
    const m = mm(src.slice(2)), ts = teamsOf(m).map(tagOf), wl = src[0] === 'W' ? 'Winner' : 'Loser';
    if (ts[0] && ts[1]) return `${wl} of ${ts[0]} / ${ts[1]}`;
    if (src[0] === 'W' && P[m.id] && P[target.id] && P[m.id][0] === P[target.id][0] - 1 && target.id !== 'GF') return 'Winner above';
    return `${m?.label ?? src.slice(2)} ${wl.toLowerCase()}`;
  };
  const resolved = src => { if (src[0] === 'S') return c.seeds[+src.slice(1) - 1] ?? null; const s = mm(src.slice(2))?.sid && W.series[mm(src.slice(2)).sid]; return s?.winner ? (src[0] === 'W' ? s.winner : (s.winner === s.a ? s.b : s.a)) : null; };
  const box = m => {
    const [cx, y] = P[m.id], x = cx * PITCH, s = m.sid && W.series[m.sid];
    const ids = s ? [s.a, s.b] : [resolved(m.a), resolved(m.b)];
    const live = s && !s.winner && s.games.length, mine = ids.includes(u.id);
    const lab = `${m.id === 'GF' ? 'Grand final · ' : m.id === 'F' ? 'Final · ' : ''}${s?.winner ? 'Final' : live ? `Live · Game ${s.games.length + 1}` : fmtDate(W.year, s?.day ?? m.day, { weekday: 'short', day: 'numeric', month: 'short' })} · Bo${m.bo}`;
    const row = (src, id) => { const t = id && team(W, id), seed = id ? c.seeds.indexOf(id) + 1 : 0, won = s?.winner === id, lost = s?.winner && !won;
      return `<div class="bx-row ${won ? 'win' : ''} ${lost ? 'lost' : ''}"><span class="num dim">${seed || ''}</span>${t ? crest(t, 16) : '<span class="crest-ph"></span>'}<span class="bx-name">${t ? esc(t.name) : `<span class="dim">${esc(holder(src, m))}</span>`}</span><b class="num">${s ? s.wins[id] : ''}</b></div>`; };
    const inner = `<span class="bx-lab ${live ? 'gold' : ''}">${lab}</span><div class="bx ${mine ? 'mine' : ''} ${live ? 'live' : ''}">${row(m.a, ids[0])}${row(m.b, ids[1])}</div>`;
    return `<${s?.games.length ? `a href="#/report/${s.games.at(-1)}"` : 'div'} class="bx-wrap" style="left:${x}px;top:${y}px">${inner}</${s?.games.length ? 'a' : 'div'}>`;
  };
  const lines = c.matches.flatMap(m => [m.a, m.b].map((src, slot) => {
    if (src[0] !== 'W' || !P[src.slice(2)] || !P[m.id]) return '';
    const [sc, sy] = P[src.slice(2)], [tc, ty] = P[m.id];
    const x1 = sc * PITCH + BW, y1 = sy + BH / 2, x2 = tc * PITCH, y2 = ty + (slot ? BH * 0.75 : BH / 4), mx = x2 - 16;
    const gold = resolved(src) === u.id || (resolved(src) == null && teamsOf(mm(src.slice(2))).includes(u.id));
    return `<path d="M${x1} ${y1} H${mx} V${y2} H${x2}" class="${gold ? 'gold-line' : ''}"/>`;
  })).join('');
  const width = Math.max(...Object.values(P).map(p => p[0])) * PITCH + BW;
  const heads = L.sections.map(sec => `<div class="bx-sec" style="top:${sec.y}px"><h3>${esc(sec.title)}</h3></div>${sec.cols.map((l, i) => `<span class="bx-col caps dim" style="left:${i * PITCH}px;top:${sec.y + 34}px">${esc(l)}</span>`).join('')}`).join('');
  return `<div class="bx-scroll"><div class="bx-canvas" style="width:${width}px;height:${L.height}px">${heads}<svg class="bx-lines" width="${width}" height="${L.height}">${lines}</svg>${c.matches.filter(m => P[m.id]).map(box).join('')}</div></div>`;
}
function bracket(el, W, u) {
  const r = REGIONS.indexOf(ui.region), c = W.comps[`${W.year}-${ui.split}-po-${r}`];
  el.innerHTML = `<div class="pad"><div class="filters">${regionPick()}${splitPick()}<span class="sp"></span><span class="dim">${c ? `${esc(c.name)} · double elimination${c.done ? ` · champion <b>${esc(team(W, c.champion).name)}</b>` : ''}` : ''}</span></div>
    ${c ? bracketView(W, c, u, DOUBLE_LAYOUT) : card('Playoffs', '', `<div class="pad">${empty('Playoffs not set yet', 'The top six of the regular season enter a double-elimination bracket after week 9.')}</div>`)}</div>`;
}

// ---------- International (20) ----------
function international(el, W, u) {
  ui.event ??= W.comps[`${W.year}-convergence`] ? 'convergence' : 'vernal';
  const c = W.comps[`${W.year}-${ui.event}`];
  const info = ui.event === 'vernal' ? 'May · 10 clubs (spring champion and runner-up from each region) · 2 groups of 5 (Bo1) · Bo5 semifinals and final'
    : `October · 15 clubs (${REGIONS.map(r => `${REGION_INFO[r].tag} ${QUOTA[r]}`).join(', ')}) · 3 groups of 5 (Bo1) · top 8 to Bo5 knockouts`;
  el.innerHTML = `<div class="pad"><div class="filters">${seg('event', [['vernal', EVENTS.vernal], ['convergence', EVENTS.convergence]], ui.event)}<span class="dim">${info}</span></div>
    ${!c ? card(EVENTS[ui.event], '', `<div class="pad">${empty('Not started yet', ui.event === 'vernal' ? 'Qualification follows the spring playoffs. The event starts on 6 May.' : 'Qualification follows the summer playoffs. The event starts on 1 October.')}</div>`)
    : `<div class="g3">${c.groups.map(g => card(g.name, '', `<table><thead><tr><th>Team</th><th class="n">W-L</th><th class="n">K-D</th></tr></thead><tbody>${sortedTable(g.table).map(x => `<tr class="${x.id === u.id ? 'me' : ''}"><td>${tLink(team(W, x.id))} <span class="dim small">${esc(REGION_INFO[team(W, x.id).region]?.tag ?? '')}</span></td><td class="n">${x.w}-${x.l}</td><td class="n">${x.k - x.d}</td></tr>`).join('')}</tbody></table>`)).join('')}</div>
      ${c.matches ? `<div class="mt">${bracketView(W, c, u, treeLayout(c))}</div>` : `<p class="dim mt">Knockouts start when the group stage ends.</p>`}`}</div>`;
  on(el, '[data-event]', 'click', b => { ui.event = b.dataset.event; rr(); });
}

// ---------- Lanebound World Cup ----------
function wcPlayerStat(p, year) {
  const a = p?.stats?.[`${year}-wc`], b = p?.stats?.[`${year}-wc-pi`];
  if (!a && !b) return null;
  const gp = (a?.gp ?? 0) + (b?.gp ?? 0);
  if (!gp) return null;
  const k = (a?.k ?? 0) + (b?.k ?? 0);
  const d = (a?.d ?? 0) + (b?.d ?? 0);
  const ast = (a?.a ?? 0) + (b?.a ?? 0);
  const rating = (a?.rating ?? 0) + (b?.rating ?? 0);
  const mvp = (a?.mvp ?? 0) + (b?.mvp ?? 0);
  return { gp, kda: (k + ast) / Math.max(1, d), rating: rating / gp, mvp };
}

function openNationModal(W, ed, year, country, u, rankByCountry) {
  const n = ed?.nations?.[country] ?? null;
  const rk = rankByCountry.get(country);
  const flag = n?.flag ?? flagOf(country);
  const tag = n?.tag ?? iso3Of(country);
  const macro = n?.macroRegion ?? macroRegionOf(country);
  const color = n?.color ?? nationColor(country);
  const coach = n?.coachId ? W.coaches?.[n.coachId] : (n?.staff?.head ?? (ed?.coaches?.[country] ? W.coaches?.[ed.coaches[country]] : null));
  const clubOf = p => (p.teamId ? team(W, p.teamId) : null);

  let rowsHtml = '';
  if (n) {
    const starterRows = n.starters.map((pid, idx) => {
      const p = W.players[pid];
      if (!p) return '';
      const cl = clubOf(p), st = wcPlayerStat(p, year), role = ROLES[idx] ?? p.role;
      return `<tr class="${u && p.teamId === u.id ? 'me' : ''}">
        <td class="dim small">${ROLE_SHORT[role] ?? role}</td>
        <td><span class="tm">${sprite(p.id, color, 22)} ${pLink(p)}</span></td>
        <td>${cl ? tLink(cl) : '<span class="dim small">Free Agent</span>'}</td>
        <td class="n num">${p.age}</td>
        <td class="n num"><b>${overall(p, role)}</b></td>
        <td class="n num dim">${st ? st.gp : '–'}</td>
        <td class="n num">${st ? st.kda.toFixed(1) : '–'}</td>
        <td class="n num"><b>${st ? st.rating.toFixed(1) : '–'}</b></td>
      </tr>`;
    }).join('');
    const subRows = (n.subs ?? []).map(pid => {
      const p = W.players[pid];
      if (!p) return '';
      const cl = clubOf(p), st = wcPlayerStat(p, year);
      return `<tr class="${u && p.teamId === u.id ? 'me' : ''}">
        <td class="dim small">${ROLE_SHORT[p.role] ?? p.role}</td>
        <td><span class="tm">${sprite(p.id, color, 22)} ${pLink(p)}</span></td>
        <td>${cl ? tLink(cl) : '<span class="dim small">Free Agent</span>'}</td>
        <td class="n num">${p.age}</td>
        <td class="n num"><b>${overall(p)}</b></td>
        <td class="n num dim">${st ? st.gp : '–'}</td>
        <td class="n num">${st ? st.kda.toFixed(1) : '–'}</td>
        <td class="n num"><b>${st ? st.rating.toFixed(1) : '–'}</b></td>
      </tr>`;
    }).join('');
    rowsHtml = `<table>
      <thead><tr><th>Role</th><th>Player</th><th>Club</th><th class="n">Age</th><th class="n">OVR</th><th class="n">GP</th><th class="n">KDA</th><th class="n">Rtg</th></tr></thead>
      <tbody>
        <tr class="group"><td colspan="8">Starting five</td></tr>
        ${starterRows}
        <tr class="group"><td colspan="8">Substitutes</td></tr>
        ${subRows || '<tr><td colspan="8" class="dim small">No substitutes selected.</td></tr>'}
      </tbody>
    </table>`;
  } else {
    const pool = Object.values(W.players ?? {})
      .filter(p => p && !p.retired && !isUnavailable(p) && nationalityOf(p) === country)
      .sort((a, b) => overall(b) - overall(a))
      .slice(0, 10);
    rowsHtml = `<p class="dim small" style="margin:0 0 8px">Projected national pool · official 7-player squad is announced on 25 Nov.</p>
      <table>
        <thead><tr><th>Role</th><th>Player</th><th>Club</th><th class="n">Age</th><th class="n">OVR</th></tr></thead>
        <tbody>${pool.map(p => {
          const cl = clubOf(p);
          return `<tr class="${u && p.teamId === u.id ? 'me' : ''}">
            <td class="dim small">${ROLE_SHORT[p.role] ?? p.role}</td>
            <td><span class="tm">${sprite(p.id, color, 22)} ${pLink(p)}</span></td>
            <td>${cl ? tLink(cl) : '<span class="dim small">Free Agent</span>'}</td>
            <td class="n num">${p.age}</td>
            <td class="n num"><b>${overall(p)}</b></td>
          </tr>`;
        }).join('') || '<tr><td colspan="5" class="dim small">No eligible players found.</td></tr>'}</tbody>
      </table>`;
  }

  modal(`<div class="ch">
      <div class="row" style="gap:8px;align-items:center">
        <span class="wc-flag-lg">${flag}</span>
        <div>
          <h3 style="margin:0">${esc(country)} <span class="dim small">(${esc(tag)})</span></h3>
          <span class="small dim">${esc(macro)} · World Rank <b>#${rk?.rank ?? '—'}</b>${rk ? ` · Strength ${rk.strength.toFixed(1)} · 3Y Pts ${rk.points}` : ''}</span>
        </div>
      </div>
      <span class="pill">${year} World Cup</span>
    </div>
    <div class="mbody">
      <div class="wc-coach-bar">
        <span class="caps dim">National Head Coach</span>
        ${coach ? `<b>${cLink(coach)}</b> <span class="dim small">${esc(styleLine(coach))}</span>` : '<span class="dim small">To be appointed (22 Nov)</span>'}
      </div>
      <div class="mt">${rowsHtml}</div>
    </div>
    <div class="mfoot"><button class="btn btn-primary" data-close>Close</button></div>`, (m, close) => {
    on(m, 'a[href^="#/"]', 'click', () => close());
  }, { wide: true });
}

export function worldcup(el, W, u) {
  const wc = ensureWorldCup(W);
  const edYears = Object.keys(wc.editions).map(Number);
  const years = [...new Set([...edYears, W.year])].sort((a, b) => b - a);
  const year = ui.wcYear && years.includes(ui.wcYear) ? ui.wcYear : years[0];
  const ed = wc.editions[year] ?? null;
  const view = ui.wcView ?? 'tournament';

  const rankings = nationalRankings(W);
  const rankByCountry = new Map(rankings.map(r => [r.country, r]));
  const field = selectWorldCupField(W);
  const userClubPids = new Set(u ? allPlayers(W, u).map(p => p.id) : []);

  const nationById = id => {
    if (!id) return null;
    if (ed?.nations) {
      for (const n of Object.values(ed.nations)) if (n.id === id) return n;
    }
    return team(W, id);
  };
  const nationHasUser = country => {
    const n = ed?.nations?.[country];
    return !!(n && (n.players ?? []).some(pid => userClubPids.has(pid)));
  };
  const nationBtn = (country, { showTag = false, compact = false } = {}) => {
    const hasU = nationHasUser(country);
    const flag = flagOf(country);
    const label = compact ? iso3Of(country) : country;
    return `<button type="button" class="wc-nlink" data-wcnation="${esc(country)}" title="View ${esc(country)} squad">${flag} <span>${esc(label)}</span>${showTag && !compact ? ` <span class="dim small">${esc(iso3Of(country))}</span>` : ''}${hasU ? '<span class="wc-udot" title="Includes your club\'s player"></span>' : ''}</button>`;
  };

  let statusText = 'Scheduled Nov 22', statusCls = '';
  if (ed) {
    if (ed.phase === 'done' && ed.champion) {
      statusText = `Champion: ${flagOf(ed.champion)} ${ed.champion}${ed.mvpName ? ` · MVP: ${ed.mvpName}` : ''}`;
      statusCls = 'hi';
    } else if (ed.phase === 'knockouts') statusText = 'Knockouts';
    else if (ed.phase === 'groups') statusText = 'Group Stage';
    else if (ed.phase === 'playin') statusText = 'Play-In';
    else if (ed.phase === 'coaches') statusText = 'Coaches appointed';
    else statusText = 'Active';
  }

  let bodyHtml = '';

  if (view === 'medals') {
    const medalRows = Object.entries(wc.medals ?? {})
      .map(([country, m]) => ({ country, ...m }))
      .sort((a, b) => b.gold - a.gold || b.silver - a.silver || b.semi - a.semi || b.apps - a.apps || a.country.localeCompare(b.country));

    const autoSet = new Set(ed && year === W.year ? ed.autoQualified : field.autoQualified.map(n => n.country));
    const piSet = new Set(ed && year === W.year ? ed.playIn : field.playIn.map(n => n.country));
    const defChamp = ed && year === W.year ? ed.defendingChampion : field.defendingChampion;

    bodyHtml = `<div class="wc-grid wc-grid-medals">
      <div class="wc-col">
        ${card('All-time World Cup medals', `${medalRows.length} nations`, medalRows.length
          ? `<div class="wc-body"><table><thead><tr><th>#</th><th>Nation</th><th class="n">🥇</th><th class="n">🥈</th><th class="n">🥉</th><th class="n">Apps</th></tr></thead><tbody>
            ${medalRows.map((m, i) => `<tr>
              <td class="num dim">${i + 1}</td>
              <td>${nationBtn(m.country, { showTag: true })}</td>
              <td class="n num gold"><b>${m.gold || '–'}</b></td>
              <td class="n num">${m.silver || '–'}</td>
              <td class="n num dim">${m.semi || '–'}</td>
              <td class="n num dim">${m.apps}</td>
            </tr>`).join('')}
          </tbody></table></div>`
          : `<div class="wc-body">${empty('No medals awarded yet', 'The Lanebound World Cup concludes each December. Gold, silver, and semifinal medals will be tracked here.')}</div>`)}
      </div>
      <div class="wc-col">
        ${card('Live national world rankings', `${rankings.length} eligible nations · Top 12 Auto + 8 Play-In`, `<div class="wc-body"><table>
          <thead><tr><th>#</th><th>Nation</th><th>Region</th><th class="n">STR</th><th class="n">3Y Pts</th><th class="n">Score</th><th class="n">Status</th></tr></thead>
          <tbody>${rankings.map(r => {
            const stBadge = r.country === defChamp
              ? '<span class="tag gold">Def. Champ</span>'
              : autoSet.has(r.country)
                ? '<span class="tag good">Auto-Q</span>'
                : piSet.has(r.country)
                  ? '<span class="tag blue">Play-In</span>'
                  : '<span class="dim small">—</span>';
            return `<tr>
              <td class="num dim">${r.rank}</td>
              <td>${nationBtn(r.country, { showTag: true })}</td>
              <td class="small dim">${esc(r.macroRegion)}</td>
              <td class="n num">${r.strength.toFixed(1)}</td>
              <td class="n num dim">${r.points}</td>
              <td class="n num"><b>${r.score.toFixed(1)}</b></td>
              <td class="n">${stBadge}</td>
            </tr>`;
          }).join('')}</tbody>
        </table></div>`)}
      </div>
    </div>`;
  } else if (!ed) {
    // Pre-tournament preview
    bodyHtml = `<div class="wc-grid wc-grid-pre">
      <div class="wc-col">
        ${card(`${year} World Cup schedule &amp; format`, 'Nov 22 – Dec 16', `<div class="wc-body">
          <div class="wc-sched">
            <div class="wc-sched-row"><span class="pill">Nov 22</span><div><b>National Head Coaches Appointed</b><div class="dim small">Federations select top regional coaches to lead the 20 participating nations.</div></div></div>
            <div class="wc-sched-row"><span class="pill">Nov 25</span><div><b>National Squads Announced</b><div class="dim small">Each coach picks 5 starters + 2 subs tailored to their tactical style.</div></div></div>
            <div class="wc-sched-row"><span class="pill">Nov 27–28</span><div><b>Play-In Qualifiers (4 × Bo3)</b><div class="dim small">8 contenders (#13–#20) battle for the final 4 Group Stage berths.</div></div></div>
            <div class="wc-sched-row"><span class="pill">Dec 1–5</span><div><b>Group Stage (16 Nations · Bo1)</b><div class="dim small">4 groups of 4. Top 2 in each group advance to the Knockouts.</div></div></div>
            <div class="wc-sched-row"><span class="pill hi">Dec 8–16</span><div><b>Knockouts &amp; Grand Final (Bo5)</b><div class="dim small">Quarterfinals (Dec 8–9) → Semifinals (Dec 12–13) → Grand Final (Dec 16).</div></div></div>
          </div>
          <p class="dim small mt" style="margin-bottom:0">Regional auto-quotas: <b>APAC 5 · EMEA 4 · AMERICAS 3</b>${field.defendingChampion ? ` · Defending champion: <b>${flagOf(field.defendingChampion)} ${esc(field.defendingChampion)}</b>` : ''}.</p>
        </div>`)}
        ${card('Projected Play-In contenders', '8 nations · 4 × Bo3', `<div class="wc-body"><div class="wc-pi-grid">
          ${field.pairings.map(([a, b], i) => `<div class="wc-pi-box">
            <div class="row between small dim"><span>Play-In ${i + 1}</span><span>Bo3 · Nov ${i < 2 ? '27' : '28'}</span></div>
            <div class="row between small">${nationBtn(a.country)}<span class="num dim">#${a.rank}</span></div>
            <div class="row between small">${nationBtn(b.country)}<span class="num dim">#${b.rank}</span></div>
          </div>`).join('')}
        </div></div>`)}
      </div>
      <div class="wc-col">
        ${card('Projected top 12 auto-qualifiers', 'Live national rankings', `<div class="wc-body"><table>
          <thead><tr><th>#</th><th>Nation</th><th>Region</th><th class="n">STR</th><th class="n">3Y Pts</th><th class="n">Score</th></tr></thead>
          <tbody>${field.autoQualified.map((n, i) => `<tr>
            <td class="num dim">${i + 1}</td>
            <td>${nationBtn(n.country, { showTag: true })}${n.country === field.defendingChampion ? ' <span class="tag gold">Def</span>' : ''}</td>
            <td class="small dim">${esc(n.macroRegion)}</td>
            <td class="n num">${n.strength.toFixed(1)}</td>
            <td class="n num dim">${n.points}</td>
            <td class="n num"><b>${n.score.toFixed(1)}</b></td>
          </tr>`).join('')}</tbody>
        </table></div>`)}
      </div>
    </div>`;
  } else {
    // Active or completed edition
    const piComp = ed.playInComp ? W.comps[ed.playInComp] : null;
    const comp = ed.comp ? W.comps[ed.comp] : null;

    // Play-In strip
    const piStrip = piComp?.matches?.length ? card(
      'Play-In qualifiers',
      piComp.done ? 'Complete · 4 nations advanced' : '4 × Bo3 · Nov 27–28',
      `<div class="wc-pi-strip">${piComp.matches.map(m => {
        const s = m.sid ? W.series[m.sid] : null;
        const aN = nationById(ed, s?.a ?? m.a), bN = nationById(ed, s?.b ?? m.b);
        const rep = s?.games?.length ? `<a class="small" href="#/report/${s.games.at(-1)}">Report ▸</a>` : `<span class="dim small">${s ? fmtDate(year, s.day) : 'Bo3'}</span>`;
        return `<div class="wc-pi-box">
          <div class="row between small dim"><span>${esc(m.label)}</span>${rep}</div>
          <div class="row between small ${s?.winner === aN?.id ? 'good' : ''}">${aN ? nationBtn(aN.country, { compact: true }) : '<span class="dim">TBD</span>'}<b class="num">${s ? (s.wins[aN?.id] ?? 0) : '–'}</b></div>
          <div class="row between small ${s?.winner === bN?.id ? 'good' : ''}">${bN ? nationBtn(bN.country, { compact: true }) : '<span class="dim">TBD</span>'}<b class="num">${s ? (s.wins[bN?.id] ?? 0) : '–'}</b></div>
        </div>`;
      }).join('')}</div>`,
      'wc-pi-card'
    ) : '';

    // Groups (4 × 4) or Qualified Field before groups begin
    const groupsCard = comp?.groups?.length ? card(
      'Group stage',
      comp.matches ? 'Complete · Top 2 advanced' : '4 groups of 4 · Top 2 advance',
      `<div class="wc-body"><div class="wc-groups-grid">${comp.groups.map(g => {
        const rows = sortedTable(g.table);
        return `<div class="wc-grp">
          <div class="wc-grp-head"><b>${esc(g.name)}</b><span class="dim small">W-L / K-D</span></div>
          <table class="wc-grp-tbl"><tbody>${rows.map((x, i) => {
            const n = nationById(ed, x.id);
            const kd = x.k - x.d;
            return `<tr class="${i < 2 ? 'wc-adv' : ''}">
              <td class="num dim" style="width:18px">${i + 1}</td>
              <td>${n ? nationBtn(n.country) : esc(x.id)}</td>
              <td class="n num"><b>${x.w}-${x.l}</b></td>
              <td class="n num small ${kd > 0 ? 'good' : kd < 0 ? 'bad' : 'dim'}">${kd >= 0 ? '+' : ''}${kd}</td>
            </tr>`;
          }).join('')}</tbody></table>
        </div>`;
      }).join('')}</div></div>`
    ) : card(
      'Auto-qualified nations',
      'Group Stage begins Dec 1',
      `<div class="wc-body"><table><thead><tr><th>#</th><th>Nation</th><th>Region</th><th>Head Coach</th></tr></thead><tbody>
        ${(ed.autoQualified ?? []).map((country, i) => {
          const cid = ed.coaches?.[country];
          const coach = cid ? W.coaches?.[cid] : null;
          return `<tr>
            <td class="num dim">${i + 1}</td>
            <td>${nationBtn(country, { showTag: true })}</td>
            <td class="small dim">${esc(macroRegionOf(country))}</td>
            <td class="small">${coach ? cLink(coach) : '<span class="dim">—</span>'}</td>
          </tr>`;
        }).join('')}
      </tbody></table></div>`
    );

    // Knockouts (QF -> SF -> Final) + Champion Hero Banner
    const resolveKo = src => {
      if (!comp || !src) return null;
      if (src[0] === 'S') return comp.seeds?.[+src.slice(1) - 1] ?? null;
      const m = comp.matches?.find(x => x.id === src.slice(2));
      const s = m?.sid ? W.series[m.sid] : null;
      if (!s?.winner) return null;
      return src[0] === 'W' ? s.winner : (s.winner === s.a ? s.b : s.a);
    };
    const koBox = m => {
      const s = m.sid ? W.series[m.sid] : null;
      const aId = s ? s.a : resolveKo(m.a);
      const bId = s ? s.b : resolveKo(m.b);
      const aN = nationById(ed, aId), bN = nationById(ed, bId);
      const rep = s?.games?.length ? `<a class="small" href="#/report/${s.games.at(-1)}">Report ▸</a>` : `<span class="dim small">${s ? fmtDate(year, s.day) : fmtDate(year, m.day)}</span>`;
      const isFinal = m.id === 'F';
      return `<div class="wc-ko-box ${isFinal ? 'wc-ko-final' : ''}">
        <div class="row between small dim"><span>${esc(m.label)}</span>${rep}</div>
        <div class="row between small ${s?.winner && s.winner === aId ? 'good' : s?.winner ? 'dim' : ''}">${aN ? nationBtn(aN.country, { compact: !isFinal }) : '<span class="dim">TBD</span>'}<b class="num">${s ? (s.wins[aId] ?? 0) : '–'}</b></div>
        <div class="row between small ${s?.winner && s.winner === bId ? 'good' : s?.winner ? 'dim' : ''}">${bN ? nationBtn(bN.country, { compact: !isFinal }) : '<span class="dim">TBD</span>'}<b class="num">${s ? (s.wins[bId] ?? 0) : '–'}</b></div>
      </div>`;
    };

    const champBanner = ed.phase === 'done' && ed.champion ? `<div class="wc-champ-hero">
      <div class="row" style="gap:10px;align-items:center">
        <span class="wc-flag-xl">${flagOf(ed.champion)}</span>
        <div>
          <span class="caps gold">${year} Lanebound World Cup Champions</span>
          <div class="wc-champ-title">${nationBtn(ed.champion)}</div>
          <div class="small dim">${ed.runnerUp && comp?.final?.score ? `Defeated ${flagOf(ed.runnerUp)} ${esc(ed.runnerUp)} ${comp.final.score[0]}–${comp.final.score[1]} in the Grand Final` : 'Grand Final Champions'}${ed.mvp && W.players[ed.mvp] ? ` · MVP: ${pLink(W.players[ed.mvp])}` : ed.mvpName ? ` · MVP: <b>${esc(ed.mvpName)}</b>` : ''}</div>
        </div>
      </div>
    </div>` : '';

    const koBody = comp?.matches?.length ? (() => {
      const qfs = comp.matches.filter(m => m.id.startsWith('QF'));
      const sfs = comp.matches.filter(m => m.id.startsWith('SF'));
      const fin = comp.matches.filter(m => m.id === 'F');
      return `${champBanner}<div class="wc-ko-cols">
        <div class="wc-ko-col"><span class="caps dim small">Quarterfinals · Bo5</span>${qfs.map(koBox).join('')}</div>
        <div class="wc-ko-col"><span class="caps dim small">Semifinals · Bo5</span>${sfs.map(koBox).join('')}<span class="caps dim small mt">Grand Final · Bo5</span>${fin.map(koBox).join('')}</div>
      </div>`;
    })() : `${champBanner}${empty('Knockouts not started', 'Top 2 nations from each group advance to the Bo5 Quarterfinals starting Dec 8.')}`;

    const koCard = card('Knockout bracket', comp?.done ? 'Complete' : 'QF → SF → Grand Final (Bo5)', `<div class="wc-body">${koBody}</div>`);

    // Tournament MVP Leaders (top 6 by `${year}-wc` avg rating)
    const wcKey = `${year}-wc`;
    const mvpList = Object.values(W.players ?? {})
      .filter(p => p?.stats?.[wcKey]?.gp >= 1)
      .map(p => {
        const a = p.stats[wcKey];
        const cl = p.teamId ? team(W, p.teamId) : null;
        return {
          p,
          cl,
          nat: nationalityOf(p),
          gp: a.gp,
          kda: (a.k + a.a) / Math.max(1, a.d),
          rating: a.rating / a.gp,
          mvp: a.mvp ?? 0,
        };
      })
      .sort((a, b) => b.rating - a.rating || b.mvp - a.mvp || b.kda - a.kda)
      .slice(0, 6);

    const mvpCard = card(
      'Tournament MVP race',
      mvpList.length ? `Top ${mvpList.length} by rating` : 'Group Stage & Knockouts',
      `<div class="wc-body">${mvpList.length
        ? `<table><thead><tr><th>#</th><th>Player</th><th>Club</th><th class="n">KDA</th><th class="n">Rtg</th><th class="n">MVP</th></tr></thead><tbody>
          ${mvpList.map((x, i) => `<tr class="${u && x.p.teamId === u.id ? 'me' : ''}">
            <td class="num dim">${i + 1}</td>
            <td><span class="tm"><span title="${esc(x.nat)}">${flagOf(x.nat)}</span> ${pLink(x.p)}</span></td>
            <td class="small dim">${esc(x.cl?.tag ?? 'FA')}</td>
            <td class="n num dim">${x.kda.toFixed(1)}</td>
            <td class="n num"><b>${x.rating.toFixed(1)}</b></td>
            <td class="n num gold">${x.mvp || '–'}</td>
          </tr>`).join('')}
        </tbody></table>`
        : '<span class="dim small">MVP race updates once Group Stage matches begin.</span>'}</div>`
    );

    bodyHtml = `<div class="wc-grid">
      <div class="wc-col">${piStrip}${groupsCard}</div>
      <div class="wc-col">${koCard}${mvpCard}</div>
    </div>`;
  }

  el.innerHTML = `<div class="wc-dash">
    <div class="wc-head">
      <div class="row wrap" style="gap:10px;align-items:center">
        <h2 class="disp lg" style="margin:0">🏆 Lanebound World Cup ${year}</h2>
        ${select('wcyear', years.map(y => [y, y]), year)}
        <span class="pill ${statusCls}">${statusText}</span>
      </div>
      <div class="chips">
        <button class="chip ${view === 'tournament' ? 'on' : ''}" data-wcview="tournament">Tournament</button>
        <button class="chip ${view === 'medals' ? 'on' : ''}" data-wcview="medals">Medals &amp; Rankings</button>
      </div>
    </div>
    ${bodyHtml}
  </div>`;

  $('select[data-wcyear]', el)?.addEventListener('change', e => { ui.wcYear = +e.target.value; rr(); });
  on(el, '[data-wcview]', 'click', b => { ui.wcView = b.dataset.wcview; rr(); });
  on(el, '[data-wcnation]', 'click', b => openNationModal(W, ed, year, b.dataset.wcnation, u, rankByCountry));
}

// ---------- Schedule (12) ----------
function schedule(el, W, u) {
  const month = ui.month ?? new Date(Date.UTC(W.year, 0, 1 + W.day)).getUTCMonth();
  const first = dayOfDate(W.year, month, 1), days = dayOfDate(W.year, month + 1, 1) - first, lead = (weekday(W.year, first) + 6) % 7;
  const cells = [];
  for (let i = 0; i < lead; i++) cells.push('<div class="cal-cell off"></div>');
  for (let d = first; d < first + days; d++) {
    const mine = (W.fixtures[d] ?? []).map(id => W.series[id]).filter(s => involvesUser(W, s));
    const evs = (W.events ?? []).filter(e => e.day === d);
    const total = (W.fixtures[d] ?? []).length;
    cells.push(`<div class="cal-cell ${d === W.day ? 'today' : ''} ${d < W.day ? 'past' : ''}"><span class="small dim">${d - first + 1}</span>
      ${mine.map(s => { const opp = team(W, s.a === u.id ? s.b : s.a); return `<a class="cal-match ${s.winner ? (s.winner === u.id ? 'w' : 'l') : ''}" href="${s.games.length ? `#/report/${s.games.at(-1)}` : '#/home'}">vs ${esc(opp.tag)}${s.winner ? ` ${s.wins[u.id]}-${s.wins[opp.id]}` : ` · Bo${s.bestOf}`}</a>`; }).join('')}
      ${evs.map(e => `<span class="cal-ev">${esc(e.label)}</span>`).join('')}${!mine.length && total ? `<span class="dim small">${total} series</span>` : ''}</div>`);
  }
  const upcoming = Object.keys(W.fixtures).map(Number).filter(d => d >= W.day).sort((a, b) => a - b).flatMap(d => W.fixtures[d].map(id => W.series[id]).filter(s => involvesUser(W, s) && !s.winner)).slice(0, 10);
  el.innerHTML = `<div class="pad split-wide">
    ${card(new Date(Date.UTC(W.year, month, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' }), `<button class="btn btn-ghost" id="prev" ${month <= 0 ? 'disabled' : ''}>◂</button><button class="btn btn-ghost" id="next" ${month >= 11 ? 'disabled' : ''}>▸</button>`,
      `<div class="cal"><div class="cal-head">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map(d => `<span class="caps">${d}</span>`).join('')}</div><div class="cal-grid">${cells.join('')}</div></div><p class="dim small pad-s">Weekdays are training days (see Training); weekends restore condition.</p>`)}
    ${card('Your upcoming fixtures', '', upcoming.length ? `<table><tbody>${upcoming.map(s => { const opp = team(W, s.a === u.id ? s.b : s.a); return `<tr><td class="dim">${fmtDate(W.year, s.day)}</td><td>${tLink(opp)}</td><td class="dim small">${esc(W.comps[s.comp].name)} · Bo${s.bestOf}</td></tr>`; }).join('')}</tbody></table>` : `<div class="pad-s">${empty('No fixtures scheduled', 'Playoff and international fixtures appear once you qualify.')}</div>`)}</div>`;
  $('#prev', el).onclick = () => { ui.month = month - 1; rr(); };
  $('#next', el).onclick = () => { ui.month = month + 1; rr(); };
}

// ---------- Awards (07) ----------
// Awards (07): one event at a time — champions, Finals MVP, Season MVP, All-Pro first team, stat leaders.
// Before the final: the MVP race (state-empty-awards). Roll of honour and older honours under their own chip.
const SPLIT_NAME = { spring: 'Spring', summer: 'Summer' };
function awards(el, W, u) {
  const years = [...new Set(Object.values(W.comps).map(c => c.year))].sort((a, b) => b - a);
  const year = ui.awardYear ?? years[0];
  const myR = REGIONS.indexOf(u.region);
  const opts = [...REGIONS.flatMap((r, i) => ['spring', 'summer'].map(sp => [`${sp}-${i}`, `${REGION_INFO[r].tag} ${SPLIT_NAME[sp]}`])), ...Object.entries(EVENTS).map(([k, n]) => [`intl-${k}`, n]), ['honour', 'Roll of honour']];
  const started = k => k === 'honour' || (k.startsWith('intl-') ? Object.values(W.comps).some(c => c.year === year && c.kind === 'intl' && c.event === k.slice(5)) : !!W.comps[`${year}-${k.split('-')[0]}-${k.split('-')[1]}-0`]);
  const pick = ui.award && started(ui.award) ? ui.award : (year === W.year ? `${currentSplit(W)}-${myR}` : `summer-${myR}`);
  const bar = `<div class="filters">${select('ayear', years.map(y => [y, y]), year)}${select('aev', opts.filter(([k]) => started(k)), pick)}</div>`;
  const P = id => W.players[id];
  const tOf = (a, id) => team(W, a?.teams?.[id] ?? P(id)?.teamId);
  const who = (id, a, size = 44) => { const p = P(id), t = tOf(a, id); return p ? `${sprite(p.id, t?.color, size)}` : ''; };
  const plink = id => (P(id) ? `<a href="#/player/${id}">${esc(P(id).name)}</a>` : '—');
  const mini = t => (t ? `<span class="tm small dim">${crest(t, 14)} ${esc(t.name)}</span>` : '');

  if (pick === 'honour') {
    const finals = Object.values(W.comps).filter(c => c.year === year && c.finalsMvp);
    const roy = W.rollover?.year === year ? W.rollover.roy : {};
    el.innerHTML = `<div class="pad">${bar}<div class="g2">${card('Roll of honour', '', `<table><tbody>${W.champions.slice().reverse().slice(0, 40).map(c => `<tr class="${c.teamId === u.id ? 'me' : ''}"><td class="dim">${c.year}</td><td>${esc(c.comp)}</td><td>${tLink(team(W, c.teamId))}</td></tr>`).join('') || '<tr><td class="dim">No champions yet</td></tr>'}</tbody></table>`)}
      <div class="stack">${card(`Finals MVPs ${year}`, '', finals.length ? `<table><tbody>${finals.map(c => `<tr><td>${esc(c.name)}</td><td>${plink(c.finalsMvp)}</td></tr>`).join('')}</tbody></table>` : `<div class="pad-s">${empty('No finals played yet')}</div>`)}
      ${card(`Rookies of the Year ${year}`, '', Object.keys(roy).length ? `<table><tbody>${Object.entries(roy).map(([r, id]) => `<tr><td>${esc(REGION_INFO[r].league)}</td><td>${plink(id)}</td></tr>`).join('')}</tbody></table>` : `<div class="pad-s">${empty('Named at the season review')}</div>`)}</div></div></div>`;
    return wireAwards(el);
  }
  // Resolve the event: league + playoffs for a split, one comp for an international.
  const intl = pick.startsWith('intl-');
  const [sp, ri] = pick.split('-');
  const league = intl ? null : W.comps[`${year}-${sp}-${ri}-0`];
  const cup = intl ? Object.values(W.comps).find(c => c.year === year && c.kind === 'intl' && c.event === pick.slice(5)) : W.comps[`${year}-${sp}-po-${ri}`];
  const a = intl ? cup?.awards : league?.awards;
  const label = intl ? EVENTS[pick.slice(5)] : `${SPLIT_NAME[sp]} Split ${year}`;

  if (!cup?.done) { // state-empty-awards: what's coming + the MVP race
    const src = intl ? cup : league;
    const race = src ? Object.values(W.players).filter(p => p.stats[src.key]?.gp).map(p => ({ p, r: p.stats[src.key].rating / p.stats[src.key].gp, t: team(W, p.stats[src.key].team) })).sort((x, y) => y.r - x.r).slice(0, 8) : [];
    el.innerHTML = `<div class="pad">${bar}<div class="aw-empty">
      <section class="aw-pending"><span class="caps dim">Not announced yet</span><h2 class="disp xl">Awards come after the ${intl ? esc(EVENTS[pick.slice(5)]) : `${SPLIT_NAME[sp].toLowerCase()}`} final</h2>
        <p class="dim">Champions, Finals MVP, ${intl ? 'Event MVP, All-Event team' : 'Season MVP, All-Pro teams'} and stat leaders are revealed when the final ends.</p>
        <div class="aw-ghosts">${['Champions', 'Finals MVP', intl ? 'Event MVP' : 'Season MVP', intl ? 'All-Event' : 'All-Pro'].map(x => `<span>${x}</span>`).join('')}</div></section>
      ${card('MVP race', `Average rating${src ? ` · ${race[0]?.p.stats[src.key].gp ?? 0} games` : ''}`, race.length ? `<table class="aw-race"><tbody>${race.map((x, i) => `<tr class="${x.t?.id === u.id ? 'me' : ''}"><td class="dim num">${i + 1}</td><td><span class="tm">${sprite(x.p.id, x.t?.color, 32)}<span><a href="#/player/${x.p.id}"><b>${esc(x.p.name)}</b></a><br><span class="dim small">${esc(x.t?.name ?? '')}</span></span></span></td><td class="n num">${x.r.toFixed(1)}</td></tr>`).join('')}</tbody></table>` : `<div class="pad-s">${empty('No games played yet')}</div>`)}</div></div>`;
    return wireAwards(el);
  }
  const champ = team(W, cup.champion), opp = cup.final && team(W, cup.final.loser);
  const roster = cup.final?.roster ?? champ.starters;
  const mvpCard = (title, id, why) => card(title, '', id && P(id) ? `<div class="pad-s"><div class="row aw-mvp">${who(id, a, 64)}<div><h2 class="disp xl">${plink(id)}</h2><span class="dim">${P(id).role} · ${esc(tOf(a, id)?.name ?? '')}</span></div></div><p class="small">${esc(why ?? '')}</p></div>` : `<div class="pad-s">${empty('Not awarded')}</div>`);
  const sig = id => a?.sig?.[id] ?? Object.entries(P(id)?.champStats ?? {}).sort((x, y) => y[1].gp - x[1].gp)[0]?.[0];
  const L = a?.leaders ?? {};
  const lead = (k, title, fmt) => { const x = L[k]; return `<div class="aw-lead card">${x ? `${who(x.pid, { teams: { [x.pid]: x.team } }, 40)}<div><span class="caps dim">${title}</span><b>${plink(x.pid)}</b><span class="dim small">${esc(team(W, x.team)?.name ?? '')}</span></div><b class="disp xl">${fmt ? fmt(x.v) : ''}</b>` : `<div><span class="caps dim">${title}</span><span class="dim">—</span></div>`}</div>`; };
  el.innerHTML = `<div class="pad aw">${bar}
    <div class="aw-top">
      <section class="card aw-hero">${crest(champ, 128)}<div><span class="caps gold">${intl ? 'Champions' : `${SPLIT_NAME[sp]} champions`}</span><h1 class="disp xxl">${esc(champ.name)}</h1>
        <span class="dim">${opp ? `Beat ${esc(opp.name)} ${cup.final.score[0]}–${cup.final.score[1]} in the ${intl ? 'final' : 'grand final'}` : esc(cup.name)}</span>
        <div class="row aw-roster">${roster.map(id => (P(id) ? `<a href="#/player/${id}" title="${esc(P(id).name)}">${sprite(id, champ.color, 40)}</a>` : '')).join('')}</div></div></section>
      ${mvpCard('Finals MVP', cup.finalsMvp, cup.finalsWhy)}
      ${mvpCard(intl ? 'Event MVP' : 'Season MVP', a?.mvp, a?.why)}</div>
    ${a ? card(intl ? 'All-Event team' : 'All-Pro first team', 'Best average rating per role · signature champion', `<div class="aw-team">${ROLES.map((r, i) => { const id = a.allPro1[i]; return `<div class="aw-slot">${id ? `${who(id, a)}<div><span class="caps dim">${r}</span><b>${plink(id)}${id === a.mvp ? ' <span class="aw-tag">MVP</span>' : ''}</b>${mini(tOf(a, id))}</div><span class="sp"></span>${sig(id) ? `<span title="${esc(CHAMPS[sig(id)]?.name ?? '')}">${champSprite(sig(id), 36)}</span>` : ''}` : `<span class="caps dim">${r}</span><span class="dim">—</span>`}</div>`; }).join('')}</div>`, 'mt') : ''}
    ${a ? `<div class="aw-leads mt">${lead('kda', 'KDA', v => v.toFixed(1))}${lead('share', 'DMG share', v => `${Math.round(v * 100)}%`)}${lead('objm', 'Point s / min', v => v.toFixed(1))}${lead('pool', 'Champ pool', v => v)}${lead('rookie', 'Rookie', null)}</div>` : ''}</div>`;
  wireAwards(el);
}
function wireAwards(el) {
  $('select[data-ayear]', el).onchange = e => { ui.awardYear = +e.target.value; rr(); };
  $('select[data-aev]', el).onchange = e => { ui.award = e.target.value; rr(); };
}

// ================= Stats centre =================
const PLAYER_COLS = [
  { key: 'name', label: 'Player', fmt: r => `<a href="#/player/${r.id}">${esc(r.name)}</a>` }, { key: 'team', label: 'Team' }, { key: 'role', label: 'Role' },
  { key: 'gp', label: 'GP', n: 1 }, { key: 'winPct', label: 'Win%', n: 1, fmt: r => num(r.winPct, 0) }, { key: 'k', label: 'K', n: 1 }, { key: 'd', label: 'D', n: 1 }, { key: 'a', label: 'A', n: 1 },
  { key: 'kda', label: 'KDA', n: 1, fmt: r => num(r.kda, 2) }, { key: 'dpm', label: 'DMG/m', n: 1, fmt: r => Math.round(r.dpm) },
  { key: 'objm', label: 'Pts s/m', title: 'Seconds on capture points a minute', n: 1, fmt: r => num(r.objm) }, { key: 'rating', label: 'Rating', n: 1, fmt: r => num(r.rating, 2) }, { key: 'mvp', label: 'MVP', n: 1 },
];
const CHAMP_COLS = [
  { key: 'name', label: 'Champion', fmt: r => `<span class="tm">${champSprite(r.id, 22)} ${esc(r.name)}</span>` }, { key: 'cls', label: 'Class' },
  { key: 'picks', label: 'Picks', n: 1 }, { key: 'bans', label: 'Bans', n: 1 }, { key: 'presence', label: 'Presence', n: 1, fmt: r => `${num(r.presence, 0)}%` },
  { key: 'pickPct', label: 'Pick%', n: 1, fmt: r => num(r.pickPct, 0) }, { key: 'banPct', label: 'Ban%', n: 1, fmt: r => num(r.banPct, 0) }, { key: 'winPct', label: 'Win%', n: 1, fmt: r => (r.picks ? num(r.winPct, 1) : '–') }, { key: 'kda', label: 'KDA', n: 1, title: 'From games with player lines: top leagues, internationals and your games', fmt: r => (r.kda == null ? '–' : num(r.kda, 2)) },
];
const CARD_COLS = [
  { key: 'name', label: 'Card', fmt: r => `<b>${esc(r.name)}</b>` },
  { key: 'loads', label: 'Loads', n: 1 }, { key: 'fires', label: 'Fires', n: 1 }, { key: 'expired', label: 'Expired', n: 1 },
  { key: 'fireRate', label: 'Fire rate', n: 1, fmt: r => r.fireRate == null ? '–' : `${num(r.fireRate, 1)}%` },
  { key: 'firedWinPct', label: 'Fired W%', n: 1, title: 'Win rate of loadouts that fired', fmt: r => r.firedWinPct == null ? '–' : `${num(r.firedWinPct, 1)}%` },
  { key: 'expiredWinPct', label: 'Expired W%', n: 1, title: 'Win rate of loadouts that expired without firing', fmt: r => r.expiredWinPct == null ? '–' : `${num(r.expiredWinPct, 1)}%` },
  { key: 'avgSwing', label: 'Avg swing', n: 1, title: 'Average score swing per loadout from card_fire and card_fail events', fmt: r => r.avgSwing == null ? '–' : `${r.avgSwing > 0 ? '+' : ''}${num(r.avgSwing, 2)}` },
];
const TEAM_COLS = [
  { key: 'name', label: 'Team', fmt: r => `<a href="#/team/${r.id}">${esc(r.name)}</a>` }, { key: 'region', label: 'Region' }, { key: 'gp', label: 'GP', n: 1 }, { key: 'winPct', label: 'Win%', n: 1, fmt: r => num(r.winPct, 0) },
  { key: 'kpg', label: 'Kills/g', n: 1, fmt: r => num(r.kpg) }, { key: 'dpg', label: 'Deaths/g', n: 1, fmt: r => num(r.dpg) }, { key: 'cpg', label: 'Caps/g', n: 1, fmt: r => num(r.cpg) },
  { key: 'fbPct', label: 'FB%', n: 1, fmt: r => num(r.fbPct, 0) }, { key: 'len', label: 'Length', n: 1, fmt: r => num(r.len) }, { key: 'spg', label: 'Score/g', n: 1, fmt: r => num(r.spg) }, { key: 'sdpg', label: 'SD/g', n: 1, fmt: r => num(r.sdpg) },
];
const GAME_COLS = [
  { key: 'day', label: 'Date', fmt: r => fmtDate(r.year, r.day) }, { key: 'comp', label: 'Competition' }, { key: 'blue', label: 'Blue' }, { key: 'red', label: 'Red' }, { key: 'winner', label: 'Winner' },
  { key: 'score', label: 'Score' }, { key: 'len', label: 'Length', n: 1, fmt: r => num(r.len) }, { key: 'sd', label: 'Score diff', n: 1 }, { key: 'report', label: '', fmt: r => (r.report ? `<a href="#/report/${r.id}">Report</a>` : '') },
];

const dhui = { opponent: '', split: null };
function datahubView(el, W, u) {
  dhui.split ??= currentSplit(W);
  const data = datahub(W, { year: W.year, split: dhui.split, teamId: u.id, opponentId: dhui.opponent || null });
  const s = data.summary, base = data.baseline;
  const label = data.team ? `${data.team.name} · ${dhui.opponent ? `vs ${team(W, dhui.opponent).name}` : 'all opponents'}` : 'Data Hub';
  const metric = (title, value, samples, baseline) => `<div class="card fin-kpi"><span class="caps dim">${title}</span><b class="disp xl">${samples >= 3 ? value : '–'}</b><span class="small dim">${samples} games${baseline != null ? ` · baseline ${baseline}` : ''}</span></div>`;
  const draftTable = (rows, title) => card(title, rows.length ? `${rows.reduce((n, r) => n + r.picks + r.bans, 0)} draft appearances` : '', rows.length ? `<table><thead><tr><th>Champion</th><th class="n">Pick</th><th class="n">Ban</th><th class="n">Win</th></tr></thead><tbody>${rows.map(r => `<tr><td><b>${esc(CHAMPS[r.id]?.name ?? r.id)}</b></td><td class="n">${num(r.pickPct, 0)}%</td><td class="n">${num(r.banPct, 0)}%</td><td class="n">${r.winPct == null ? '–' : `${num(r.winPct, 0)}%`}</td></tr>`).join('')}</tbody></table>` : `<div class="pad-s">${empty('No draft data', 'Play or save more games in this scope.')}</div>`);
  el.innerHTML = `<div class="pad">
    <div class="filters">${select('dhopp', [['', 'All opponents'], ...W.teams.filter(t => t.id !== u.id).sort((a, b) => a.name.localeCompare(b.name)).map(t => [t.id, `${REGION_INFO[t.region].tag} · ${t.name}`])], dhui.opponent)}${seg('dhsplit', [['spring', 'Spring'], ['summer', 'Summer']], dhui.split)}<span class="dim small">${label}</span></div>
    <section class="fin-kpis">
      ${metric('First objective', s.firstObjectiveRate == null ? '–' : `${s.firstObjectiveRate}%`, s.firstObjectiveSamples, base.firstObjectiveRate == null ? '–' : `${base.firstObjectiveRate}%`)}
      ${metric('First blood', s.firstBloodRate == null ? '–' : `${s.firstBloodRate}%`, s.firstBloodSamples, base.firstBloodRate == null ? '–' : `${base.firstBloodRate}%`)}
      ${metric('Early fights / game', s.earlyFightsPerGame == null ? '–' : num(s.earlyFightsPerGame, 2), s.games, base.earlyFightsPerGame == null ? '–' : num(base.earlyFightsPerGame, 2))}
      ${metric('Blue-side win', s.side.blueWinPct == null ? '–' : `${s.side.blueWinPct}%`, s.side.blue.games, base.side.blueWinPct == null ? '–' : `${base.side.blueWinPct}%`)}
      ${metric('Red-side win', s.side.redWinPct == null ? '–' : `${s.side.redWinPct}%`, s.side.red.games, base.side.redWinPct == null ? '–' : `${base.side.redWinPct}%`)}
    </section>
    <div class="g2 mt">${draftTable(s.draft, 'Draft clusters')}${card('Card style', s.cards.style.length ? `${s.cards.style.reduce((n, r) => n + r.uses, 0)} loadouts` : '', s.cards.style.length ? `<table><thead><tr><th>Style</th><th class="n">Uses/game</th><th class="n">Fire rate</th></tr></thead><tbody>${s.cards.style.map(r => `<tr><td><b>${esc(r.tag)}</b></td><td class="n">${num(r.perGame, 2)}</td><td class="n">${num(r.rate, 1)}%</td></tr>`).join('')}</tbody></table>` : `<div class="pad-s">${empty('No card data', 'Card records appear from new games.')}</div>`)}</div>
    <div class="g2 mt">${draftTable(base.draft, 'League baseline')}</div>
    <p class="dim small">The Data Hub is read-only. Percentages stay hidden until there are at least three sample games.</p></div>`;
  $('select[data-dhopp]', el).onchange = e => { dhui.opponent = e.target.value; rr(); };
  on(el, '[data-dhsplit]', 'click', b => { dhui.split = b.dataset.dhsplit; rr(); });
}

export function stats(el, args, sub) {
  const W = state.W, u = userTeam(W);
  if (sub === 'datahub') return datahubView(el, W, u);
  ui.year ??= archiveYears(W)[0] ?? W.year;
  const lastSeries = Object.values(W.series).filter(s => involvesUser(W, s) && s.games.length).at(-1);
  const scope = ui.scope;
  const keys = scope === 'exhibitions' ? [] : compKeys(W, { scope, year: ui.year, sid: lastSeries?.id, region: ui.sregion || undefined, tier: scope === 'series' ? '' : ui.tier });
  const bar = `<div class="scope"><span class="seg" role="group">${[['season', `Season ${W.year}`], ['career', 'Career'], ['archive', 'Archive'], ['exhibitions', 'Exhibitions'], ['series', 'This series']].map(([k, l]) => `<span role="button" tabindex="0" data-scope="${k}" class="${scope === k ? 'on' : ''}">${l}</span>`).join('')}</span>
    ${scope === 'archive' ? select('syear', (archiveYears(W).length ? archiveYears(W) : [W.year]).map(y => [y, y]), ui.year) : ''}
    ${scope !== 'series' ? `${select('sregion', [['', 'All leagues'], ...REGIONS.map(r => [r, REGION_INFO[r].tag])], ui.sregion)}${select('tier', [['', 'All tiers'], ['0', 'Top leagues'], ['1', TIERS[1]], ['2', TIERS[2]]], ui.tier)}` : `<span class="dim">${lastSeries ? `${esc(W.comps[lastSeries.comp].name)} · ${esc(lastSeries.label)}` : 'No series played yet'}</span>`}
    ${sub === 'champions' && scope !== 'series' ? select('pt', [['', 'All patches'], ...(W.patches ?? []).map(x => [x.id, `Patch ${x.id}`]).reverse()], ui.pt ?? '') : ''}
    ${sub === 'players' || sub === 'overview' ? `${select('role', [['', 'All roles'], ...ROLES.map(r => [r, r])], ui.role)}${select('mingp', [[1, 'Min 1 game'], [3, 'Min 3'], [10, 'Min 10'], [20, 'Min 20']], ui.minGp)}` : ''}
    <span class="sp"></span>${['players', 'champions', 'cards', 'teams', 'games', 'economy'].includes(sub) ? '<button class="btn btn-secondary" id="csv">Export CSV</button>' : ''}</div>`;
  let body = '', csv = null;
  const nothing = scope === 'exhibitions' ? empty('No exhibition games', 'Exhibitions and scrims are not recorded yet.') : empty('No games in this scope', 'Play some games or widen the filters.');
  if (sub === 'overview') {
    const pr = playerRows(W, keys, { role: ui.role, minGp: scope === 'series' ? 1 : ui.minGp }), ch = champRows(W, keys), tr = teamRows(W, keys);
    const top = (rows, k, fmt, n = 5) => rows.slice().sort((a, b) => b[k] - a[k]).slice(0, n);
    const lead = (title, k, fmt) => card(title, '', `<table><tbody>${top(pr, k).map((r, i) => `<tr><td class="dim">${i + 1}</td><td><a href="#/player/${r.id}">${esc(r.name)}</a> <span class="dim small">${esc(r.team)} · ${r.role}</span></td><td class="n">${fmt(r[k])}</td></tr>`).join('')}</tbody></table>`);
    body = pr.length ? `<div class="g4">${lead('Rating', 'rating', v => num(v, 2))}${lead('KDA', 'kda', v => num(v, 2))}${lead('Damage / min', 'dpm', v => Math.round(v))}${lead('Point s / min', 'objm', v => num(v))}</div>
      <div class="g2 mt">${card('Most present champions', `${ch[0]?.games ?? 0} games`, `<table><tbody>${top(ch, 'presence').map(r => `<tr><td><span class="tm">${champSprite(r.id, 22)} ${esc(r.name)}</span></td><td class="n">${num(r.presence, 0)}%</td><td class="n dim">${r.picks}P ${r.bans}B</td><td class="n">${r.picks ? num(r.winPct, 0) + '% W' : ''}</td></tr>`).join('')}</tbody></table>`)}
      ${card('Best teams', '', `<table><tbody>${top(tr.filter(t => t.gp >= 3), 'winPct').map(r => `<tr class="${r.id === u.id ? 'me' : ''}"><td><a href="#/team/${r.id}">${esc(r.name)}</a></td><td class="n">${r.w}-${r.gp - r.w}</td><td class="n">${num(r.winPct, 0)}%</td><td class="n">${r.sdpg >= 0 ? '+' : ''}${num(r.sdpg)} SD</td></tr>`).join('')}</tbody></table>`)}</div>` : nothing;
  } else if (sub === 'players') {
    const pr = playerRows(W, keys, { role: ui.role, minGp: scope === 'series' ? 1 : ui.minGp });
    csv = () => toCSV(pr, PLAYER_COLS);
    body = pr.length ? card('Players', `${pr.length} players`, `<div class="scroll">${table('st-players', PLAYER_COLS, pr, { me: r => W.players[r.id]?.teamId === u.id, defaultSort: { key: 'rating', dir: -1 } })}</div>`) : nothing;
  } else if (sub === 'champions') {
    const ch = champRows(W, keys, { pt: ui.pt || undefined });
    csv = () => toCSV(ch, CHAMP_COLS);
    body = ch[0]?.games ? card('Champions', `${ch[0].games} games · presence = picked or banned`, `<div class="scroll">${table('st-champs', CHAMP_COLS, ch, { defaultSort: { key: 'presence', dir: -1 } })}</div>`) : (scope === 'career' ? empty('Champion data covers the current season', 'Per-game draft data is pruned at each season review.') : nothing);
  } else if (sub === 'cards') {
    const cr = cardRows(W, keys);
    csv = () => toCSV(cr, CARD_COLS);
    const loads = cr.reduce((n, r) => n + r.loads, 0);
    body = cr.length ? card('Cards', `${loads} loadouts · fired vs expired`, `<div class="scroll">${table('st-cards', CARD_COLS, cr, { defaultSort: { key: 'loads', dir: -1 } })}</div>`) :
      empty('No card data in this scope', 'Card stats are recorded from new matches. Older saves remain valid but do not contain historical card loadouts.');
  } else if (sub === 'teams') {
    const tr = teamRows(W, keys);
    csv = () => toCSV(tr, TEAM_COLS);
    body = tr.length ? card('Teams', `${tr.length} teams`, `<div class="scroll">${table('st-teams', TEAM_COLS, tr, { me: r => r.id === u.id, defaultSort: { key: 'winPct', dir: -1 } })}</div>`) : nothing;
  } else if (sub === 'games') {
    const gr = gameRows(W, keys);
    csv = () => toCSV(gr, GAME_COLS);
    body = gr.length ? card('Games', `${gr.length} games${gr.length > 400 ? ' · showing 400' : ''}`, `<div class="scroll">${table('st-games', GAME_COLS, gr)}</div>`) : nothing;
  } else if (sub === 'economy') {
    const led = ledger(u), cats = [...new Set(led.flatMap(m => Object.keys(m).filter(k => k !== 'month' && k !== 'net')))];
    const cols = [{ key: 'month', label: 'Month' }, ...cats.map(c => ({ key: c, label: c[0].toUpperCase() + c.slice(1), n: 1, fmt: r => (r[c] ? money(r[c]) : '') })), { key: 'net', label: 'Net', n: 1, fmt: r => `<b class="${r.net < 0 ? 'bad' : 'good'}">${money(r.net)}</b>` }];
    csv = () => toCSV(led, cols);
    body = led.length ? card(`${esc(u.name)} ledger`, `Cash ${money(u.cash)}`, `<div class="scroll">${table('st-econ', cols, led.slice().reverse())}</div>`) : empty('No transactions yet', 'Wages, sponsors, prizes and transfers show up here week by week.');
  }
  el.innerHTML = `${bar}<div class="pad">${body}</div>`;
  wireTables(el, rr);
  on(el, '[data-scope]', 'click', b => { ui.scope = b.dataset.scope; rr(); });
  const sel = (k, f) => $(`select[data-${k}]`, el)?.addEventListener('change', e => { f(e.target.value); rr(); });
  sel('syear', v => { ui.year = +v; }); sel('sregion', v => { ui.sregion = v; }); sel('tier', v => { ui.tier = v; }); sel('role', v => { ui.role = v; }); sel('mingp', v => { ui.minGp = +v; }); sel('pt', v => { ui.pt = v; });
  $('#csv', el)?.addEventListener('click', () => csv && download(`lanebreak-${sub}-${scope}.csv`, csv()));
}
