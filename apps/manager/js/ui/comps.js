// Competitions (League pyramid 19, Bracket 06, International 20, Schedule 12, Awards 07) and the Stats centre (14, 14b, 14c, Teams, Games, Economy).
import { ROLES, roleLabel, CHAMPS, REGIONS, REGION_INFO, TIERS, EVENTS, overall, isV2 } from '../data.js';
import {
  userTeam, team, teamPlayers, allPlayers, strength, headOf, knowledge, sortedTable, currentSplit, fmtDate, dayOfDate, weekday, involvesUser, tierName, QUOTA, intlFormatOf, intlQuota, sortedSwiss,
  compKeys, archiveYears, playerRows, teamRows, champRows, cardRows, gameRows, ledger, toCSV, tierList, formatModSummary,
  datahub, nationalityOf, styleLine, isUnavailable, roleRating, ensureCoach,
  ensureWorldCup, nationalRankings, selectWorldCupField, iso3Of, macroRegionOf, nationColor,
  ensureRecords, ensureHallOfFame, allTimeCareerLeaders, hofEligibleRetired, hofActiveOnPace, HOF_THRESHOLD, HOF_IMMORTAL, HOF_MAX_PER_YEAR,
} from '../career.js';
import { state } from './state.js';
import { esc, $, on, money, num, crest, sprite, flagIcon, bar, empty, card, table, wireTables, download, select, seg, modal, ROLE_SHORT } from './dom.js';
import { champSprite, pLink, tLink, cLink } from './screens.js';

const rr = () => state.rerender();
const ui = { region: null, split: null, event: null, intlYear: null, intlView: 'overview', intlTeam: null, intlMatchStage: 'all', intlMatchTeam: '', intlStatRole: '', intlStatTeam: '', month: null, scope: 'season', year: null, sregion: '', tier: '0', role: '', minGp: 3, awardYear: null, award: null, wcYear: null, wcView: 'overview', wcNation: null, wcMatchStage: 'all', wcMatchNation: '', wcStatRole: '', wcStatNation: '', recScope: 'all', recRegion: '', recCat: 'kills' };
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
  const modTxt = m => formatModSummary(m, 3).map(x => `<span class="${x.good ? 'good' : 'bad'}">${esc(x.label)} ${pctS(x.pct / 100)}</span>`).join(' ');
  const renderNoteBlock = n => {
    if (!Array.isArray(n.changes) || !n.changes.length) {
      return `<li class="${n.dir > 0 ? 'good' : 'bad'}">${n.dir > 0 ? '▲' : '▼'} ${esc(n.text)}</li>`;
    }
    const badge = n.kind === 'adjust'
      ? '<span class="tag">⇄ ADJUST</span>'
      : n.severity === 'hard'
        ? '<span class="tag bad">▼▼ HARD NERF</span>'
        : n.severity === 'major'
          ? '<span class="tag good">▲▲ MAJOR BUFF</span>'
          : n.dir < 0
            ? '<span class="tag bad">▼ NERF</span>'
            : '<span class="tag good">▲ BUFF</span>';
    return `<div class="mb" style="padding:6px 8px;border:1px solid var(--c-line,rgba(255,255,255,.08));border-radius:6px">
      <div class="row between" style="align-items:center;gap:6px">
        <a class="tm" href="#/champions/${esc(n.id)}">${champSprite(n.id, 20)} <b>${esc(CHAMPS[n.id]?.name ?? n.id)}</b></a>
        ${badge}
      </div>
      ${n.reason ? `<div class="dim small" style="margin:3px 0 4px;font-style:italic">${esc(n.reason)}</div>` : ''}
      <ul class="small" style="margin:0;padding-left:16px">${n.changes.map(c => `<li class="${c.dir > 0 ? 'good' : 'bad'}">${c.dir > 0 ? '▲' : '▼'} ${esc(c.text)}</li>`).join('')}</ul>
    </div>`;
  };
  el.innerHTML = `<div class="pad split-wide-r">
    ${card(`Patch ${esc(p?.id ?? '—')}`, `${(W.patches ?? []).length} patches tracked`, `<div class="pad-s scroll" style="max-height:78vh">${(W.patches ?? []).slice().reverse().slice(0, 4).map(x => `<div class="mb"><div class="row between" style="margin-bottom:6px"><b>Patch ${esc(x.id)}</b> <span class="dim small">${fmtDate(x.year, x.day)} ${x.year}</span></div>${x.notes.some(n => Array.isArray(n.changes)) ? x.notes.map(renderNoteBlock).join('') : `<ul class="small">${x.notes.map(renderNoteBlock).join('')}</ul>`}</div>`).join('') || '<p class="dim">No patches yet.</p>'}
      <p class="dim small">Patches land monthly and ahead of every international event (Vernal, Grand Convergence, World Cup). They diagnose previous-patch stats (WR, presence, DPM, tankiness, healing) to apply 4–5 kit &amp; base-stat adjustments per champion; untouched changes fade by 30% each patch.</p></div>`)}
    ${card('Tier list', `${tl[0]?.games ?? 0} games across all leagues & events ${select('metarole', [['', 'All roles'], ...ROLES.map(r => [r, roleLabel(r)])], role)}`, `<div class="scroll"><table><thead><tr><th>Tier</th><th>Champion</th><th>Class</th><th class="n">Pick%</th><th class="n">Ban%</th><th class="n">Win%</th><th>Patch</th></tr></thead><tbody>
      ${rows.map(r => `<tr><td><b class="${r.tier === 'S' ? 'gold' : ''}">${r.tier}</b></td><td><a class="tm" href="#/champions/${r.id}">${champSprite(r.id, 22)} ${esc(CHAMPS[r.id].name)}</a></td><td class="small">${CHAMPS[r.id].cls}</td><td class="n">${r.games ? `${Math.round(r.pickRate * 100)}%` : '–'}</td><td class="n">${r.games ? `${Math.round(r.banRate * 100)}%` : '–'}</td><td class="n">${r.picks ? num(r.win * 100, 0) : '–'}</td><td class="small">${modTxt(r.mod)}</td></tr>`).join('')}</tbody></table></div>
      <p class="pad-s dim small">Tiers rank pick/ban presence plus win rate across all leagues, tiers, and international events on this patch.</p>`)}</div>`;
  $('select[data-metarole]', el).onchange = e => { ui.metaRole = e.target.value; rr(); };
}

/** Format-2 standings marks: top 8 to playoffs everywhere; top two tiers also have a play-in (n-2) and relegation (last). */
const markV2 = (i, n, tier) => i < 8 ? 'po' : tier < 2 ? (i === n - 2 ? 'playin' : i === n - 1 ? 'down' : '') : '';

// ---------- Current League Hub (user's league: table, playoffs, stats, fixtures, news) ----------
function league(el, W, u) {
  const myR = REGIONS.indexOf(u.region);
  const sp = ui.split ?? currentSplit(W);
  const compKey = `${W.year}-${sp}-${myR}-${u.tier}`;
  const c = W.comps[compKey];
  const v2 = isV2(W);
  const po = u.tier === 0 || v2 ? W.comps[`${W.year}-${sp}-po-${myR}${u.tier && v2 ? `-${u.tier}` : ''}`] ?? null : null;
  const rows = c ? sortedTable(c.table) : [];
  const n = rows.length;
  const myRank = rows.findIndex(x => x.id === u.id) + 1;
  const myRow = rows[myRank - 1];
  const mark = i => v2 ? markV2(i, n, u.tier) : u.tier === 0 ? (i < 6 ? 'po' : i === n - 1 ? 'down' : i === n - 2 ? 'playin' : '') : u.tier === 1 ? (i === 0 ? 'up' : i === 1 ? 'playin' : i === n - 1 ? 'down' : '') : (i === 0 ? 'up' : '');

  const leagueTeamIds = new Set(c?.teams ?? []);
  const allSeries = Object.values(W.series).filter(s => s.comp === compKey || (po && s.comp === po.key));
  const playedSeries = allSeries.filter(s => s.winner).sort((a, b) => b.day - a.day);
  const upcomingSeries = allSeries.filter(s => !s.winner).sort((a, b) => a.day - b.day);
  const totalRegSeries = n > 1 ? n * (n - 1) / (v2 ? 2 : 1) : 0;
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
        <span class="legend small"><i class="po"></i>Playoffs ${v2 ? '' : '<i class="up"></i>Promo '}<i class="playin"></i>Play-in <i class="down"></i>Rel</span>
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
    const mark = i => isV2(W) ? markV2(i, n, tier) : tier === 0 ? (i < 6 ? 'po' : i === n - 1 ? 'down' : i === n - 2 ? 'playin' : '') : tier === 1 ? (i === 0 ? 'up' : i === 1 ? 'playin' : i === n - 1 ? 'down' : '') : (i === 0 ? 'up' : '');
    return card(esc(tierName(ui.region, tier)), c.done ? 'Final' : `${Object.values(W.series).filter(s => s.comp === c.key && s.winner).length} of ${isV2(W) ? n * (n - 1) / 2 : n * (n - 1)} played`, `<table><thead><tr><th>#</th><th>Team</th><th class="n">W-L</th><th class="n">Games</th><th class="n">K-D</th></tr></thead><tbody>${rows.map((x, i) => `<tr class="${x.id === u.id ? 'me' : ''} ${mark(i)}"><td>${i + 1}</td><td>${tLink(team(W, x.id))}</td><td class="n">${x.w}-${x.l}</td><td class="n">${x.gw}-${x.gl}</td><td class="n">${x.k - x.d >= 0 ? '+' : ''}${x.k - x.d}</td></tr>`).join('')}</tbody></table>`);
  };
  el.innerHTML = `<div class="pad"><div class="filters">${regionPick()}${splitPick()}<span class="sp"></span><span class="legend"><i class="po"></i>Playoffs ${isV2(W) ? '' : '<i class="up"></i>Promotion '}<i class="playin"></i>Play-in <i class="down"></i>Relegation</span></div>
    <div class="g3">${[0, 1, 2].map(tbl).join('')}</div><p class="dim small mt">${isV2(W) ? 'Promotion and relegation after every split: last place drops; Challengers and Amateur playoff champions go up; Top 15th v Challengers playoff runner-up and Challengers 9th v Amateur playoff runner-up play Bo5 series.' : `Promotion and relegation use the Summer tables: ${esc(REGION_INFO[ui.region].league)} last ↔ ${esc(REGION_INFO[ui.region].tiers[1])} first, ${esc(REGION_INFO[ui.region].league)} 2nd-last v ${esc(REGION_INFO[ui.region].tiers[1])} 2nd in a Bo5 play-in, ${esc(REGION_INFO[ui.region].tiers[1])} last ↔ ${esc(REGION_INFO[ui.region].tiers[2])} first.`}</p></div>`;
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
const DOUBLE_ELIM_8_LAYOUT = {
  bw: 196, bh: 44, pitch: 222, colOffset: 22, compact: true, fit: true,
  sections: [
    { title: 'Upper bracket', y: 0, cols: ['Upper QF', 'Upper SF', 'Upper Final', '', 'Grand Final'] },
    { title: 'Lower bracket', y: 304, cols: ['Lower R1', 'Lower QF', 'Lower SF', 'Lower Final'] },
  ],
  pos: {
    UQ1: [0, 56], UQ2: [0, 118], UQ3: [0, 180], UQ4: [0, 242],
    US1: [1, 87], US2: [1, 211],
    UF: [2, 149],
    LR1: [0, 360], LR2: [0, 422],
    LQ1: [1, 360], LQ2: [1, 422],
    LS1: [2, 391], LF: [3, 391],
    GF: [4, 246],
  },
  height: 478,
};
const DOUBLE_ELIM_16_LAYOUT = {
  bw: 174, bh: 42, pitch: 194, colOffset: 20, compact: true, fit: true,
  sections: [
    { title: 'Upper bracket', y: 0, cols: ['Upper QF', '', 'Upper SF', '', 'Upper Final', '', 'Grand Final'] },
    { title: 'Lower bracket', y: 294, cols: ['Lower R1 (Bo3)', 'Lower R2', 'Lower R3', 'Lower QF', 'Lower SF', 'Lower Final'] },
  ],
  pos: {
    UQ1: [0, 54], UQ2: [0, 114], UQ3: [0, 174], UQ4: [0, 234],
    US1: [2, 84], US2: [2, 204],
    UF: [4, 144],
    L1A: [0, 348], L1B: [0, 408], L1C: [0, 468], L1D: [0, 528],
    L2A: [1, 348], L2B: [1, 408], L2C: [1, 468], L2D: [1, 528],
    L3A: [2, 378], L3B: [2, 498],
    LQ1: [3, 378], LQ2: [3, 498],
    LS1: [4, 438], LF: [5, 438],
    GF: [6, 274],
  },
  height: 584,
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
  return { sections: [{ title: c.kind === 'intl' ? 'Knockouts' : 'Bracket', y: 0, cols: labels }], pos, height: h, fit: c.kind === 'intl' };
}
function bracketView(W, c, u, L) {
  const bw = L.bw ?? BW, bh = L.bh ?? BH, pitch = L.pitch ?? PITCH, colOff = L.colOffset ?? 34;
  const compact = !!L.compact, crestSz = compact ? 14 : 16;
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
    const [cx, y] = P[m.id], x = cx * pitch, s = m.sid && W.series[m.sid];
    const ids = s ? [s.a, s.b] : [resolved(m.a), resolved(m.b)];
    const live = s && !s.winner && s.games.length, mine = ids.includes(u.id);
    const lab = `${m.id === 'GF' ? 'Grand final · ' : m.id === 'F' ? 'Final · ' : ''}${s?.winner ? 'Final' : live ? `Live · G${s.games.length + 1}` : fmtDate(W.year, s?.day ?? m.day, { day: 'numeric', month: 'short' })} · Bo${m.bo}`;
    const row = (src, id) => { const t = id && team(W, id), seed = id ? c.seeds.indexOf(id) + 1 : 0, won = s?.winner === id, lost = s?.winner && !won;
      return `<div class="bx-row ${won ? 'win' : ''} ${lost ? 'lost' : ''}"><span class="num dim">${seed || ''}</span>${t ? crest(t, crestSz) : '<span class="crest-ph"></span>'}<span class="bx-name" title="${t ? esc(t.name) : ''}">${t ? esc(t.name) : `<span class="dim">${esc(holder(src, m))}</span>`}</span><b class="num">${s ? s.wins[id] : ''}</b></div>`; };
    const inner = `<span class="bx-lab ${live ? 'gold' : ''}">${lab}</span><div class="bx ${mine ? 'mine' : ''} ${live ? 'live' : ''}">${row(m.a, ids[0])}${row(m.b, ids[1])}</div>`;
    return `<${s?.games.length ? `a href="#/report/${s.games.at(-1)}"` : 'div'} class="bx-wrap" style="left:${x}px;top:${y}px;width:${bw}px">${inner}</${s?.games.length ? 'a' : 'div'}>`;
  };
  const lines = c.matches.flatMap(m => [m.a, m.b].map((src, slot) => {
    if (src[0] !== 'W' || !P[src.slice(2)] || !P[m.id]) return '';
    const [sc, sy] = P[src.slice(2)], [tc, ty] = P[m.id];
    const x1 = sc * pitch + bw, y1 = sy + bh / 2, x2 = tc * pitch, y2 = ty + (slot ? bh * 0.75 : bh / 4), mx = x2 - Math.min(16, (pitch - bw) / 2);
    const gold = resolved(src) === u.id || (resolved(src) == null && teamsOf(mm(src.slice(2))).includes(u.id));
    return `<path d="M${x1} ${y1} H${mx} V${y2} H${x2}" class="${gold ? 'gold-line' : ''}"/>`;
  })).join('');
  const width = Math.max(...Object.values(P).map(p => p[0])) * pitch + bw;
  const heads = L.sections.map(sec => `<div class="bx-sec" style="top:${sec.y}px"><h3>${esc(sec.title)}</h3></div>${sec.cols.map((l, i) => l ? `<span class="bx-col caps dim" style="left:${i * pitch}px;top:${sec.y + colOff}px">${esc(l)}</span>` : '').join('')}`).join('');
  const canvas = `<div class="bx-canvas ${compact ? 'bx-compact' : ''}" style="width:${width}px;height:${L.height}px">${heads}<svg class="bx-lines" width="${width}" height="${L.height}">${lines}</svg>${c.matches.filter(m => P[m.id]).map(box).join('')}</div>`;
  if (L.fit) {
    return `<div class="bx-fit" data-bw="${width}" data-bh="${L.height}"><div class="bx-stage" style="width:${width}px;height:${L.height}px">${canvas}</div></div>`;
  }
  return `<div class="bx-scroll">${canvas}</div>`;
}
function fitBrackets(root) {
  const els = root.querySelectorAll('.bx-fit');
  if (!els.length) return;
  const apply = box => {
    const bw = +box.dataset.bw, bh = +box.dataset.bh;
    const stage = box.querySelector('.bx-stage');
    const canvas = box.querySelector('.bx-canvas');
    if (!bw || !bh || !stage || !canvas) return;
    const availW = Math.max(200, box.clientWidth - 4);
    const availH = Math.max(200, box.clientHeight - 4);
    const scale = Math.min(1, availW / bw, availH / bh);
    stage.style.width = `${Math.round(bw * scale)}px`;
    stage.style.height = `${Math.round(bh * scale)}px`;
    canvas.style.transform = scale < 0.999 ? `scale(${scale})` : '';
  };
  els.forEach(box => {
    apply(box);
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => apply(box));
      ro.observe(box);
    }
  });
}
function bracket(el, W, u) {
  const v2 = isV2(W);
  if (ui.poTier == null) ui.poTier = String(u.tier ?? 0);
  const tIdx = v2 ? +ui.poTier : 0;
  const r = REGIONS.indexOf(ui.region);
  const c = W.comps[`${W.year}-${ui.split}-po-${r}${tIdx ? `-${tIdx}` : ''}`];
  const layout = c
    ? (c.matches?.some(m => m.id === 'L1A') ? DOUBLE_ELIM_16_LAYOUT : c.matches?.some(m => m.id === 'UQ1') ? DOUBLE_ELIM_8_LAYOUT : DOUBLE_LAYOUT)
    : DOUBLE_LAYOUT;
  const tierPick = v2 ? seg('potier', TIERS.map((_, i) => [String(i), tierName(ui.region, i)]), ui.poTier) : '';
  const meta = c ? `${esc(c.name)} · double elimination${c.done ? ` · champion <b class="gold">${esc(team(W, c.champion)?.name ?? '')}</b>` : ''}` : '';
  el.innerHTML = `<div class="lg-dash"><div class="filters" style="flex-shrink:0;margin-bottom:0">${regionPick()}${tierPick}${splitPick()}<span class="sp"></span><span class="dim small">${meta}</span></div>
    ${c
      ? `<section class="card" style="flex:1;min-height:0"><div class="ch"><h3>${esc(c.name)}</h3><span class="meta">${c.done ? `Champion: <b class="gold">${esc(team(W, c.champion)?.name ?? '')}</b>` : `${c.seeds?.length ?? 8}-team double elimination`}</span></div><div class="wc-body ${layout.fit ? 'bx-fit-body' : ''}">${bracketView(W, c, u, layout)}</div></section>`
      : card('Playoffs', '', `<div class="pad">${empty('Playoffs not set yet', `The top ${v2 ? 'eight' : 'six'} of the regular season enter a double-elimination bracket after week 9.`)}</div>`)}</div>`;
  on(el, '[data-potier]', 'click', b => { ui.poTier = b.dataset.potier; rr(); });
  fitBrackets(el);
}

// ---------- International Tournament Hub (Vernal Invitational & Grand Convergence) ----------
function intlPlayerStat(p, compKey) {
  const a = p?.stats?.[compKey];
  if (!a || !a.gp) return null;
  const gp = a.gp, w = a.w ?? 0, k = a.k ?? 0, d = a.d ?? 0, ast = a.a ?? 0;
  return {
    gp, w, l: gp - w, k, d, a: ast,
    kda: (k + ast) / Math.max(1, d),
    kpg: k / gp,
    dpm: a.mins > 0 ? Math.round((a.dmg ?? 0) / a.mins) : 0,
    rating: (a.rating ?? 0) / gp,
    mvp: a.mvp ?? 0,
  };
}

function international(el, W, u) {
  ui.event ??= W.comps[`${W.year}-convergence`] ? 'convergence' : 'vernal';
  const ev = ui.event;
  const isVernal = ev === 'vernal';
  const evName = EVENTS[ev];

  // Available years for this international event
  const evYears = Object.values(W.comps ?? {})
    .filter(x => x && x.kind === 'intl' && x.event === ev)
    .map(x => x.year);
  const years = [...new Set([...evYears, W.year])].sort((a, b) => b - a);
  const year = ui.intlYear && years.includes(ui.intlYear) ? ui.intlYear : years[0];
  const compKey = `${year}-${ev}`;
  const c = W.comps?.[compKey] ?? null;
  const fmt = c?.format ?? intlFormatOf(W);
  const isSwiss = fmt === 'swiss';
  const quotaMap = intlQuota(W, ev);
  const view = ui.intlView ?? 'overview';

  // Projected qualifiers (for pre-tournament view & Teams browser before event starts)
  const projected = [];
  if (!c && year === W.year) {
    const split = isVernal ? 'spring' : 'summer';
    REGIONS.forEach((region, r) => {
      const po = W.comps?.[`${year}-${split}-po-${r}`];
      const lg = W.comps?.[`${year}-${split}-${r}-0`] ?? W.comps?.[`${year}-spring-${r}-0`];
      const order = [
        ...(po?.placements ?? []),
        ...(lg ? sortedTable(lg.table).map(x => x.id) : []),
      ].filter((id, i, a) => a.indexOf(id) === i);
      const slots = quotaMap[region] ?? 2;
      order.slice(0, slots).forEach((id, seed) => {
        const t = team(W, id);
        if (t) projected.push({ t, region, seed: seed + 1, locked: !!(po?.done) });
      });
    });
    projected.sort((a, b) => a.seed - b.seed || b.t.rep - a.t.rep);
  }

  // Group & Swiss lookups for active/completed tournament
  const groupOfId = new Map();
  const groupRowOfId = new Map();
  for (const g of c?.groups ?? []) {
    const rows = sortedTable(g.table);
    rows.forEach((r, idx) => {
      groupOfId.set(r.id, g.name);
      groupRowOfId.set(r.id, { group: g.name, rank: idx + 1, w: r.w, l: r.l, kd: r.k - r.d });
    });
  }
  const swissRows = c?.swiss ? sortedSwiss(c) : [];
  const swissRowOfId = new Map();
  const is32 = (c?.teams?.length ?? 0) >= 24;
  swissRows.forEach((r, idx) => {
    const rank = idx + 1;
    const tier = r.status === 'adv' ? (is32 ? (rank <= 8 ? 'upper' : 'lower') : 'adv') : r.status;
    swissRowOfId.set(r.id, { ...r, rank, tier });
  });

  const teamBtn = (tid, { compact = false, showReg = false, size = 16 } = {}) => {
    const t = team(W, tid);
    if (!t) return '<span class="dim">TBD</span>';
    const label = compact ? t.tag : t.name;
    const isMe = u && t.id === u.id;
    return `<button type="button" class="wc-nlink" data-intlteam="${esc(t.id)}" title="Inspect ${esc(t.name)} tournament squad">${crest(t, size)} <span>${esc(label)}</span>${showReg && !compact ? ` <span class="dim small">${esc(REGION_INFO[t.region]?.tag ?? '')}</span>` : ''}${isMe ? '<span class="wc-udot" title="Your club"></span>' : ''}</button>`;
  };

  // All series & games for this edition
  const stageOfSeries = s => {
    if (s.match) {
      const lbl = s.match === 'F' || s.match === 'GF' ? 'Grand Final' : s.label || (s.match.startsWith('SF') ? 'Semifinal' : s.match.startsWith('QF') ? 'Quarterfinal' : 'Playoff');
      const cls = (s.match === 'F' || s.match === 'GF') ? 'gold' : s.match.startsWith('U') ? 'hi' : s.match.startsWith('L') ? 'blue' : 'hi';
      return { key: 'knockouts', label: lbl, cls };
    }
    if (c?.swiss) {
      const m = /^Swiss (R\d+) \(([^)]+)\)/.exec(s.label ?? '');
      const lbl = m ? `${m[1]} · ${m[2]}` : (s.label || 'Swiss');
      const cls = /Decider/i.test(s.label ?? '') ? 'gold' : /Advancement/i.test(s.label ?? '') ? 'good' : /Elimination/i.test(s.label ?? '') ? 'bad' : '';
      return { key: 'swiss', label: lbl, cls };
    }
    return { key: 'groups', label: groupOfId.get(s.a) ?? groupOfId.get(s.b) ?? 'Group', cls: '' };
  };
  const allSeries = c ? Object.values(W.series ?? {}).filter(s => s && s.comp === c.key) : [];
  const playedSeries = allSeries.filter(s => s.winner).sort((a, b) => b.day - a.day || b.id - a.id);
  const upcomingSeries = allSeries.filter(s => !s.winner).sort((a, b) => a.day - b.day || a.id - b.id);
  const allGames = c ? (W.games ?? []).filter(g => g && g.comp === c.key) : [];
  const totalGames = allGames.length;

  // Player stats for this edition
  const pStats = c ? Object.values(W.players ?? {})
    .map(p => {
      const st = intlPlayerStat(p, c.key);
      if (!st) return null;
      const tid = p.stats?.[c.key]?.team ?? p.teamId;
      const cl = tid ? team(W, tid) : null;
      return {
        p, cl, id: p.id, name: p.name, role: p.role,
        tid: cl?.id ?? '', club: cl?.tag ?? 'FA',
        gp: st.gp, w: st.w, l: st.l, wl: st.w / st.gp,
        kda: st.kda, kpg: st.kpg, dpm: st.dpm, rating: st.rating, mvp: st.mvp,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.rating - a.rating || b.mvp - a.mvp || b.kda - a.kda) : [];

  // Champion meta for this edition
  const cMap = {};
  for (const g of allGames) {
    for (const side of [0, 1]) {
      const won = (side === 0 ? g.blue : g.red) === g.winner;
      for (const cid of g.picks?.[side] ?? []) {
        const e = (cMap[cid] ??= { id: cid, name: CHAMPS[cid]?.name ?? cid, picks: 0, bans: 0, wins: 0 });
        e.picks++; if (won) e.wins++;
      }
      for (const cid of g.bans?.[side] ?? []) {
        const e = (cMap[cid] ??= { id: cid, name: CHAMPS[cid]?.name ?? cid, picks: 0, bans: 0, wins: 0 });
        e.bans++;
      }
    }
  }
  const champMeta = Object.values(cMap)
    .map(x => ({
      ...x,
      pres: totalGames ? ((x.picks + x.bans) / totalGames) * 100 : 0,
      wr: x.picks ? (x.wins / x.picks) * 100 : -1,
    }))
    .sort((a, b) => (b.picks + b.bans) - (a.picks + a.bans) || b.picks - a.picks || b.wr - a.wr);

  // Event news from inbox
  const teamIdSet = new Set(c?.teams ?? projected.map(x => x.t.id));
  const evRe = isVernal ? /vernal/i : /convergence/i;
  const intlNewsAll = (W.inbox ?? [])
    .filter(m => m && (evRe.test(m.title ?? '') || evRe.test(m.body ?? '') || (m.cat === 'news' && c && m.year === year && (m.data?.clubs ?? []).some(id => teamIdSet.has(id)))))
    .sort((a, b) => (b.year - a.year) || (b.day - a.day) || (b.id - a.id));
  const yearNews = intlNewsAll.filter(m => m.year === year);
  const newsFeed = (yearNews.length ? yearNews : intlNewsAll).slice(0, 7);

  // Series row renderer
  const seriesRow = (s, { showStage = true, showMvp = false } = {}) => {
    const st = stageOfSeries(s);
    const mine = u && (s.a === u.id || s.b === u.id);
    const score = s.winner
      ? `<b class="num">${s.wins?.[s.a] ?? 0}–${s.wins?.[s.b] ?? 0}</b>`
      : `<span class="dim small">Bo${s.bestOf}</span>`;
    const lastGid = s.games?.at(-1);
    const lastG = showMvp && lastGid ? allGames.find(g => g.id === lastGid) : null;
    const mvpP = lastG?.mvp ? W.players[lastG.mvp] : null;
    const rep = lastGid ? `<a class="small" href="#/report/${lastGid}">Report ▸</a>` : `<span class="dim small">${fmtDate(year, s.day)}</span>`;
    return `<tr class="${mine ? 'me' : ''}">
      <td class="dim small" style="white-space:nowrap">${fmtDate(year, s.day, { day: 'numeric', month: 'short' })}</td>
      ${showStage ? `<td><span class="tag ${st.cls}">${esc(st.label)}</span></td>` : ''}
      <td class="${s.winner === s.a ? 'good' : s.winner ? 'dim' : ''}">${teamBtn(s.a, { compact: true, size: 15 })}</td>
      <td class="n" style="white-space:nowrap">${score}</td>
      <td class="${s.winner === s.b ? 'good' : s.winner ? 'dim' : ''}">${teamBtn(s.b, { compact: true, size: 15 })}</td>
      ${showMvp ? `<td class="small dim">${mvpP ? pLink(mvpP) : '—'}</td>` : ''}
      <td class="n" style="white-space:nowrap">${rep}</td>
    </tr>`;
  };

  // Status badge in header
  const champT = c?.champion ? team(W, c.champion) : null;
  const fmvpP = c?.finalsMvp ? W.players[c.finalsMvp] : null;
  const ruT = c?.final?.loser ? team(W, c.final.loser) : null;
  const champBanner = c?.done && champT ? `<div class="wc-champ-hero wc-champ-sm">
    <div class="row" style="gap:9px;align-items:center">
      ${crest(champT, 32)}
      <div style="min-width:0">
        <span class="caps gold" style="font-size:10px">${year} ${esc(evName)} Champions</span>
        <div class="wc-champ-title">${teamBtn(champT.id, { size: 16 })}</div>
        <div class="small dim">${ruT && c.final?.score ? `Defeated ${esc(ruT.name)} ${c.final.score[0]}–${c.final.score[1]}` : 'Grand Final Champions'}${fmvpP ? ` · Finals MVP: ${pLink(fmvpP)}` : ''}</div>
      </div>
    </div>
  </div>` : '';

  let statusText = isVernal ? 'Starts 6 May' : 'Starts 1 Oct', statusCls = '';
  if (c) {
    if (c.done && champT) {
      statusText = `Champion: ${crest(champT, 15)} ${esc(champT.name)}${fmvpP ? ` · Finals MVP: ${esc(fmvpP.name)}` : ''}`;
      statusCls = 'hi';
    } else if (c.matches) statusText = c.swiss ? 'Double Elim Playoffs' : 'Knockouts';
    else if (c.swiss) statusText = `Swiss Round ${c.swiss.round || 1}/5`;
    else statusText = 'Group Stage';
  }

  const swissTierLabel = tier => tier === 'upper' ? 'Upper' : tier === 'lower' ? 'Lower' : tier === 'adv' ? 'Adv' : tier === 'elim' ? 'Elim' : '';

  let bodyHtml = '';

  if (view === 'bracket') {
    if (c?.matches?.length) {
      const layout = c.matches.some(m => m.id === 'L1A')
        ? DOUBLE_ELIM_16_LAYOUT
        : c.matches.some(m => m.id === 'UQ1')
          ? DOUBLE_ELIM_8_LAYOUT
          : treeLayout(c);
      const subLbl = c.matches.some(m => m.id === 'L1A')
        ? '16-club Double Elimination · Seeds #1–8 Upper (Bo5), Seeds #9–16 Lower R1 (Bo3)'
        : c.matches.some(m => m.id === 'UQ1')
          ? '8-club Double Elimination · All series Bo5'
          : 'Single Elimination · All series Bo5';
      const champMeta = c.done && champT
        ? `<span class="gold">🏆 ${esc(champT.name)}${ruT && c.final?.score ? ` def. ${esc(ruT.tag)} ${c.final.score[0]}–${c.final.score[1]}` : ''}</span> · `
        : '';
      bodyHtml = `<div class="wc-col">
        ${card(`${year} ${evName} Playoff Bracket`, `${champMeta}${subLbl}`, `<div class="wc-body bx-fit-body">${bracketView(W, c, u, layout)}</div>`)}
      </div>`;
    } else {
      const waitMsg = isSwiss
        ? (isVernal
          ? 'The top 8 clubs from the 16-team Swiss Stage (3 wins) enter an 8-team Double Elimination Bo5 playoff bracket.'
          : 'The top 16 clubs from the 32-team Swiss Stage (3 wins) enter a 16-team Double Elimination playoff bracket: Seeds #1–8 start in Upper QF (Bo5), Seeds #9–16 start in Lower R1 (Bo3).')
        : (isVernal
          ? 'Top 2 clubs from each Group advance to the 4-team Bo5 Knockout bracket.'
          : 'Top 2 clubs from each Group plus the 2 best 3rd-place clubs advance to the 8-team Bo5 Knockout bracket.');
      bodyHtml = `<div class="wc-col">${card('Playoff Bracket', c?.swiss ? `Swiss Round ${c.swiss.round || 1}/5 in progress` : (isVernal ? 'Starts mid-May' : 'Starts mid-Oct'), `<div class="wc-body">${empty('Playoffs not set yet', waitMsg)}</div>`)}</div>`;
    }
  } else if (view === 'teams') {
    const clubList = [];
    const seen = new Set();
    const pushClub = (tid, meta) => {
      const t = team(W, tid);
      if (!t || seen.has(t.id)) return;
      seen.add(t.id);
      clubList.push({ t, gInfo: groupRowOfId.get(t.id) ?? null, swInfo: swissRowOfId.get(t.id) ?? null, meta });
    };
    if (c) {
      if (c.swiss) {
        for (const r of swissRows) pushClub(r.id, `Swiss ${r.w}-${r.l}`);
      } else {
        for (const g of c.groups ?? []) {
          for (const r of sortedTable(g.table)) pushClub(r.id, g.name);
        }
      }
      for (const id of c.teams ?? []) pushClub(id, 'Participant');
    } else {
      for (const x of projected) pushClub(x.t.id, `Proj #${x.seed}`);
    }

    const selId = (ui.intlTeam && seen.has(ui.intlTeam))
      ? ui.intlTeam
      : (clubList.find(x => u && x.t.id === u.id)?.t.id ?? clubList[0]?.t.id ?? null);
    ui.intlTeam = selId;
    const sel = clubList.find(x => x.t.id === selId) ?? null;

    if (!sel) {
      bodyHtml = `<div class="wc-body">${empty('No clubs qualified yet', `Top clubs from each regional ${isVernal ? 'Spring' : 'Summer'} split qualify for the ${evName}.`)}</div>`;
    } else {
      const t = sel.t, own = u && t.id === u.id;
      const head = headOf(t);
      if (head) ensureCoach(head, year);
      const starters = (t.starters ?? []).map(id => W.players[id]).filter(Boolean);
      const subs = teamPlayers(W, t).filter(p => !(t.starters ?? []).includes(p.id));
      let stBadge = sel.meta;
      if (c?.champion === t.id) stBadge = '🏆 Champions';
      else if (c?.final?.loser === t.id) stBadge = '🥈 Runner-Up';
      else if (sel.swInfo) {
        const tl = swissTierLabel(sel.swInfo.tier);
        stBadge = `Swiss #${sel.swInfo.rank} (${sel.swInfo.w}-${sel.swInfo.l}${tl ? ` · ${tl}` : ''})`;
      } else if (sel.gInfo) stBadge = `${sel.gInfo.group} · #${sel.gInfo.rank} (${sel.gInfo.w}-${sel.gInfo.l})`;

      const pRow = (p, roleKey) => {
        const k = knowledge(W, p);
        const st = c ? intlPlayerStat(p, c.key) : null;
        const ovRole = ROLES.includes(roleKey) ? roleKey : p.role;
        const ovTxt = own || k.exact ? `<b>${overall(p, ovRole)}</b>` : `<span class="dim">${k.ability[0]}–${k.ability[1]}</span>`;
        return `<tr class="${own ? 'me' : ''}">
          <td class="dim small">${ROLE_SHORT[roleKey] ?? roleKey}</td>
          <td><span class="tm">${sprite(p.id, t.color, 22)} ${flagIcon(nationalityOf(p), 16)} ${pLink(p)}</span></td>
          <td class="n num">${p.age}</td>
          <td class="n num">${ovTxt}</td>
          <td class="n num dim">${st ? st.gp : '–'}</td>
          <td class="n num dim">${st ? `${st.w}-${st.l}` : '–'}</td>
          <td class="n num">${st ? st.kda.toFixed(1) : '–'}</td>
          <td class="n num dim">${st ? st.dpm : '–'}</td>
          <td class="n num"><b>${st ? st.rating.toFixed(1) : '–'}</b></td>
          <td class="n num gold">${st?.mvp || '–'}</td>
        </tr>`;
      };

      const clubMatches = c ? allSeries.filter(s => s.a === t.id || s.b === t.id).sort((a, b) => a.day - b.day) : [];

      bodyHtml = `<div class="wc-rosters-grid">
        <section class="card wc-rlist-card">
          <div class="ch"><h3>${c ? 'Participating clubs' : 'Projected field'}</h3><span class="meta">${clubList.length} clubs</span></div>
          <div class="wc-body" style="padding:6px">
            ${clubList.map(x => `<button type="button" class="wc-rlist-row ${x.t.id === selId ? 'on' : ''}" data-intlteam="${esc(x.t.id)}">
              <span class="tm">${crest(x.t, 18)} <b>${esc(x.t.name)}</b>${u && x.t.id === u.id ? '<span class="wc-udot" title="Your club"></span>' : ''}</span>
              <span class="dim small num">${x.swInfo ? `${x.swInfo.w}-${x.swInfo.l}${x.swInfo.status === 'adv' ? ' ✓' : x.swInfo.status === 'elim' ? ' ✕' : ''}` : x.gInfo ? `${x.gInfo.group.replace('Group ', 'G')} ${x.gInfo.w}-${x.gInfo.l}` : esc(REGION_INFO[x.t.region]?.tag ?? '')}</span>
            </button>`).join('')}
          </div>
        </section>

        <div class="wc-col">
          <section class="card wc-roster-hero">
            <div class="row between wrap" style="gap:10px;align-items:center">
              <div class="row" style="gap:12px;align-items:center">
                ${crest(t, 44)}
                <div>
                  <div class="row wrap" style="gap:8px;align-items:baseline">
                    <h2 class="disp xl" style="margin:0"><a href="#/team/${t.id}">${esc(t.name)}</a></h2>
                    <span class="pill">${esc(t.tag)}</span>
                    <span class="pill">${esc(REGION_INFO[t.region]?.tag ?? t.region)}</span>
                    <span class="pill hi">${esc(stBadge)}</span>
                  </div>
                  <div class="small dim" style="margin-top:2px">${esc(tierName(t.region, t.tier))} · Strength <b>${strength(W, t)}</b> · Rep ${t.rep}</div>
                </div>
              </div>
              <div class="wc-coach-inline">
                <span class="caps dim small">Head Coach</span>
                <div>${head ? `<b>${cLink(head)}</b> <span class="num small dim">(${roleRating(head, 'head')}/20)</span>${head.style ? `<div class="small dim">${esc(styleLine(head.style))}</div>` : ''}` : '<span class="dim small">—</span>'}</div>
              </div>
            </div>
          </section>

          ${card(`${t.name} roster`, `${starters.length} starters · ${subs.length} subs`, `<div class="wc-body"><table>
            <thead><tr><th>Role</th><th>Player</th><th class="n">Age</th><th class="n">OVR</th><th class="n">GP</th><th class="n">W-L</th><th class="n">KDA</th><th class="n">DPM</th><th class="n">Rtg</th><th class="n">MVP</th></tr></thead>
            <tbody>
              <tr class="group"><td colspan="10">Starting Five</td></tr>
              ${starters.map((p, i) => pRow(p, ROLES[i] ?? p.role)).join('')}
              ${subs.length ? `<tr class="group"><td colspan="10">Substitutes (${subs.length})</td></tr>${subs.map(p => pRow(p, p.role)).join('')}` : ''}
            </tbody>
          </table></div>`)}

          ${c ? card(`${t.name} tournament matches`, `${clubMatches.length} series`, `<div class="wc-body">${clubMatches.length
            ? `<table><tbody>${clubMatches.map(s => seriesRow(s, { showStage: true, showMvp: true })).join('')}</tbody></table>`
            : '<span class="dim small">No matches scheduled yet.</span>'}</div>`, 'wc-pi-card') : ''}
        </div>
      </div>`;
    }
  } else if (view === 'matches') {
    const stageChoices = isSwiss
      ? [['all', 'All stages'], ['swiss', 'Swiss Stage'], ['knockouts', 'Playoffs']]
      : [['all', 'All stages'], ['groups', 'Group Stage'], ['knockouts', 'Knockouts']];
    const validStages = stageChoices.map(x => x[0]);
    const stageF = validStages.includes(ui.intlMatchStage) ? ui.intlMatchStage : 'all';
    const teamF = ui.intlMatchTeam ?? '';
    const teamOpts = [['', 'All clubs'], ...(c?.teams ?? []).map(id => [id, team(W, id)?.name ?? id]).sort((a, b) => a[1].localeCompare(b[1]))];
    const mFilter = s => {
      if (stageF !== 'all' && stageOfSeries(s).key !== stageF) return false;
      if (teamF && s.a !== teamF && s.b !== teamF) return false;
      return true;
    };
    const filtUp = upcomingSeries.filter(mFilter);
    const filtDone = playedSeries.filter(mFilter);

    bodyHtml = `<div class="wc-filters">
      <div class="chips">
        ${stageChoices.map(([k, lbl]) =>
          `<button class="chip ${stageF === k ? 'on' : ''}" data-intlmstage="${k}">${lbl}</button>`
        ).join('')}
      </div>
      ${c ? select('intlmteam', teamOpts, teamF) : ''}
      <span class="sp"></span>
      <span class="dim small">${filtDone.length} played · ${filtUp.length} upcoming</span>
    </div>
    <div class="wc-grid wc-grid-matches">
      ${card('Upcoming fixtures', `${filtUp.length} scheduled`, `<div class="wc-body">${filtUp.length
        ? `<table><thead><tr><th>Date</th><th>Stage</th><th>Club</th><th class="n">Fmt</th><th>Club</th><th></th></tr></thead><tbody>${filtUp.map(s => seriesRow(s, { showStage: true })).join('')}</tbody></table>`
        : empty('No upcoming fixtures', c ? 'All matching fixtures have been completed.' : `${evName} begins on ${isVernal ? '6 May' : '1 October'}.`)}</div>`)}
      ${card('Completed results', `${filtDone.length} finished`, `<div class="wc-body">${filtDone.length
        ? `<table><thead><tr><th>Date</th><th>Stage</th><th>Club</th><th class="n">Score</th><th>Club</th><th>MVP</th><th></th></tr></thead><tbody>${filtDone.map(s => seriesRow(s, { showStage: true, showMvp: true })).join('')}</tbody></table>`
        : empty('No results yet', `Completed ${isSwiss ? 'Swiss Stage and Double Elimination' : 'Group Stage and Knockout'} series will appear here.`)}</div>`)}
    </div>`;
  } else if (view === 'stats') {
    const roleF = ui.intlStatRole ?? '';
    const teamF = ui.intlStatTeam ?? '';
    const clubOpts = [['', 'All clubs'], ...[...new Set(pStats.map(x => x.tid).filter(Boolean))].map(id => [id, team(W, id)?.name ?? id]).sort((a, b) => a[1].localeCompare(b[1]))];
    const filtPlayers = pStats.filter(x => (!roleF || x.role === roleF) && (!teamF || x.tid === teamF));

    const avgDur = totalGames ? allGames.reduce((n, g) => n + (g.dur ?? 1800), 0) / totalGames : 0;
    const blueWins = allGames.filter(g => g.winner === g.blue).length;
    const fbGames = allGames.filter(g => g.fb === 0 || g.fb === 1);
    const fbWins = fbGames.filter(g => (g.fb === 0 && g.winner === g.blue) || (g.fb === 1 && g.winner === g.red)).length;
    const mvpLead = pStats[0] ?? null;
    const topChamp = champMeta[0] ?? null;

    bodyHtml = `<div class="wc-stat-kpis">
      <div class="card pp-kpi">
        <span class="caps dim">Tournament Games</span>
        <b class="disp xl num">${totalGames} <span class="dim small">games</span></b>
        <span class="pp-sub dim">${playedSeries.length} series finished · Avg ${avgDur ? fmtDurClock(avgDur) : '—'}</span>
      </div>
      <div class="card pp-kpi">
        <span class="caps dim">Side &amp; First Blood</span>
        <b class="disp xl num">${totalGames ? `${Math.round((blueWins / totalGames) * 100)}%` : '—'} <span class="dim small">Blue WR</span></b>
        <span class="pp-sub dim">${fbGames.length ? `First Blood win rate ${Math.round((fbWins / fbGames.length) * 100)}%` : 'Awaiting game data'}</span>
      </div>
      <div class="card pp-kpi">
        <span class="caps dim">MVP Race Leader</span>
        <b class="disp lg">${mvpLead ? `<span class="tm">${mvpLead.cl ? crest(mvpLead.cl, 18) : ''} ${pLink(mvpLead.p)}</span>` : '—'}</b>
        <span class="pp-sub dim">${mvpLead ? `Rtg ${mvpLead.rating.toFixed(1)} · ${mvpLead.kda.toFixed(1)} KDA · ${mvpLead.mvp} MVP` : 'No stats yet'}</span>
      </div>
      <div class="card pp-kpi">
        <span class="caps dim">Most Contested</span>
        <b class="disp lg">${topChamp ? `<span class="tm">${champSprite(topChamp.id, 20)} ${esc(topChamp.name)}</span>` : '—'}</b>
        <span class="pp-sub dim">${topChamp ? `${Math.round(topChamp.pres)}% pres · ${topChamp.picks}P / ${topChamp.bans}B${topChamp.wr >= 0 ? ` · ${Math.round(topChamp.wr)}% WR` : ''}` : 'No drafts yet'}</span>
      </div>
    </div>
    <div class="wc-grid wc-grid-stats">
      <section class="card">
        <div class="ch">
          <div class="row wrap" style="gap:8px;align-items:center">
            <h3>Player statistics</h3>
            ${select('intlsrole', [['', 'All roles'], ...ROLES.map(r => [r, roleLabel(r)])], roleF)}
            ${select('intlsteam', clubOpts, teamF)}
          </div>
          <span class="meta">${filtPlayers.length} players</span>
        </div>
        <div class="wc-body">${filtPlayers.length ? table(`intl-pl-${compKey}`, [
          { key: 'name', label: 'Player', fmt: r => `<span class="tm">${sprite(r.p.id, r.cl?.color ?? '#556', 20)} ${flagIcon(nationalityOf(r.p), 15)} ${pLink(r.p)} <span class="dim small">${esc(r.club)}</span></span>` },
          { key: 'role', label: 'Role', fmt: r => `<span class="dim small">${ROLE_SHORT[r.role] ?? r.role}</span>` },
          { key: 'gp', label: 'GP', n: 1 },
          { key: 'wl', label: 'W-L', n: 1, fmt: r => `<span class="num dim">${r.w}-${r.l}</span>` },
          { key: 'kda', label: 'KDA', n: 1, fmt: r => `<span class="num">${r.kda.toFixed(1)}</span>` },
          { key: 'kpg', label: 'K/G', n: 1, fmt: r => `<span class="num dim">${r.kpg.toFixed(1)}</span>` },
          { key: 'dpm', label: 'DPM', n: 1, fmt: r => `<span class="num dim">${r.dpm}</span>` },
          { key: 'rating', label: 'Rtg', n: 1, fmt: r => `<b class="num">${r.rating.toFixed(1)}</b>` },
          { key: 'mvp', label: 'MVP', n: 1, fmt: r => `<span class="num gold">${r.mvp || '–'}</span>` },
        ], filtPlayers, { me: r => !!(u && r.p.teamId === u.id), defaultSort: { key: 'rating', dir: -1 }, limit: 160 }) : empty('No player stats yet', 'Tournament statistics populate once Group Stage matches begin.')}</div>
      </section>
      <section class="card">
        <div class="ch"><h3>Champion meta</h3><span class="meta">${champMeta.length} contested</span></div>
        <div class="wc-body">${champMeta.length ? table(`intl-ch-${compKey}`, [
          { key: 'name', label: 'Champion', fmt: r => `<span class="tm">${champSprite(r.id, 20)} <b>${esc(r.name)}</b></span>` },
          { key: 'picks', label: 'P', n: 1 },
          { key: 'bans', label: 'B', n: 1 },
          { key: 'pres', label: 'Pres%', n: 1, fmt: r => `<b class="num">${Math.round(r.pres)}%</b>` },
          { key: 'wr', label: 'Win%', n: 1, fmt: r => (r.wr >= 0 ? `<span class="num ${r.wr >= 55 ? 'good' : r.wr <= 45 ? 'bad' : ''}">${Math.round(r.wr)}%</span>` : '<span class="dim">–</span>') },
        ], champMeta, { defaultSort: { key: 'pres', dir: -1 }, limit: 80 }) : empty('No drafts yet', 'Champion picks and bans appear once games are played.')}</div>
      </section>
    </div>`;
  } else if (view === 'history') {
    const pastComps = Object.values(W.comps ?? {})
      .filter(x => x && x.kind === 'intl' && x.event === ev && x.done && x.champion)
      .sort((a, b) => b.year - a.year);
    const clubTally = new Map();
    const regTally = new Map();
    for (const pc of pastComps) {
      const ch = team(W, pc.champion), ru = pc.final?.loser ? team(W, pc.final.loser) : null;
      if (ch) {
        const e = clubTally.get(ch.id) ?? { t: ch, titles: 0, finals: 0 };
        e.titles++; e.finals++; clubTally.set(ch.id, e);
        const re = regTally.get(ch.region) ?? { region: ch.region, titles: 0, finals: 0 };
        re.titles++; re.finals++; regTally.set(ch.region, re);
      }
      if (ru) {
        const e = clubTally.get(ru.id) ?? { t: ru, titles: 0, finals: 0 };
        e.finals++; clubTally.set(ru.id, e);
        const re = regTally.get(ru.region) ?? { region: ru.region, titles: 0, finals: 0 };
        re.finals++; regTally.set(ru.region, re);
      }
    }
    const clubRows = [...clubTally.values()].sort((a, b) => b.titles - a.titles || b.finals - a.finals);
    const regRows = [...regTally.values()].sort((a, b) => b.titles - a.titles || b.finals - a.finals);

    bodyHtml = `<div class="wc-grid wc-grid-medals">
      <div class="wc-col">
        ${card(`${evName} roll of honour`, `${pastComps.length} edition${pastComps.length === 1 ? '' : 's'}`, `<div class="wc-body">${pastComps.length ? `<table>
          <thead><tr><th>Year</th><th>Champion</th><th>Final</th><th>Finals MVP</th></tr></thead>
          <tbody>${pastComps.map(pc => {
            const ch = team(W, pc.champion), ru = pc.final?.loser ? team(W, pc.final.loser) : null;
            const fm = pc.finalsMvp ? W.players[pc.finalsMvp] : null;
            return `<tr class="${u && ch?.id === u.id ? 'me' : ''}">
              <td class="num"><b>${pc.year}</b></td>
              <td>${ch ? tLink(ch) : '—'} <span class="dim small">${esc(REGION_INFO[ch?.region]?.tag ?? '')}</span></td>
              <td class="small dim">${ru && pc.final?.score ? `${pc.final.score[0]}–${pc.final.score[1]} vs ${esc(ru.tag)}` : '—'}</td>
              <td class="small">${fm ? pLink(fm) : '—'}</td>
            </tr>`;
          }).join('')}</tbody>
        </table>` : empty('No past champions yet', `Completed ${evName} editions will be archived here.`)}</div>`)}
      </div>
      <div class="wc-col">
        ${card('Titles by club', `${clubRows.length} finalists`, `<div class="wc-body">${clubRows.length ? `<table>
          <thead><tr><th>#</th><th>Club</th><th>Region</th><th class="n">🏆</th><th class="n">Finals</th></tr></thead>
          <tbody>${clubRows.map((x, i) => `<tr class="${u && x.t.id === u.id ? 'me' : ''}">
            <td class="num dim">${i + 1}</td>
            <td>${tLink(x.t)}</td>
            <td class="small dim">${esc(REGION_INFO[x.t.region]?.tag ?? '')}</td>
            <td class="n num gold"><b>${x.titles || '–'}</b></td>
            <td class="n num dim">${x.finals}</td>
          </tr>`).join('')}</tbody>
        </table>` : '<span class="dim small">No finals played yet.</span>'}</div>`)}
        ${card('Regional honours', `${regRows.length} regions`, `<div class="wc-body">${regRows.length ? `<table>
          <thead><tr><th>Region</th><th class="n">Titles</th><th class="n">Finals</th></tr></thead>
          <tbody>${regRows.map(x => `<tr>
            <td><b>${esc(REGION_INFO[x.region]?.league ?? x.region)}</b> <span class="dim small">${esc(x.region)}</span></td>
            <td class="n num gold"><b>${x.titles || '–'}</b></td>
            <td class="n num dim">${x.finals}</td>
          </tr>`).join('')}</tbody>
        </table>` : '<span class="dim small">No regional honours recorded yet.</span>'}</div>`, 'wc-pi-card')}
      </div>
    </div>`;
  } else if (!c) {
    // Pre-tournament 3-column Hub
    const pastChamps = (W.champions ?? []).filter(x => x.comp === evName).slice().reverse();
    const totalSlots = REGIONS.reduce((n, r) => n + (quotaMap[r] ?? 0), 0);
    const quotaText = REGIONS.map(r => `${REGION_INFO[r].tag} ${quotaMap[r]}`).join(' · ');
    bodyHtml = `<div class="wc-grid wc-grid-hub">
      <div class="wc-col">
        ${card(`${year} ${evName} format`, isVernal ? 'Starts 6 May' : 'Starts 1 October', `<div class="wc-body">
          <div class="wc-sched">
            ${isSwiss ? (isVernal ? `
              <div class="wc-sched-row"><span class="pill">Qualification</span><div><b>${totalSlots} Clubs by Regional Quota</b><div class="dim small">${quotaText} from Spring playoffs &amp; standings.</div></div></div>
              <div class="wc-sched-row"><span class="pill">May 6–14</span><div><b>Swiss Stage (16 Clubs · 3W Advance / 3L Elim)</b><div class="dim small">5 rounds with rematch protection &amp; inter-region draw. Bo1 standard; Bo3 for advancement (2-x) &amp; elimination (x-2). Top 8 advance.</div></div></div>
              <div class="wc-sched-row"><span class="pill hi">Mid-May</span><div><b>8-Team Double Elimination Playoffs (All Bo5)</b><div class="dim small">Upper &amp; Lower brackets. All 8 Swiss qualifiers start in Upper Quarterfinals.</div></div></div>
            ` : `
              <div class="wc-sched-row"><span class="pill">Qualification</span><div><b>${totalSlots} Clubs by Regional Quota</b><div class="dim small">${quotaText} from Summer playoffs &amp; standings.</div></div></div>
              <div class="wc-sched-row"><span class="pill">Oct 1–9</span><div><b>Swiss Stage (32 Clubs · 3W Advance / 3L Elim)</b><div class="dim small">5 rounds with rematch protection &amp; inter-region draw. Bo1 standard; Bo3 for advancement (2-x) &amp; elimination (x-2). Top 16 advance.</div></div></div>
              <div class="wc-sched-row"><span class="pill hi">Mid-Oct</span><div><b>16-Team Double Elimination Playoffs</b><div class="dim small">Seeds #1–8 start Upper QF (Bo5); Seeds #9–16 start Lower R1 (Bo3). All later series Bo5.</div></div></div>
            `) : (isVernal ? `
              <div class="wc-sched-row"><span class="pill">Qualification</span><div><b>10 Clubs (2 per region)</b><div class="dim small">Spring Split Champion and Runner-Up from LCK, LPL, LEC, LCS, and LCP.</div></div></div>
              <div class="wc-sched-row"><span class="pill">May 6–12</span><div><b>Group Stage (2 Groups of 5 · Bo1)</b><div class="dim small">Single round-robin per group. Top 2 in each group advance to Knockouts.</div></div></div>
              <div class="wc-sched-row"><span class="pill hi">Mid-May</span><div><b>Semifinals &amp; Grand Final (Bo5)</b><div class="dim small">4-club Bo5 bracket. Champion earns reputation +6 and Crown of the Split.</div></div></div>
            ` : `
              <div class="wc-sched-row"><span class="pill">Qualification</span><div><b>15 Clubs by Regional Quota</b><div class="dim small">${quotaText} from Summer playoffs &amp; standings.</div></div></div>
              <div class="wc-sched-row"><span class="pill">Oct 1–10</span><div><b>Group Stage (3 Groups of 5 · Bo1)</b><div class="dim small">Top 2 per group plus the 2 best 3rd-place clubs advance to Top 8.</div></div></div>
              <div class="wc-sched-row"><span class="pill hi">Mid-Oct</span><div><b>Quarterfinals → Semifinals → Grand Final (Bo5)</b><div class="dim small">8-club Bo5 knockout bracket for the Grand Convergence Crown.</div></div></div>
            `)}
          </div>
          <p class="dim small mt" style="margin-bottom:0">Qualification locks once the ${isVernal ? 'Spring' : 'Summer'} regional playoffs conclude.</p>
        </div>`)}
      </div>
      <div class="wc-col">
        ${card(`Projected qualifiers (${projected.length})`, `<button class="btn-link small" data-intlview="teams">Inspect squads ▸</button>`, `<div class="wc-body">${projected.length ? `<table>
          <thead><tr><th>#</th><th>Club</th><th>Region</th><th class="n">STR</th><th>Status</th></tr></thead>
          <tbody>${projected.map((x, i) => `<tr class="${u && x.t.id === u.id ? 'me' : ''}">
            <td class="num dim">${i + 1}</td>
            <td>${teamBtn(x.t.id, { size: 16 })}</td>
            <td class="small dim">${esc(REGION_INFO[x.region]?.tag ?? '')} #${x.seed}</td>
            <td class="n num"><b>${strength(W, x.t)}</b></td>
            <td><span class="tag ${x.locked ? 'good' : 'blue'}">${x.locked ? 'Qualified' : 'Projected'}</span></td>
          </tr>`).join('')}</tbody>
        </table>` : '<span class="dim small">Standings will populate once the split begins.</span>'}</div>`)}
      </div>
      <div class="wc-col">
        ${card('Past champions', `<button class="btn-link small" data-intlview="history">Full history ▸</button>`, `<div class="wc-body">${pastChamps.length ? `<table>
          <thead><tr><th>Year</th><th>Champion</th><th>Region</th></tr></thead>
          <tbody>${pastChamps.slice(0, 6).map(x => {
            const ch = team(W, x.teamId);
            return `<tr class="${u && ch?.id === u.id ? 'me' : ''}">
              <td class="num"><b>${x.year}</b></td>
              <td>${ch ? tLink(ch) : esc(x.team)}</td>
              <td class="small dim">${esc(REGION_INFO[ch?.region]?.tag ?? '')}</td>
            </tr>`;
          }).join('')}</tbody>
        </table>` : `<span class="dim small">No previous ${evName} champions recorded yet.</span>`}</div>`, 'wc-pi-card')}
        ${card('International news', '<a href="#/inbox">Inbox ▸</a>', `<div class="wc-body">${newsFeed.length
          ? `<div class="lg-news">${newsFeed.slice(0, 5).map(m => `<a class="lg-news-item" href="#/inbox"><div class="row between small"><b class="lg-ntitle">${esc(m.title)}</b><span class="dim">${fmtDate(m.year, m.day)}</span></div><div class="dim small lg-nbody">${esc(m.body)}</div></a>`).join('')}</div>`
          : `<span class="dim small">${evName} stories appear once the tournament gets underway.</span>`}</div>`)}
      </div>
    </div>`;
  } else {
    // Active or completed 3-column Hub
    const advCutoff = 2;
    const stageCard = c.swiss ? card(
      `Swiss stage · ${c.matches ? 'Complete' : `Round ${c.swiss.round || 1}/5`}`,
      `<button class="btn-link small" data-intlview="teams">All ${c.teams.length} rosters ▸</button>`,
      `<div class="wc-body">
        <table class="wc-grp-tbl">
          <thead><tr><th>#</th><th>Club</th><th class="n">W-L</th><th class="n" title="Buchholz (sum of opponents' W-L diff)">Bch</th><th class="n" title="Game differential">GD</th><th></th></tr></thead>
          <tbody>${swissRows.map((x, idx) => {
            const info = swissRowOfId.get(x.id);
            const gd = (x.gw ?? 0) - (x.gl ?? 0);
            const rowCls = `${u && x.id === u.id ? 'me' : ''} ${info?.tier === 'upper' || info?.tier === 'adv' ? 'wc-adv' : info?.tier === 'lower' ? 'wc-lower' : info?.tier === 'elim' ? 'wc-elim' : ''}`;
            const tagHtml = info?.tier === 'upper'
              ? '<span class="tag good">Upper</span>'
              : info?.tier === 'lower'
                ? '<span class="tag blue">Lower</span>'
                : info?.tier === 'adv'
                  ? '<span class="tag good">Adv</span>'
                  : info?.tier === 'elim'
                    ? '<span class="tag bad">Elim</span>'
                    : '<span class="dim small">–</span>';
            return `<tr class="${rowCls}">
              <td class="num dim" style="width:20px">${idx + 1}</td>
              <td>${teamBtn(x.id, { compact: false, showReg: true, size: 15 })}</td>
              <td class="n num"><b>${x.w}-${x.l}</b></td>
              <td class="n num small ${x.buchholz > 0 ? 'good' : x.buchholz < 0 ? 'bad' : 'dim'}">${x.buchholz >= 0 ? '+' : ''}${x.buchholz}</td>
              <td class="n num small ${gd > 0 ? 'good' : gd < 0 ? 'bad' : 'dim'}">${gd >= 0 ? '+' : ''}${gd}</td>
              <td class="n">${tagHtml}</td>
            </tr>`;
          }).join('')}</tbody>
        </table>
        <p class="dim small mt" style="margin-bottom:0">${is32 ? '3 wins advance (#1–8 Upper QF · #9–16 Lower R1) · 3 losses eliminated · Bch = Buchholz tiebreaker.' : '3 wins advance to Double Elim Playoffs · 3 losses eliminated · Bch = Buchholz tiebreaker.'}</p>
      </div>`
    ) : card(
      'Group stage',
      `<button class="btn-link small" data-intlview="teams">All ${c.teams.length} rosters ▸</button>`,
      `<div class="wc-body"><div class="wc-groups-grid intl-groups-stack">${(c.groups ?? []).map(g => {
        const rows = sortedTable(g.table);
        return `<div class="wc-grp">
          <div class="wc-grp-head"><b>${esc(g.name)}</b><span class="dim small">W-L / K-D</span></div>
          <table class="wc-grp-tbl"><tbody>${rows.map((x, i) => {
            const kd = x.k - x.d;
            const adv = i < advCutoff;
            return `<tr class="${u && x.id === u.id ? 'me' : ''} ${adv ? 'wc-adv' : ''}">
              <td class="num dim" style="width:16px">${i + 1}</td>
              <td>${teamBtn(x.id, { compact: false, showReg: true, size: 15 })}</td>
              <td class="n num"><b>${x.w}-${x.l}</b></td>
              <td class="n num small ${kd > 0 ? 'good' : kd < 0 ? 'bad' : 'dim'}">${kd >= 0 ? '+' : ''}${kd}</td>
            </tr>`;
          }).join('')}</tbody></table>
        </div>`;
      }).join('')}</div>${!isVernal ? '<p class="dim small mt" style="margin-bottom:0">Top 2 in each group plus the 2 best 3rd-place clubs advance to Quarterfinals.</p>' : ''}</div>`
    );

    // Knockouts / Double Elimination snapshot
    const resolveKo = src => {
      if (!c || !src) return null;
      if (src[0] === 'S') return c.seeds?.[+src.slice(1) - 1] ?? null;
      const m = c.matches?.find(x => x.id === src.slice(2));
      const s = m?.sid ? W.series[m.sid] : null;
      if (!s?.winner) return null;
      return src[0] === 'W' ? s.winner : (s.winner === s.a ? s.b : s.a);
    };
    const koBox = m => {
      const s = m.sid ? W.series[m.sid] : null;
      const aId = s ? s.a : resolveKo(m.a);
      const bId = s ? s.b : resolveKo(m.b);
      const rep = s?.games?.length ? `<a class="small" href="#/report/${s.games.at(-1)}">Report ▸</a>` : `<span class="dim small">${s ? fmtDate(year, s.day, { day: 'numeric', month: 'short' }) : fmtDate(year, m.day, { day: 'numeric', month: 'short' })}</span>`;
      const isFinal = m.id === 'F' || m.id === 'GF';
      return `<div class="wc-ko-box ${isFinal ? 'wc-ko-final' : ''}">
        <div class="row between small dim"><span>${esc(m.label)}</span>${rep}</div>
        <div class="wc-ko-row small ${s?.winner && s.winner === aId ? 'good' : s?.winner ? 'dim' : ''}">${teamBtn(aId, { compact: !isFinal, size: 14 })}<b class="num">${s ? (s.wins[aId] ?? 0) : '–'}</b></div>
        <div class="wc-ko-row small ${s?.winner && s.winner === bId ? 'good' : s?.winner ? 'dim' : ''}">${teamBtn(bId, { compact: !isFinal, size: 14 })}<b class="num">${s ? (s.wins[bId] ?? 0) : '–'}</b></div>
      </div>`;
    };

    let koCard = '';
    if (c.matches?.length && c.swiss) {
      const keyIds = ['US1', 'US2', 'UF', 'LS1', 'LF', 'GF'];
      const keyMatches = keyIds.map(id => c.matches.find(m => m.id === id)).filter(Boolean);
      const upperSide = keyMatches.filter(m => m.id.startsWith('U'));
      const lowerSide = keyMatches.filter(m => m.id.startsWith('L') || m.id === 'GF');
      koCard = card(
        'Double Elimination Playoffs',
        `<button class="btn-link small" data-intlview="bracket">Full bracket ▸</button>`,
        `<div class="wc-body" style="overflow:visible">${champBanner}<div class="wc-ko-cols">
          <div class="wc-ko-col"><span class="caps dim small">Upper Bracket</span>${upperSide.map(koBox).join('')}</div>
          <div class="wc-ko-col"><span class="caps dim small">Lower &amp; Grand Final</span>${lowerSide.map(koBox).join('')}</div>
        </div></div>`,
        'wc-pi-card'
      );
    } else if (c.matches?.length) {
      const qfs = c.matches.filter(m => m.id.startsWith('QF'));
      const sfs = c.matches.filter(m => m.id.startsWith('SF'));
      const fin = c.matches.filter(m => m.id === 'F' || m.id === 'GF');
      koCard = card('Knockout bracket', `<button class="btn-link small" data-intlview="bracket">Full bracket ▸</button>`, `<div class="wc-body" style="overflow:visible">${champBanner}<div class="wc-ko-cols">
        ${qfs.length ? `<div class="wc-ko-col"><span class="caps dim small">Quarterfinals</span>${qfs.map(koBox).join('')}</div>` : ''}
        <div class="wc-ko-col"><span class="caps dim small">Semifinals</span>${sfs.map(koBox).join('')}${qfs.length ? `<span class="caps dim small mt">Grand Final</span>${fin.map(koBox).join('')}` : ''}</div>
        ${!qfs.length ? `<div class="wc-ko-col"><span class="caps dim small">Grand Final</span>${fin.map(koBox).join('')}</div>` : ''}
      </div></div>`, 'wc-pi-card');
    } else if (c.swiss?.rounds?.length) {
      const curR = c.swiss.rounds.at(-1);
      koCard = card(
        `Swiss Round ${curR.round} Draw`,
        `${fmtDate(year, curR.day, { day: 'numeric', month: 'short' })} · ${curR.buckets.reduce((n, b) => n + b.sids.length, 0)} series`,
        `<div class="wc-body"><div class="intl-buckets">${curR.buckets.map(b => {
          const done = b.sids.filter(id => W.series[id]?.winner).length;
          const bCls = b.tag === 'Decider' ? 'gold' : b.tag === 'Advancement' ? 'good' : b.tag === 'Elimination' ? 'bad' : '';
          return `<div class="intl-bkt"><div class="row between small"><b>${esc(b.record)} Pool</b><span class="tag ${bCls}">Bo${b.bo} · ${esc(b.tag)}</span></div><div class="dim small">${done}/${b.sids.length} completed</div></div>`;
        }).join('')}</div></div>`,
        'wc-pi-card'
      );
    }

    const matchesFeedCard = card(
      'Matches & results',
      `<button class="btn-link small" data-intlview="matches">All ${allSeries.length} matches ▸</button>`,
      `<div class="wc-body">
        ${upcomingSeries.length ? `<h4 class="caps dim lg-h4">Upcoming</h4><table><tbody>${upcomingSeries.slice(0, koCard ? 4 : 7).map(s => seriesRow(s)).join('')}</tbody></table>` : ''}
        ${playedSeries.length ? `<h4 class="caps dim lg-h4 ${upcomingSeries.length ? 'mt' : ''}">Latest results</h4><table><tbody>${playedSeries.slice(0, koCard ? 5 : 8).map(s => seriesRow(s)).join('')}</tbody></table>` : (!upcomingSeries.length ? empty('No matches yet') : '')}
      </div>`
    );

    const topKda = pStats.slice().sort((a, b) => b.kda - a.kda)[0];
    const topKpg = pStats.slice().sort((a, b) => b.kpg - a.kpg)[0];
    const topDpm = pStats.slice().sort((a, b) => b.dpm - a.dpm)[0];
    const topChamps = champMeta.slice(0, 4);

    const leadersCard = card(
      'Tournament leaders',
      `<button class="btn-link small" data-intlview="stats">Full stats ▸</button>`,
      `<div class="wc-body">${pStats.length ? `<table><thead><tr><th>#</th><th>Player</th><th class="n">KDA</th><th class="n">Rtg</th><th class="n">MVP</th></tr></thead><tbody>
          ${pStats.slice(0, 5).map((x, i) => `<tr class="${u && x.p.teamId === u.id ? 'me' : ''}">
            <td class="num dim">${i + 1}</td>
            <td><span class="tm">${sprite(x.p.id, x.cl?.color ?? '#556', 18)} ${pLink(x.p)} <span class="dim small">${esc(x.club)}</span></span></td>
            <td class="n num dim">${x.kda.toFixed(1)}</td>
            <td class="n num"><b>${x.rating.toFixed(1)}</b></td>
            <td class="n num gold">${x.mvp || '–'}</td>
          </tr>`).join('')}
        </tbody></table>
        <div class="lg-stat-strip mt">
          ${topKda ? `<div class="kv small"><span>Best KDA</span><b>${pLink(topKda.p)} <span class="num good">${topKda.kda.toFixed(1)}</span></b></div>` : ''}
          ${topKpg ? `<div class="kv small"><span>Kills / game</span><b>${pLink(topKpg.p)} <span class="num">${topKpg.kpg.toFixed(1)}</span></b></div>` : ''}
          ${topDpm ? `<div class="kv small"><span>DMG / min</span><b>${pLink(topDpm.p)} <span class="num">${topDpm.dpm}</span></b></div>` : ''}
        </div>` : '<span class="dim small">Leaders update once tournament games begin.</span>'}
        ${topChamps.length ? `<div class="lg-champs mt"><span class="caps dim">Most contested</span><div class="row wrap" style="gap:5px;margin-top:4px">${topChamps.map(ch => `<span class="lg-ch">${champSprite(ch.id, 18)} <b>${esc(ch.name)}</b> <span class="dim num small">${Math.round(ch.pres)}%${ch.wr >= 0 ? ` · ${Math.round(ch.wr)}%W` : ''}</span></span>`).join('')}</div></div>` : ''}
      </div>`
    );

    const userInEvent = u && c.teams.includes(u.id);
    const uGrp = userInEvent ? groupRowOfId.get(u.id) : null;
    const uSw = userInEvent ? swissRowOfId.get(u.id) : null;
    const uSwLbl = uSw ? `Swiss #${uSw.rank} (${uSw.w}-${uSw.l}${swissTierLabel(uSw.tier) ? ` · ${swissTierLabel(uSw.tier)}` : ''})` : null;
    const myStatusBox = userInEvent ? `<div class="wc-callups">
      <span class="caps dim" style="font-size:10px">Your club's status</span>
      <div class="row between small" style="margin-top:3px"><b>${esc(u.name)}</b><span class="pill hi">${c.champion === u.id ? '🏆 Champions' : c.final?.loser === u.id ? '🥈 Runner-Up' : uSwLbl ? uSwLbl : uGrp ? `${uGrp.group} · #${uGrp.rank} (${uGrp.w}-${uGrp.l})` : 'Participating'}</span></div>
    </div>` : '';

    const newsCard = card(
      'Tournament news',
      '<a href="#/inbox">Inbox ▸</a>',
      `<div class="wc-body">${myStatusBox}${newsFeed.length
        ? `<div class="lg-news">${newsFeed.slice(0, 5).map(m => `<a class="lg-news-item" href="#/inbox"><div class="row between small"><b class="lg-ntitle">${esc(m.title)}</b><span class="dim">${fmtDate(m.year, m.day)}</span></div><div class="dim small lg-nbody">${esc(m.body)}</div></a>`).join('')}</div>`
        : `<span class="dim small">No ${evName} headlines yet.</span>`}</div>`
    );

    bodyHtml = `<div class="wc-grid wc-grid-hub">
      <div class="wc-col">${stageCard}</div>
      <div class="wc-col">${koCard || ''}${matchesFeedCard}</div>
      <div class="wc-col">${leadersCard}${newsCard}</div>
    </div>`;
  }

  el.innerHTML = `<div class="wc-dash">
    <div class="wc-head">
      <div class="row wrap" style="gap:10px;align-items:center">
        ${seg('event', [['vernal', EVENTS.vernal], ['convergence', EVENTS.convergence]], ev)}
        ${select('intlyear', years.map(y => [y, y]), year)}
        <span class="pill ${statusCls}">${statusText}</span>
      </div>
      <div class="chips">
        <button class="chip ${view === 'overview' ? 'on' : ''}" data-intlview="overview">Overview</button>
        <button class="chip ${view === 'bracket' ? 'on' : ''}" data-intlview="bracket">Bracket</button>
        <button class="chip ${view === 'matches' ? 'on' : ''}" data-intlview="matches">Matches${allSeries.length ? ` (${allSeries.length})` : ''}</button>
        <button class="chip ${view === 'teams' ? 'on' : ''}" data-intlview="teams">Teams${c ? ` (${c.teams.length})` : projected.length ? ` (${projected.length})` : ''}</button>
        <button class="chip ${view === 'stats' ? 'on' : ''}" data-intlview="stats">Stats</button>
        <button class="chip ${view === 'history' ? 'on' : ''}" data-intlview="history">History</button>
      </div>
    </div>
    ${bodyHtml}
  </div>`;

  wireTables(el, rr);
  fitBrackets(el);
  on(el, '[data-event]', 'click', b => { ui.event = b.dataset.event; ui.intlTeam = null; ui.intlMatchTeam = ''; ui.intlStatTeam = ''; rr(); });
  $('select[data-intlyear]', el)?.addEventListener('change', e => { ui.intlYear = +e.target.value; ui.intlTeam = null; rr(); });
  on(el, '[data-intlview]', 'click', b => { ui.intlView = b.dataset.intlview; rr(); });
  on(el, '[data-intlteam]', 'click', b => { ui.intlTeam = b.dataset.intlteam; ui.intlView = 'teams'; rr(); });
  on(el, '[data-intlmstage]', 'click', b => { ui.intlMatchStage = b.dataset.intlmstage; rr(); });
  $('select[data-intlmteam]', el)?.addEventListener('change', e => { ui.intlMatchTeam = e.target.value; rr(); });
  $('select[data-intlsrole]', el)?.addEventListener('change', e => { ui.intlStatRole = e.target.value; rr(); });
  $('select[data-intlsteam]', el)?.addEventListener('change', e => { ui.intlStatTeam = e.target.value; rr(); });
}

// ---------- Lanebound World Cup Hub ----------
function wcPlayerStat(p, year) {
  const a = p?.stats?.[`${year}-wc`], b = p?.stats?.[`${year}-wc-pi`];
  if (!a && !b) return null;
  const gp = (a?.gp ?? 0) + (b?.gp ?? 0);
  if (!gp) return null;
  const w = (a?.w ?? 0) + (b?.w ?? 0);
  const k = (a?.k ?? 0) + (b?.k ?? 0);
  const d = (a?.d ?? 0) + (b?.d ?? 0);
  const ast = (a?.a ?? 0) + (b?.a ?? 0);
  const dmg = (a?.dmg ?? 0) + (b?.dmg ?? 0);
  const mins = (a?.mins ?? 0) + (b?.mins ?? 0);
  const rating = (a?.rating ?? 0) + (b?.rating ?? 0);
  const mvp = (a?.mvp ?? 0) + (b?.mvp ?? 0);
  return {
    gp, w, l: gp - w, k, d, a: ast,
    kda: (k + ast) / Math.max(1, d),
    kpg: k / gp,
    dpm: mins > 0 ? Math.round(dmg / mins) : 0,
    rating: rating / gp,
    mvp,
  };
}

const fmtDurClock = secs => `${Math.floor(secs / 60)}:${String(Math.round(secs % 60)).padStart(2, '0')}`;

export function worldcup(el, W, u) {
  const wc = ensureWorldCup(W);
  const edYears = Object.keys(wc.editions).map(Number);
  const years = [...new Set([...edYears, W.year])].sort((a, b) => b - a);
  const year = ui.wcYear && years.includes(ui.wcYear) ? ui.wcYear : years[0];
  const ed = wc.editions[year] ?? null;
  const view = ui.wcView === 'tournament' ? 'overview' : (ui.wcView ?? 'overview');

  const rankings = nationalRankings(W);
  const rankByCountry = new Map(rankings.map(r => [r.country, r]));
  const field = selectWorldCupField(W);
  const userClubPids = new Set(u ? allPlayers(W, u).map(p => p.id) : []);
  const userClubCids = new Set(u ? Object.values(u.staff ?? {}).filter(Boolean).map(c => c.id) : []);

  const piComp = ed?.playInComp ? W.comps[ed.playInComp] : null;
  const comp = ed?.comp ? W.comps[ed.comp] : null;
  const wcCompKeys = new Set([piComp?.key, comp?.key].filter(Boolean));

  const nationById = id => {
    if (!id) return null;
    if (ed?.nations) {
      for (const n of Object.values(ed.nations)) if (n.id === id) return n;
    }
    return team(W, id);
  };
  const nationHasUser = country => {
    const n = ed?.nations?.[country];
    if (n) return (n.players ?? []).some(pid => userClubPids.has(pid)) || (n.coachId && userClubCids.has(n.coachId));
    return false;
  };
  const nationBtn = (country, { showTag = false, compact = false, size = 18 } = {}) => {
    const hasU = nationHasUser(country);
    const label = compact ? iso3Of(country) : country;
    return `<button type="button" class="wc-nlink" data-wcnation="${esc(country)}" title="Inspect ${esc(country)} national squad">${flagIcon(country, size)} <span>${esc(label)}</span>${showTag && !compact ? ` <span class="dim small">${esc(iso3Of(country))}</span>` : ''}${hasU ? '<span class="wc-udot" title="Includes your club\'s player or coach"></span>' : ''}</button>`;
  };

  // Group lookup by nation id & country
  const groupOfId = new Map();
  const groupRowOfId = new Map();
  for (const g of comp?.groups ?? []) {
    const rows = sortedTable(g.table);
    rows.forEach((r, idx) => {
      groupOfId.set(r.id, g.name);
      groupRowOfId.set(r.id, { group: g.name, rank: idx + 1, w: r.w, l: r.l, kd: r.k - r.d });
    });
  }

  // All World Cup series & games for this edition
  const stageOfSeries = s => {
    if (piComp && s.comp === piComp.key) return { key: 'playin', label: s.label || 'Play-In', cls: 'blue' };
    if (s.match) {
      const lbl = s.match === 'F' ? 'Final' : s.match.startsWith('SF') ? 'Semifinal' : s.match.startsWith('QF') ? 'Quarterfinal' : (s.label || 'Knockout');
      return { key: 'knockouts', label: lbl, cls: s.match === 'F' ? 'gold' : 'hi' };
    }
    const grp = groupOfId.get(s.a) ?? groupOfId.get(s.b) ?? 'Group';
    return { key: 'groups', label: grp, cls: '' };
  };
  const allWcSeries = wcCompKeys.size
    ? Object.values(W.series ?? {}).filter(s => s && wcCompKeys.has(s.comp))
    : [];
  const playedWcSeries = allWcSeries.filter(s => s.winner).sort((a, b) => b.day - a.day || b.id - a.id);
  const upcomingWcSeries = allWcSeries.filter(s => !s.winner).sort((a, b) => a.day - b.day || a.id - b.id);
  const allWcGames = wcCompKeys.size
    ? (W.games ?? []).filter(g => g && wcCompKeys.has(g.comp))
    : [];

  // Player stats for this edition
  const pStats = Object.values(W.players ?? {})
    .map(p => {
      const st = wcPlayerStat(p, year);
      if (!st) return null;
      const cl = p.teamId ? team(W, p.teamId) : null;
      const nat = nationalityOf(p);
      return {
        p, cl, id: p.id, name: p.name, nat, role: p.role,
        club: cl?.tag ?? 'FA',
        gp: st.gp, w: st.w, l: st.l, wl: st.w / st.gp,
        kda: st.kda, kpg: st.kpg, dpm: st.dpm, rating: st.rating, mvp: st.mvp,
      };
    })
    .filter(Boolean)
    .sort((a, b) => b.rating - a.rating || b.mvp - a.mvp || b.kda - a.kda);

  // Champion meta for this edition
  const cMap = {};
  for (const g of allWcGames) {
    for (const side of [0, 1]) {
      const won = (side === 0 ? g.blue : g.red) === g.winner;
      for (const cid of g.picks?.[side] ?? []) {
        const e = (cMap[cid] ??= { id: cid, name: CHAMPS[cid]?.name ?? cid, picks: 0, bans: 0, wins: 0 });
        e.picks++; if (won) e.wins++;
      }
      for (const cid of g.bans?.[side] ?? []) {
        const e = (cMap[cid] ??= { id: cid, name: CHAMPS[cid]?.name ?? cid, picks: 0, bans: 0, wins: 0 });
        e.bans++;
      }
    }
  }
  const totalWcGames = allWcGames.length;
  const champMeta = Object.values(cMap)
    .map(c => ({
      ...c,
      pres: totalWcGames ? ((c.picks + c.bans) / totalWcGames) * 100 : 0,
      wr: c.picks ? (c.wins / c.picks) * 100 : -1,
    }))
    .sort((a, b) => (b.picks + b.bans) - (a.picks + a.bans) || b.picks - a.picks || b.wr - a.wr);

  // World Cup news + club call-ups
  const wcNews = (W.inbox ?? [])
    .filter(m => m && (m.data?.kind === 'worldcup' || /world cup/i.test(m.title ?? '') || /world cup/i.test(m.body ?? '')))
    .sort((a, b) => (b.year - a.year) || (b.day - a.day) || (b.id - a.id));
  const yearNews = wcNews.filter(m => m.year === year);
  const newsFeed = (yearNews.length ? yearNews : wcNews).slice(0, 8);

  const myCallUps = [];
  if (ed?.nations && u) {
    for (const n of Object.values(ed.nations)) {
      for (const pid of n.players ?? []) {
        if (userClubPids.has(pid) && W.players[pid]) {
          myCallUps.push({ kind: 'player', p: W.players[pid], country: n.country, starter: (n.starters ?? []).includes(pid) });
        }
      }
      if (n.coachId && userClubCids.has(n.coachId) && W.coaches?.[n.coachId]) {
        myCallUps.push({ kind: 'coach', c: W.coaches[n.coachId], country: n.country });
      }
    }
  }

  // Helper to render a compact World Cup series row
  const wcSeriesRow = (s, { showStage = true, showMvp = false } = {}) => {
    const aN = nationById(s.a), bN = nationById(s.b);
    const st = stageOfSeries(s);
    const hasU = (aN && nationHasUser(aN.country)) || (bN && nationHasUser(bN.country));
    const score = s.winner
      ? `<b class="num">${s.wins?.[s.a] ?? 0}–${s.wins?.[s.b] ?? 0}</b>`
      : `<span class="dim small">Bo${s.bestOf}</span>`;
    const lastGid = s.games?.at(-1);
    const lastG = showMvp && lastGid ? allWcGames.find(g => g.id === lastGid) : null;
    const mvpP = lastG?.mvp ? W.players[lastG.mvp] : null;
    const rep = lastGid ? `<a class="small" href="#/report/${lastGid}">Report ▸</a>` : `<span class="dim small">${fmtDate(year, s.day)}</span>`;
    return `<tr class="${hasU ? 'me' : ''}">
      <td class="dim small" style="white-space:nowrap">${fmtDate(year, s.day, { day: 'numeric', month: 'short' })}</td>
      ${showStage ? `<td><span class="tag ${st.cls}">${esc(st.label)}</span></td>` : ''}
      <td class="${s.winner === s.a ? 'good' : s.winner ? 'dim' : ''}">${aN ? nationBtn(aN.country, { compact: true, size: 16 }) : '<span class="dim">TBD</span>'}</td>
      <td class="n" style="white-space:nowrap">${score}</td>
      <td class="${s.winner === s.b ? 'good' : s.winner ? 'dim' : ''}">${bN ? nationBtn(bN.country, { compact: true, size: 16 }) : '<span class="dim">TBD</span>'}</td>
      ${showMvp ? `<td class="small dim">${mvpP ? pLink(mvpP) : '—'}</td>` : ''}
      <td class="n" style="white-space:nowrap">${rep}</td>
    </tr>`;
  };

  // Status badge in header
  let statusText = 'Scheduled Nov 22', statusCls = '';
  if (ed) {
    if (ed.phase === 'done' && ed.champion) {
      statusText = `Champion: ${flagIcon(ed.champion, 16)} ${esc(ed.champion)}${ed.mvpName ? ` · MVP: ${esc(ed.mvpName)}` : ''}`;
      statusCls = 'hi';
    } else if (ed.phase === 'knockouts') statusText = 'Knockouts';
    else if (ed.phase === 'groups') statusText = 'Group Stage';
    else if (ed.phase === 'playin') statusText = 'Play-In';
    else if (ed.phase === 'coaches') statusText = 'Coaches appointed';
    else statusText = 'Active';
  }

  let bodyHtml = '';

  if (view === 'rosters') {
    // Build list of participating nations (active/completed edition or projected top 20)
    const nationList = [];
    const seen = new Set();
    const pushNation = (country, tier) => {
      if (!country || seen.has(country)) return;
      seen.add(country);
      const n = ed?.nations?.[country] ?? null;
      const rk = rankByCountry.get(country);
      const gInfo = n ? groupRowOfId.get(n.id) : null;
      nationList.push({ country, tier, n, rk, gInfo, hasU: nationHasUser(country) });
    };
    if (ed) {
      for (const g of comp?.groups ?? []) {
        for (const r of sortedTable(g.table)) {
          const n = nationById(r.id);
          if (n) pushNation(n.country, 'Main Event');
        }
      }
      for (const c of ed.autoQualified ?? []) pushNation(c, 'Auto-Qualified');
      for (const c of ed.playIn ?? []) pushNation(c, comp ? 'Play-In' : 'Play-In');
      for (const c of Object.keys(ed.nations ?? {})) pushNation(c, 'Participant');
    } else {
      for (const x of field.autoQualified) pushNation(x.country, 'Projected Auto-Q');
      for (const x of field.playIn) pushNation(x.country, 'Projected Play-In');
    }

    const selCountry = (ui.wcNation && seen.has(ui.wcNation))
      ? ui.wcNation
      : (nationList.find(x => x.hasU)?.country ?? nationList[0]?.country ?? 'South Korea');
    ui.wcNation = selCountry;

    const selItem = nationList.find(x => x.country === selCountry);
    const n = ed?.nations?.[selCountry] ?? null;
    const rk = rankByCountry.get(selCountry);
    const tag = n?.tag ?? iso3Of(selCountry);
    const macro = n?.macroRegion ?? macroRegionOf(selCountry);
    const color = n?.color ?? nationColor(selCountry);
    const coach = n?.coachId ? W.coaches?.[n.coachId] : (n?.staff?.head ?? (ed?.coaches?.[selCountry] ? W.coaches?.[ed.coaches[selCountry]] : null));
    if (coach) ensureCoach(coach, year);
    const clubOf = p => (p.teamId ? team(W, p.teamId) : null);

    let statusBadge = selItem?.tier ?? 'Eligible';
    if (ed?.champion === selCountry) statusBadge = '🏆 Champions';
    else if (ed?.runnerUp === selCountry) statusBadge = '🥈 Runner-Up';
    else if (selItem?.gInfo) statusBadge = `${selItem.gInfo.group} · #${selItem.gInfo.rank} (${selItem.gInfo.w}-${selItem.gInfo.l})`;

    let rosterHtml = '';
    if (n) {
      const pRow = (pid, roleKey) => {
        const p = W.players[pid];
        if (!p) return '';
        const cl = clubOf(p), st = wcPlayerStat(p, year);
        const ovRole = ROLES.includes(roleKey) ? roleKey : p.role;
        return `<tr class="${u && p.teamId === u.id ? 'me' : ''}">
          <td class="dim small">${ROLE_SHORT[roleKey] ?? roleKey}</td>
          <td><span class="tm">${sprite(p.id, color, 22)} ${pLink(p)}${u && p.teamId === u.id ? ' <span class="pill hi">Yours</span>' : ''}</span></td>
          <td>${cl ? tLink(cl) : '<span class="dim small">Free Agent</span>'}</td>
          <td class="n num">${p.age}</td>
          <td class="n num"><b>${overall(p, ovRole)}</b></td>
          <td class="n num dim">${st ? st.gp : '–'}</td>
          <td class="n num dim">${st ? `${st.w}-${st.l}` : '–'}</td>
          <td class="n num">${st ? st.kda.toFixed(1) : '–'}</td>
          <td class="n num dim">${st ? st.dpm : '–'}</td>
          <td class="n num"><b>${st ? st.rating.toFixed(1) : '–'}</b></td>
          <td class="n num gold">${st?.mvp || '–'}</td>
        </tr>`;
      };
      const startersHtml = (n.starters ?? []).map((pid, idx) => pRow(pid, ROLES[idx] ?? W.players[pid]?.role ?? 'Sub')).join('');
      const subsHtml = (n.subs ?? []).map(pid => pRow(pid, W.players[pid]?.role ?? 'Sub')).join('');
      rosterHtml = `<table>
        <thead><tr><th>Role</th><th>Player</th><th>Club</th><th class="n">Age</th><th class="n">OVR</th><th class="n">GP</th><th class="n">W-L</th><th class="n">KDA</th><th class="n">DPM</th><th class="n">Rtg</th><th class="n">MVP</th></tr></thead>
        <tbody>
          <tr class="group"><td colspan="11">Starting Five</td></tr>
          ${startersHtml}
          <tr class="group"><td colspan="11">Substitutes (${(n.subs ?? []).length})</td></tr>
          ${subsHtml || '<tr><td colspan="11" class="dim small">No substitutes selected.</td></tr>'}
        </tbody>
      </table>`;
    } else {
      const pool = Object.values(W.players ?? {})
        .filter(p => p && !p.retired && !isUnavailable(p) && nationalityOf(p) === selCountry)
        .sort((a, b) => overall(b) - overall(a))
        .slice(0, 12);
      rosterHtml = `<p class="dim small" style="margin:0 0 8px">Projected national pool · official 7-player squad is announced on 25 Nov.</p>
        <table>
          <thead><tr><th>Role</th><th>Player</th><th>Club</th><th class="n">Age</th><th class="n">OVR</th></tr></thead>
          <tbody>${pool.map(p => {
            const cl = clubOf(p);
            return `<tr class="${u && p.teamId === u.id ? 'me' : ''}">
              <td class="dim small">${ROLE_SHORT[p.role] ?? p.role}</td>
              <td><span class="tm">${sprite(p.id, color, 22)} ${pLink(p)}${u && p.teamId === u.id ? ' <span class="pill hi">Yours</span>' : ''}</span></td>
              <td>${cl ? tLink(cl) : '<span class="dim small">Free Agent</span>'}</td>
              <td class="n num">${p.age}</td>
              <td class="n num"><b>${overall(p)}</b></td>
            </tr>`;
          }).join('') || '<tr><td colspan="5" class="dim small">No eligible players found.</td></tr>'}</tbody>
        </table>`;
    }

    const nationMatches = n ? allWcSeries.filter(s => s.a === n.id || s.b === n.id).sort((a, b) => a.day - b.day) : [];

    bodyHtml = `<div class="wc-rosters-grid">
      <section class="card wc-rlist-card">
        <div class="ch"><h3>Nations</h3><span class="meta">${nationList.length} squads</span></div>
        <div class="wc-body" style="padding:6px">
          ${nationList.map(x => `<button type="button" class="wc-rlist-row ${x.country === selCountry ? 'on' : ''}" data-wcnation="${esc(x.country)}">
            <span class="tm">${flagIcon(x.country, 20)} <b>${esc(x.country)}</b>${x.hasU ? '<span class="wc-udot" title="Includes your club\'s player or coach"></span>' : ''}</span>
            <span class="dim small num">${x.gInfo ? `${x.gInfo.group.replace('Group ', 'G')} ${x.gInfo.w}-${x.gInfo.l}` : x.rk ? `#${x.rk.rank}` : esc(x.tier)}</span>
          </button>`).join('')}
        </div>
      </section>

      <div class="wc-col">
        <section class="card wc-roster-hero">
          <div class="row between wrap" style="gap:10px;align-items:center">
            <div class="row" style="gap:12px;align-items:center">
              <span class="wc-flag-lg">${flagIcon(selCountry, 42)}</span>
              <div>
                <div class="row wrap" style="gap:8px;align-items:baseline">
                  <h2 class="disp xl" style="margin:0">${esc(selCountry)}</h2>
                  <span class="pill">${esc(tag)}</span>
                  <span class="pill">${esc(macro)}</span>
                  <span class="pill hi">${esc(statusBadge)}</span>
                </div>
                <div class="small dim" style="margin-top:2px">World Rank <b>#${rk?.rank ?? '—'}</b>${rk ? ` · Strength ${rk.strength.toFixed(1)} · 3Y Pts ${rk.points}` : ''}${n ? ` · Squad OVR ${n.rep}` : ''}</div>
              </div>
            </div>
            <div class="wc-coach-inline">
              <span class="caps dim small">Head Coach</span>
              <div>${coach ? `<b>${cLink(coach)}</b> <span class="num small dim">(${roleRating(coach, 'head')}/20)</span>${coach.style ? `<div class="small dim">${esc(styleLine(coach.style))}</div>` : ''}` : '<span class="dim small">To be appointed (22 Nov)</span>'}</div>
            </div>
          </div>
        </section>

        ${card(n ? `${selCountry} official squad` : `${selCountry} projected pool`, n ? `${(n.starters ?? []).length} starters · ${(n.subs ?? []).length} subs` : 'Top eligible players', `<div class="wc-body">${rosterHtml}</div>`)}

        ${n ? card(`${selCountry} tournament matches`, `${nationMatches.length} series`, `<div class="wc-body">${nationMatches.length
          ? `<table><tbody>${nationMatches.map(s => wcSeriesRow(s, { showStage: true, showMvp: true })).join('')}</tbody></table>`
          : '<span class="dim small">No matches scheduled yet.</span>'}</div>`, 'wc-pi-card') : ''}
      </div>
    </div>`;
  } else if (view === 'matches') {
    const stageF = ui.wcMatchStage ?? 'all';
    const natF = ui.wcMatchNation ?? '';
    const natOpts = [['', 'All nations'], ...(ed ? Object.keys(ed.nations ?? {}).sort() : []).map(c => [c, c])];
    const matchFilter = s => {
      if (stageF !== 'all' && stageOfSeries(s).key !== stageF) return false;
      if (natF) {
        const aN = nationById(s.a), bN = nationById(s.b);
        if (aN?.country !== natF && bN?.country !== natF) return false;
      }
      return true;
    };
    const filtUp = upcomingWcSeries.filter(matchFilter);
    const filtDone = playedWcSeries.filter(matchFilter);

    bodyHtml = `<div class="wc-filters">
      <div class="chips">
        ${[['all', 'All stages'], ['playin', 'Play-In'], ['groups', 'Group Stage'], ['knockouts', 'Knockouts']].map(([k, lbl]) =>
          `<button class="chip ${stageF === k ? 'on' : ''}" data-wcmstage="${k}">${lbl}</button>`
        ).join('')}
      </div>
      ${ed ? select('wcmnat', natOpts, natF) : ''}
      <span class="sp"></span>
      <span class="dim small">${filtDone.length} played · ${filtUp.length} upcoming</span>
    </div>
    <div class="wc-grid wc-grid-matches">
      ${card('Upcoming fixtures', `${filtUp.length} scheduled`, `<div class="wc-body">${filtUp.length
        ? `<table><thead><tr><th>Date</th><th>Stage</th><th>Nation</th><th class="n">Fmt</th><th>Nation</th><th></th></tr></thead><tbody>${filtUp.map(s => wcSeriesRow(s, { showStage: true })).join('')}</tbody></table>`
        : empty('No upcoming fixtures', ed ? 'All matching fixtures have been completed.' : 'Fixtures are scheduled once the World Cup begins on Nov 27.')}</div>`)}
      ${card('Completed results', `${filtDone.length} finished`, `<div class="wc-body">${filtDone.length
        ? `<table><thead><tr><th>Date</th><th>Stage</th><th>Nation</th><th class="n">Score</th><th>Nation</th><th>MVP</th><th></th></tr></thead><tbody>${filtDone.map(s => wcSeriesRow(s, { showStage: true, showMvp: true })).join('')}</tbody></table>`
        : empty('No results yet', 'Completed Play-In, Group Stage, and Knockout series will appear here.')}</div>`)}
    </div>`;
  } else if (view === 'stats') {
    const roleF = ui.wcStatRole ?? '';
    const natF = ui.wcStatNation ?? '';
    const natSet = [...new Set(pStats.map(x => x.nat))].sort();
    const filtPlayers = pStats.filter(x => (!roleF || x.role === roleF) && (!natF || x.nat === natF));

    const avgDur = totalWcGames ? allWcGames.reduce((n, g) => n + (g.dur ?? 1800), 0) / totalWcGames : 0;
    const blueWins = allWcGames.filter(g => g.winner === g.blue).length;
    const fbGames = allWcGames.filter(g => g.fb === 0 || g.fb === 1);
    const fbWins = fbGames.filter(g => (g.fb === 0 && g.winner === g.blue) || (g.fb === 1 && g.winner === g.red)).length;
    const mvpLead = pStats[0] ?? null;
    const topChamp = champMeta[0] ?? null;

    bodyHtml = `<div class="wc-stat-kpis">
      <div class="card pp-kpi">
        <span class="caps dim">Tournament Games</span>
        <b class="disp xl num">${totalWcGames} <span class="dim small">games</span></b>
        <span class="pp-sub dim">${playedWcSeries.length} series finished · Avg ${avgDur ? fmtDurClock(avgDur) : '—'}</span>
      </div>
      <div class="card pp-kpi">
        <span class="caps dim">Side &amp; First Blood</span>
        <b class="disp xl num">${totalWcGames ? `${Math.round((blueWins / totalWcGames) * 100)}%` : '—'} <span class="dim small">Blue WR</span></b>
        <span class="pp-sub dim">${fbGames.length ? `First Blood win rate ${Math.round((fbWins / fbGames.length) * 100)}%` : 'Awaiting game data'}</span>
      </div>
      <div class="card pp-kpi">
        <span class="caps dim">MVP Race Leader</span>
        <b class="disp lg">${mvpLead ? `<span class="tm">${flagIcon(mvpLead.nat, 18)} ${pLink(mvpLead.p)}</span>` : '—'}</b>
        <span class="pp-sub dim">${mvpLead ? `Rtg ${mvpLead.rating.toFixed(1)} · ${mvpLead.kda.toFixed(1)} KDA · ${mvpLead.mvp} MVP` : 'No stats yet'}</span>
      </div>
      <div class="card pp-kpi">
        <span class="caps dim">Most Contested</span>
        <b class="disp lg">${topChamp ? `<span class="tm">${champSprite(topChamp.id, 20)} ${esc(topChamp.name)}</span>` : '—'}</b>
        <span class="pp-sub dim">${topChamp ? `${Math.round(topChamp.pres)}% pres · ${topChamp.picks}P / ${topChamp.bans}B${topChamp.wr >= 0 ? ` · ${Math.round(topChamp.wr)}% WR` : ''}` : 'No drafts yet'}</span>
      </div>
    </div>
    <div class="wc-grid wc-grid-stats">
      <section class="card">
        <div class="ch">
          <div class="row wrap" style="gap:8px;align-items:center">
            <h3>Player statistics</h3>
            ${select('wcsrole', [['', 'All roles'], ...ROLES.map(r => [r, roleLabel(r)])], roleF)}
            ${select('wcsnat', [['', 'All nations'], ...natSet.map(c => [c, c])], natF)}
          </div>
          <span class="meta">${filtPlayers.length} players</span>
        </div>
        <div class="wc-body">${filtPlayers.length ? table(`wc-pl-${year}`, [
          { key: 'name', label: 'Player', fmt: r => `<span class="tm">${flagIcon(r.nat, 16)} ${sprite(r.p.id, r.cl?.color ?? nationColor(r.nat), 20)} ${pLink(r.p)} <span class="dim small">${esc(r.club)}</span></span>` },
          { key: 'role', label: 'Role', fmt: r => `<span class="dim small">${ROLE_SHORT[r.role] ?? r.role}</span>` },
          { key: 'gp', label: 'GP', n: 1 },
          { key: 'wl', label: 'W-L', n: 1, fmt: r => `<span class="num dim">${r.w}-${r.l}</span>` },
          { key: 'kda', label: 'KDA', n: 1, fmt: r => `<span class="num">${r.kda.toFixed(1)}</span>` },
          { key: 'kpg', label: 'K/G', n: 1, fmt: r => `<span class="num dim">${r.kpg.toFixed(1)}</span>` },
          { key: 'dpm', label: 'DPM', n: 1, fmt: r => `<span class="num dim">${r.dpm}</span>` },
          { key: 'rating', label: 'Rtg', n: 1, fmt: r => `<b class="num">${r.rating.toFixed(1)}</b>` },
          { key: 'mvp', label: 'MVP', n: 1, fmt: r => `<span class="num gold">${r.mvp || '–'}</span>` },
        ], filtPlayers, { me: r => !!(u && r.p.teamId === u.id), defaultSort: { key: 'rating', dir: -1 }, limit: 160 }) : empty('No player stats yet', 'World Cup statistics populate once Play-In and Group Stage matches begin.')}</div>
      </section>
      <section class="card">
        <div class="ch"><h3>Champion meta</h3><span class="meta">${champMeta.length} contested</span></div>
        <div class="wc-body">${champMeta.length ? table(`wc-ch-${year}`, [
          { key: 'name', label: 'Champion', fmt: r => `<span class="tm">${champSprite(r.id, 20)} <b>${esc(r.name)}</b></span>` },
          { key: 'picks', label: 'P', n: 1 },
          { key: 'bans', label: 'B', n: 1 },
          { key: 'pres', label: 'Pres%', n: 1, fmt: r => `<b class="num">${Math.round(r.pres)}%</b>` },
          { key: 'wr', label: 'Win%', n: 1, fmt: r => (r.wr >= 0 ? `<span class="num ${r.wr >= 55 ? 'good' : r.wr <= 45 ? 'bad' : ''}">${Math.round(r.wr)}%</span>` : '<span class="dim">–</span>') },
        ], champMeta, { defaultSort: { key: 'pres', dir: -1 }, limit: 80 }) : empty('No drafts yet', 'Champion picks and bans appear once games are played.')}</div>
      </section>
    </div>`;
  } else if (view === 'medals') {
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
    // Pre-tournament 3-column Hub
    const contenders = u ? allPlayers(W, u)
      .filter(p => !p.retired)
      .map(p => ({ p, nat: nationalityOf(p), rk: rankByCountry.get(nationalityOf(p)), ov: overall(p) }))
      .filter(x => x.rk && x.rk.rank <= 24)
      .sort((a, b) => b.ov - a.ov)
      .slice(0, 8) : [];

    bodyHtml = `<div class="wc-grid wc-grid-hub">
      <div class="wc-col">
        ${card(`${year} World Cup schedule &amp; format`, 'Nov 22 – Dec 16', `<div class="wc-body">
          <div class="wc-sched">
            <div class="wc-sched-row"><span class="pill">Nov 22</span><div><b>National Head Coaches Appointed</b><div class="dim small">Federations select top regional coaches for the 20 participating nations.</div></div></div>
            <div class="wc-sched-row"><span class="pill">Nov 25</span><div><b>National Squads Announced</b><div class="dim small">Each coach picks 5 starters + 2 subs tailored to their tactical style.</div></div></div>
            <div class="wc-sched-row"><span class="pill">Nov 27–28</span><div><b>Play-In Qualifiers (4 × Bo3)</b><div class="dim small">8 contenders (#13–#20) battle for the final 4 Group Stage berths.</div></div></div>
            <div class="wc-sched-row"><span class="pill">Dec 1–5</span><div><b>Group Stage (16 Nations · Bo1)</b><div class="dim small">4 groups of 4. Top 2 in each group advance to Knockouts.</div></div></div>
            <div class="wc-sched-row"><span class="pill hi">Dec 8–16</span><div><b>Knockouts &amp; Grand Final (Bo5)</b><div class="dim small">Quarterfinals (Dec 8–9) → Semifinals (Dec 12–13) → Grand Final (Dec 16).</div></div></div>
          </div>
          <p class="dim small mt" style="margin-bottom:0">Quotas: <b>APAC 5 · EMEA 4 · AMERICAS 3</b>${field.defendingChampion ? ` · Defending: <b>${flagIcon(field.defendingChampion, 16)} ${esc(field.defendingChampion)}</b>` : ''}.</p>
        </div>`)}
        ${card('Projected Play-In', '8 nations · 4 × Bo3', `<div class="wc-body"><div class="wc-pi-grid">
          ${field.pairings.map(([a, b], i) => `<div class="wc-pi-box">
            <div class="row between small dim"><span>Play-In ${i + 1}</span><span>Nov ${i < 2 ? '27' : '28'}</span></div>
            <div class="row between small">${nationBtn(a.country, { compact: true })}<span class="num dim">#${a.rank}</span></div>
            <div class="row between small">${nationBtn(b.country, { compact: true })}<span class="num dim">#${b.rank}</span></div>
          </div>`).join('')}
        </div></div>`, 'wc-pi-card')}
      </div>
      <div class="wc-col">
        ${card('Projected auto-qualifiers (12)', '<button class="btn-link small" data-wcview="rosters">Browse all rosters ▸</button>', `<div class="wc-body"><table>
          <thead><tr><th>#</th><th>Nation</th><th>Reg</th><th class="n">STR</th><th class="n">Pts</th><th class="n">Score</th></tr></thead>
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
      <div class="wc-col">
        ${card('Your club\'s national contenders', `${contenders.length} players`, `<div class="wc-body">${contenders.length
          ? `<table><thead><tr><th>Player</th><th>Nation</th><th class="n">Role</th><th class="n">OVR</th></tr></thead><tbody>${contenders.map(x => `<tr>
            <td><span class="tm">${sprite(x.p.id, u.color, 20)} ${pLink(x.p)}</span></td>
            <td>${nationBtn(x.nat, { compact: true, size: 16 })}</td>
            <td class="n dim small">${ROLE_SHORT[x.p.role] ?? x.p.role}</td>
            <td class="n num"><b>${x.ov}</b></td>
          </tr>`).join('')}</tbody></table>`
          : '<span class="dim small">Players from eligible nations appear here.</span>'}</div>`)}
        ${card('World Cup news', '<a href="#/inbox">Inbox ▸</a>', `<div class="wc-body">${newsFeed.length
          ? `<div class="lg-news">${newsFeed.slice(0, 5).map(m => `<a class="lg-news-item" href="#/inbox"><div class="row between small"><b class="lg-ntitle">${esc(m.title)}</b><span class="dim">${fmtDate(m.year, m.day)}</span></div><div class="dim small lg-nbody">${esc(m.body)}</div></a>`).join('')}</div>`
          : '<span class="dim small">World Cup headlines arrive once coaches and squads are announced in November.</span>'}</div>`)}
      </div>
    </div>`;
  } else {
    // Active or completed 3-column World Cup Hub (Groups + Bracket/Matches + Leaders/News)
    const piStrip = piComp?.matches?.length ? card(
      'Play-In qualifiers',
      piComp.done ? 'Complete · 4 advanced' : '4 × Bo3 · Nov 27–28',
      `<div class="wc-pi-strip">${piComp.matches.map(m => {
        const s = m.sid ? W.series[m.sid] : null;
        const aN = nationById(s?.a ?? m.a), bN = nationById(s?.b ?? m.b);
        const rep = s?.games?.length ? `<a class="small" href="#/report/${s.games.at(-1)}">▸</a>` : `<span class="dim small">${s ? fmtDate(year, s.day, { day: 'numeric', month: 'short' }) : 'Bo3'}</span>`;
        return `<div class="wc-pi-box">
          <div class="row between small dim"><span>PI ${m.id.replace('PI', '')}</span>${rep}</div>
          <div class="row between small ${s?.winner === aN?.id ? 'good' : ''}">${aN ? nationBtn(aN.country, { compact: true, size: 15 }) : '<span class="dim">TBD</span>'}<b class="num">${s ? (s.wins[aN?.id] ?? 0) : '–'}</b></div>
          <div class="row between small ${s?.winner === bN?.id ? 'good' : ''}">${bN ? nationBtn(bN.country, { compact: true, size: 15 }) : '<span class="dim">TBD</span>'}<b class="num">${s ? (s.wins[bN?.id] ?? 0) : '–'}</b></div>
        </div>`;
      }).join('')}</div>`,
      'wc-pi-card'
    ) : '';

    const groupsCard = comp?.groups?.length ? card(
      'Group stage',
      `<button class="btn-link small" data-wcview="rosters">All 16 rosters ▸</button>`,
      `<div class="wc-body"><div class="wc-groups-grid">${comp.groups.map(g => {
        const rows = sortedTable(g.table);
        return `<div class="wc-grp">
          <div class="wc-grp-head"><b>${esc(g.name)}</b><span class="dim small">W-L / K-D</span></div>
          <table class="wc-grp-tbl"><tbody>${rows.map((x, i) => {
            const n = nationById(x.id);
            const kd = x.k - x.d;
            return `<tr class="${i < 2 ? 'wc-adv' : ''}">
              <td class="num dim" style="width:16px">${i + 1}</td>
              <td>${n ? nationBtn(n.country, { size: 16 }) : esc(x.id)}</td>
              <td class="n num"><b>${x.w}-${x.l}</b></td>
              <td class="n num small ${kd > 0 ? 'good' : kd < 0 ? 'bad' : 'dim'}">${kd >= 0 ? '+' : ''}${kd}</td>
            </tr>`;
          }).join('')}</tbody></table>
        </div>`;
      }).join('')}</div></div>`
    ) : card(
      'Auto-qualified nations',
      `<button class="btn-link small" data-wcview="rosters">View rosters ▸</button>`,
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
      const aN = nationById(aId), bN = nationById(bId);
      const rep = s?.games?.length ? `<a class="small" href="#/report/${s.games.at(-1)}">Report ▸</a>` : `<span class="dim small">${s ? fmtDate(year, s.day, { day: 'numeric', month: 'short' }) : fmtDate(year, m.day, { day: 'numeric', month: 'short' })}</span>`;
      const isFinal = m.id === 'F';
      return `<div class="wc-ko-box ${isFinal ? 'wc-ko-final' : ''}">
        <div class="row between small dim"><span>${esc(m.label)}</span>${rep}</div>
        <div class="row between small ${s?.winner && s.winner === aId ? 'good' : s?.winner ? 'dim' : ''}">${aN ? nationBtn(aN.country, { compact: !isFinal, size: 16 }) : '<span class="dim">TBD</span>'}<b class="num">${s ? (s.wins[aId] ?? 0) : '–'}</b></div>
        <div class="row between small ${s?.winner && s.winner === bId ? 'good' : s?.winner ? 'dim' : ''}">${bN ? nationBtn(bN.country, { compact: !isFinal, size: 16 }) : '<span class="dim">TBD</span>'}<b class="num">${s ? (s.wins[bId] ?? 0) : '–'}</b></div>
      </div>`;
    };

    const champBanner = ed.phase === 'done' && ed.champion ? `<div class="wc-champ-hero">
      <div class="row" style="gap:10px;align-items:center">
        <span class="wc-flag-xl">${flagIcon(ed.champion, 44)}</span>
        <div>
          <span class="caps gold">${year} World Cup Champions</span>
          <div class="wc-champ-title">${nationBtn(ed.champion)}</div>
          <div class="small dim">${ed.runnerUp && comp?.final?.score ? `Defeated ${flagIcon(ed.runnerUp, 15)} ${esc(ed.runnerUp)} ${comp.final.score[0]}–${comp.final.score[1]}` : 'Grand Final Champions'}${ed.mvp && W.players[ed.mvp] ? ` · MVP: ${pLink(W.players[ed.mvp])}` : ed.mvpName ? ` · MVP: <b>${esc(ed.mvpName)}</b>` : ''}</div>
        </div>
      </div>
    </div>` : '';

    const koCard = comp?.matches?.length ? (() => {
      const qfs = comp.matches.filter(m => m.id.startsWith('QF'));
      const sfs = comp.matches.filter(m => m.id.startsWith('SF'));
      const fin = comp.matches.filter(m => m.id === 'F');
      return card('Knockout bracket', comp.done ? 'Complete · Bo5' : 'QF → SF → Final (Bo5)', `<div class="wc-body">${champBanner}<div class="wc-ko-cols">
        <div class="wc-ko-col"><span class="caps dim small">Quarterfinals</span>${qfs.map(koBox).join('')}</div>
        <div class="wc-ko-col"><span class="caps dim small">Semifinals</span>${sfs.map(koBox).join('')}<span class="caps dim small mt">Grand Final</span>${fin.map(koBox).join('')}</div>
      </div></div>`);
    })() : '';

    const matchesFeedCard = card(
      'Matches & results',
      `<button class="btn-link small" data-wcview="matches">All ${allWcSeries.length} matches ▸</button>`,
      `<div class="wc-body">
        ${upcomingWcSeries.length ? `<h4 class="caps dim lg-h4">Upcoming</h4><table><tbody>${upcomingWcSeries.slice(0, koCard ? 4 : 7).map(s => wcSeriesRow(s)).join('')}</tbody></table>` : ''}
        ${playedWcSeries.length ? `<h4 class="caps dim lg-h4 ${upcomingWcSeries.length ? 'mt' : ''}">Latest results</h4><table><tbody>${playedWcSeries.slice(0, koCard ? 5 : 8).map(s => wcSeriesRow(s)).join('')}</tbody></table>` : (!upcomingWcSeries.length ? empty('No matches yet') : '')}
      </div>`
    );

    const topKda = pStats.slice().sort((a, b) => b.kda - a.kda)[0];
    const topKpg = pStats.slice().sort((a, b) => b.kpg - a.kpg)[0];
    const topDpm = pStats.slice().sort((a, b) => b.dpm - a.dpm)[0];
    const topChamps = champMeta.slice(0, 4);

    const leadersCard = card(
      'Tournament leaders',
      `<button class="btn-link small" data-wcview="stats">Full stats ▸</button>`,
      `<div class="wc-body">${pStats.length ? `<table><thead><tr><th>#</th><th>Player</th><th class="n">KDA</th><th class="n">Rtg</th><th class="n">MVP</th></tr></thead><tbody>
          ${pStats.slice(0, 5).map((x, i) => `<tr class="${u && x.p.teamId === u.id ? 'me' : ''}">
            <td class="num dim">${i + 1}</td>
            <td><span class="tm">${flagIcon(x.nat, 16)} ${pLink(x.p)} <span class="dim small">${esc(x.club)}</span></span></td>
            <td class="n num dim">${x.kda.toFixed(1)}</td>
            <td class="n num"><b>${x.rating.toFixed(1)}</b></td>
            <td class="n num gold">${x.mvp || '–'}</td>
          </tr>`).join('')}
        </tbody></table>
        <div class="lg-stat-strip mt">
          ${topKda ? `<div class="kv small"><span>Best KDA</span><b>${pLink(topKda.p)} <span class="num good">${topKda.kda.toFixed(1)}</span></b></div>` : ''}
          ${topKpg ? `<div class="kv small"><span>Kills / game</span><b>${pLink(topKpg.p)} <span class="num">${topKpg.kpg.toFixed(1)}</span></b></div>` : ''}
          ${topDpm ? `<div class="kv small"><span>DMG / min</span><b>${pLink(topDpm.p)} <span class="num">${topDpm.dpm}</span></b></div>` : ''}
        </div>` : '<span class="dim small">Leaders update once tournament games begin.</span>'}
        ${topChamps.length ? `<div class="lg-champs mt"><span class="caps dim">Most contested</span><div class="row wrap" style="gap:5px;margin-top:4px">${topChamps.map(ch => `<span class="lg-ch">${champSprite(ch.id, 18)} <b>${esc(ch.name)}</b> <span class="dim num small">${Math.round(ch.pres)}%${ch.wr >= 0 ? ` · ${Math.round(ch.wr)}%W` : ''}</span></span>`).join('')}</div></div>` : ''}
      </div>`
    );

    const callupStrip = myCallUps.length ? `<div class="wc-callups">
      <span class="caps dim" style="font-size:10px">Your club's call-ups (${myCallUps.length})</span>
      <div class="row wrap" style="gap:5px;margin-top:4px">${myCallUps.map(x => x.kind === 'player'
        ? `<span class="wc-cu-chip">${flagIcon(x.country, 14)} ${pLink(x.p)} <span class="dim small">${x.starter ? 'Start' : 'Sub'}</span></span>`
        : `<span class="wc-cu-chip">${flagIcon(x.country, 14)} ${cLink(x.c)} <span class="dim small">HC</span></span>`
      ).join('')}</div>
    </div>` : '';

    const newsCard = card(
      'World Cup news',
      '<a href="#/inbox">Inbox ▸</a>',
      `<div class="wc-body">${callupStrip}${newsFeed.length
        ? `<div class="lg-news">${newsFeed.slice(0, 5).map(m => `<a class="lg-news-item" href="#/inbox"><div class="row between small"><b class="lg-ntitle">${esc(m.title)}</b><span class="dim">${fmtDate(m.year, m.day)}</span></div><div class="dim small lg-nbody">${esc(m.body)}</div></a>`).join('')}</div>`
        : '<span class="dim small">No World Cup headlines yet.</span>'}</div>`
    );

    bodyHtml = `<div class="wc-grid wc-grid-hub">
      <div class="wc-col">${piStrip}${groupsCard}</div>
      <div class="wc-col">${koCard || ''}${matchesFeedCard}</div>
      <div class="wc-col">${leadersCard}${newsCard}</div>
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
        <button class="chip ${view === 'overview' ? 'on' : ''}" data-wcview="overview">Overview</button>
        <button class="chip ${view === 'matches' ? 'on' : ''}" data-wcview="matches">Matches${allWcSeries.length ? ` (${allWcSeries.length})` : ''}</button>
        <button class="chip ${view === 'rosters' ? 'on' : ''}" data-wcview="rosters">Rosters</button>
        <button class="chip ${view === 'stats' ? 'on' : ''}" data-wcview="stats">Stats</button>
        <button class="chip ${view === 'medals' ? 'on' : ''}" data-wcview="medals">Medals &amp; Rankings</button>
      </div>
    </div>
    ${bodyHtml}
  </div>`;

  wireTables(el, rr);
  $('select[data-wcyear]', el)?.addEventListener('change', e => { ui.wcYear = +e.target.value; ui.wcNation = null; rr(); });
  on(el, '[data-wcview]', 'click', b => { ui.wcView = b.dataset.wcview; rr(); });
  on(el, '[data-wcnation]', 'click', b => { ui.wcNation = b.dataset.wcnation; ui.wcView = 'rosters'; rr(); });
  on(el, '[data-wcmstage]', 'click', b => { ui.wcMatchStage = b.dataset.wcmstage; rr(); });
  $('select[data-wcmnat]', el)?.addEventListener('change', e => { ui.wcMatchNation = e.target.value; rr(); });
  $('select[data-wcsrole]', el)?.addEventListener('change', e => { ui.wcStatRole = e.target.value; rr(); });
  $('select[data-wcsnat]', el)?.addEventListener('change', e => { ui.wcStatNation = e.target.value; rr(); });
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
  const mvpCard = (title, id, why) => card(title, '', id && P(id) ? `<div class="pad-s"><div class="row aw-mvp">${who(id, a, 64)}<div><h2 class="disp xl">${plink(id)}</h2><span class="dim">${roleLabel(P(id).role)} · ${esc(tOf(a, id)?.name ?? '')}</span></div></div><p class="small">${esc(why ?? '')}</p></div>` : `<div class="pad-s">${empty('Not awarded')}</div>`);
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
    ${a ? card(intl ? 'All-Event team' : 'All-Pro first team', 'Best average rating per role · signature champion', `<div class="aw-team">${ROLES.map((r, i) => { const id = a.allPro1[i]; return `<div class="aw-slot">${id ? `${who(id, a)}<div><span class="caps dim">${roleLabel(r)}</span><b>${plink(id)}${id === a.mvp ? ' <span class="aw-tag">MVP</span>' : ''}</b>${mini(tOf(a, id))}</div><span class="sp"></span>${sig(id) ? `<span title="${esc(CHAMPS[sig(id)]?.name ?? '')}">${champSprite(sig(id), 36)}</span>` : ''}` : `<span class="caps dim">${roleLabel(r)}</span><span class="dim">—</span>`}</div>`; }).join('')}</div>`, 'mt') : ''}
    ${a ? `<div class="aw-leads mt">${lead('kda', 'KDA', v => v.toFixed(1))}${lead('share', 'DMG share', v => `${Math.round(v * 100)}%`)}${lead('objm', 'Point s / min', v => v.toFixed(1))}${lead('pool', 'Champ pool', v => v)}${lead('rookie', 'Rookie', null)}</div>` : ''}</div>`;
  wireAwards(el);
}
function wireAwards(el) {
  $('select[data-ayear]', el).onchange = e => { ui.awardYear = +e.target.value; rr(); };
  $('select[data-aev]', el).onchange = e => { ui.award = e.target.value; rr(); };
}

// ================= Stats centre =================
const PLAYER_COLS = [
  { key: 'name', label: 'Player', fmt: r => `<a href="#/player/${r.id}">${esc(r.name)}</a>` }, { key: 'team', label: 'Team' }, { key: 'role', label: 'Role', fmt: r => roleLabel(r.role) },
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

// ---------- All-Time Records (Stats > Records) ----------
function recordsView(el, W, u) {
  const rec = ensureRecords(W);
  const scope = ui.recScope ?? 'all';
  const recRegion = scope === 'domestic' ? (ui.recRegion ?? '') : '';
  const bucket = (scope === 'domestic' && recRegion)
    ? (rec.regions?.[recRegion] ?? rec.scopes.domestic)
    : (rec.scopes[scope] ?? rec.scopes.all);
  const leaders = allTimeCareerLeaders(W, scope, 12, recRegion);
  const cat = ui.recCat ?? 'kills';
  const scopeLabel = scope === 'all'
    ? 'All competitions'
    : scope === 'intl'
      ? 'Intl & World Cup'
      : recRegion
        ? `${REGION_INFO[recRegion]?.league ?? recRegion} (${recRegion})`
        : 'All domestic leagues';

  const fmtGameRec = (label, r, valFn) => {
    if (!r) return `<div class="rec-item"><div class="rec-lbl dim small">${esc(label)}</div><div class="dim small">No record yet</div></div>`;
    const p = W.players?.[r.pid];
    const rep = r.gid && W.reports?.[r.gid] ? `<a class="small" href="#/report/${r.gid}">Report ▸</a>` : '';
    return `<div class="rec-item ${u && r.teamId === u.id ? 'me' : ''}">
      <div class="row between" style="align-items:baseline">
        <span class="caps dim" style="font-size:11px">${esc(label)}</span>
        <b class="disp lg num gold">${valFn(r)}</b>
      </div>
      <div class="row between small" style="margin-top:4px;gap:6px">
        <span class="tm">
          ${sprite(r.pid, r.teamColor ?? '#556', 20)}
          ${flagIcon(r.nat, 15)}
          ${p ? pLink(p) : `<b>${esc(r.name)}</b>`}
          ${r.champ ? champSprite(r.champ, 18) : ''}
          <span class="dim num">${esc(r.kda)}</span>
        </span>
        <span class="dim" style="white-space:nowrap">${esc(r.teamTag)} vs ${esc(r.oppTag)}</span>
      </div>
      <div class="row between small dim" style="margin-top:2px">
        <span>${esc(r.compName)} · ${r.year}</span>
        ${rep}
      </div>
    </div>`;
  };

  const fmtTeamRec = (label, r, valFn) => {
    if (!r) return `<div class="rec-item"><div class="rec-lbl dim small">${esc(label)}</div><div class="dim small">No record yet</div></div>`;
    const tObj = team(W, r.teamId), oppObj = team(W, r.oppId);
    const rep = r.gid && W.reports?.[r.gid] ? `<a class="small" href="#/report/${r.gid}">Report ▸</a>` : '';
    return `<div class="rec-item ${u && r.teamId === u.id ? 'me' : ''}">
      <div class="row between" style="align-items:baseline">
        <span class="caps dim" style="font-size:11px">${esc(label)}</span>
        <b class="disp lg num gold">${valFn(r)}</b>
      </div>
      <div class="row between small" style="margin-top:4px;gap:6px">
        <span class="tm">${tObj ? tLink(tObj) : `<b>${esc(r.teamName)}</b>`} <span class="dim">vs</span> ${oppObj ? tLink(oppObj) : esc(r.oppName)}</span>
        <span class="num dim">${esc(r.score ?? '')}</span>
      </div>
      <div class="row between small dim" style="margin-top:2px">
        <span>${esc(r.compName)} · ${r.year}</span>
        ${rep}
      </div>
    </div>`;
  };

  const playerSingleHtml = [
    fmtGameRec('Most kills (match)', bucket.mostKills, r => `${r.v} K`),
    fmtGameRec('Most assists (match)', bucket.mostAssists, r => `${r.v} A`),
    fmtGameRec('Highest damage (match)', bucket.mostDamage, r => r.v.toLocaleString()),
    fmtGameRec('Highest DPM (match)', bucket.highestDpm, r => `${r.v.toLocaleString()}/m`),
    fmtGameRec('Best match rating', bucket.bestRating, r => r.v.toFixed(1)),
    fmtGameRec('Most objective time (match)', bucket.mostObj, r => `${r.v}s`),
  ].join('');

  const teamSingleHtml = [
    fmtTeamRec('Highest points scored (match)', bucket.highestScore, r => `${r.v} pts`),
    fmtTeamRec('Biggest win margin', bucket.biggestMargin, r => `+${r.v} pts`),
    fmtTeamRec('Most team kills (match)', bucket.mostTeamKills, r => `${r.v} K`),
    fmtTeamRec('Fastest win', bucket.fastestWin, r => fmtDurClock(r.dur)),
    fmtTeamRec('Longest game', bucket.longestGame, r => fmtDurClock(r.dur)),
  ].join('');

  const cats = [
    ['kills', 'Kills', r => r.k.toLocaleString()],
    ['assists', 'Assists', r => r.a.toLocaleString()],
    ['games', 'Games', r => r.gp.toLocaleString()],
    ['wins', 'Wins', r => r.w.toLocaleString()],
    ['mvps', 'MVPs', r => r.mvp.toLocaleString()],
    ['honours', 'Honours', r => `${r.honours}`],
    ...(scope !== 'domestic' ? [['wcCaps', 'WC Caps', r => `${r.wcCaps}`]] : []),
  ];
  const curCat = cats.find(c => c[0] === cat) ?? cats[0];
  const list = leaders[curCat[0]] ?? [];

  const streaksHtml = leaders.clubStreaks.length
    ? `<table><thead><tr><th>#</th><th>Club</th><th class="n">Streak</th><th class="n">All-Time</th></tr></thead><tbody>${leaders.clubStreaks.slice(0, 6).map((x, i) => {
        const tObj = team(W, x.teamId);
        return `<tr class="${u && x.teamId === u.id ? 'me' : ''}">
          <td class="num dim">${i + 1}</td>
          <td>${tObj ? tLink(tObj) : esc(x.name)}</td>
          <td class="n num gold"><b>${x.bestStreak}W</b></td>
          <td class="n num dim small">${x.wins}-${x.games - x.wins}</td>
        </tr>`;
      }).join('')}</tbody></table>`
    : '<span class="dim small">Play matches to build club streaks.</span>';

  const leagueBar = scope === 'domestic' ? `<div class="wc-filters">
    <span class="caps dim small">League</span>
    <div class="chips">
      <button class="chip ${!recRegion ? 'on' : ''}" data-recreg="">All Domestic</button>
      ${REGIONS.map(r => `<button class="chip ${recRegion === r ? 'on' : ''}" data-recreg="${esc(r)}">${esc(REGION_INFO[r].league)}</button>`).join('')}
    </div>
  </div>` : '';

  el.innerHTML = `<div class="wc-dash">
    <div class="wc-head">
      <div class="row wrap" style="gap:10px;align-items:center">
        <h2 class="disp lg" style="margin:0">📜 All-Time Records</h2>
        <span class="pill">${esc(scopeLabel)}</span>
      </div>
      <div class="chips">
        ${[['all', 'All Competitions'], ['domestic', 'Domestic'], ['intl', 'International & World Cup']].map(([k, lbl]) =>
          `<button class="chip ${scope === k ? 'on' : ''}" data-recscope="${k}">${lbl}</button>`
        ).join('')}
      </div>
    </div>
    ${leagueBar}

    <div class="wc-grid rec-grid">
      <div class="wc-col">
        ${card('Single-match player records', esc(scopeLabel), `<div class="wc-body rec-list">${playerSingleHtml}</div>`)}
      </div>
      <div class="wc-col">
        ${card('Single-match team records', esc(scopeLabel), `<div class="wc-body rec-list">${teamSingleHtml}</div>`)}
        ${card('Longest club win streaks', recRegion ? esc(REGION_INFO[recRegion]?.league ?? recRegion) : 'All-time', `<div class="wc-body">${streaksHtml}</div>`, 'wc-pi-card')}
      </div>
      <div class="wc-col">
        <section class="card">
          <div class="ch">
            <h3>All-time career leaders</h3>
            <span class="meta">${esc(curCat[1])}${recRegion ? ` · ${esc(REGION_INFO[recRegion]?.league ?? recRegion)}` : ''}</span>
          </div>
          <div class="rec-cat-bar">
            ${cats.map(([k, lbl]) => `<button class="chip ${k === curCat[0] ? 'on' : ''}" data-reccat="${k}">${lbl}</button>`).join('')}
          </div>
          <div class="wc-body">${list.length ? `<table>
            <thead><tr><th>#</th><th>Player</th><th>Club</th><th class="n">GP</th><th class="n">${esc(curCat[1])}</th></tr></thead>
            <tbody>${list.map((r, i) => {
              const p = W.players?.[r.pid];
              return `<tr class="${u && r.club?.id === u.id && !r.retired ? 'me' : ''}">
                <td class="num ${i === 0 ? 'gold' : 'dim'}"><b>${i + 1}</b></td>
                <td><span class="tm">${sprite(r.pid, r.club?.color ?? '#556', 20)} ${flagIcon(r.nat, 15)} ${p ? pLink(p) : `<b>${esc(r.name)}</b>`}${r.hofYear ? ' <span class="pill hi" title="Hall of Fame">★</span>' : r.retired ? ' <span class="dim small">Ret</span>' : ''}</span></td>
                <td class="small dim">${esc(r.club?.tag ?? 'FA')}</td>
                <td class="n num dim">${r.gp}</td>
                <td class="n num ${i === 0 ? 'gold' : ''}"><b>${curCat[2](r)}</b></td>
              </tr>`;
            }).join('')}</tbody>
          </table>` : empty('No career records yet', 'Play matches to populate all-time career leaderboards.')}</div>
        </section>
      </div>
    </div>
  </div>`;

  on(el, '[data-recscope]', 'click', b => { ui.recScope = b.dataset.recscope; rr(); });
  on(el, '[data-recreg]', 'click', b => { ui.recRegion = b.dataset.recreg; rr(); });
  on(el, '[data-reccat]', 'click', b => { ui.recCat = b.dataset.reccat; rr(); });
}

// ---------- Hall of Fame (Stats > Hall of Fame) ----------
function hofView(el, W, u) {
  const hof = ensureHallOfFame(W);
  const inductees = (hof.inductees ?? [])
    .slice()
    .sort((a, b) =>
      (b.score ?? 0) - (a.score ?? 0) ||
      (b.titles?.length ?? 0) - (a.titles?.length ?? 0) ||
      (b.totals?.w ?? 0) - (a.totals?.w ?? 0) ||
      (a.inductedYear ?? 0) - (b.inductedYear ?? 0)
    );
  const immortals = inductees.filter(x => (x.score ?? 0) >= HOF_IMMORTAL).length;
  const retiredQueue = hofEligibleRetired(W, 8);
  const activePace = hofActiveOnPace(W, 10);

  const plaqueHtml = (ind, idx) => {
    const p = W.players?.[ind.pid];
    const cl = ind.primaryClub;
    const isImmortal = (ind.score ?? 0) >= HOF_IMMORTAL;
    const b = ind.breakdown ?? {};
    const tip = `Titles +${b.titles ?? 0} · Awards +${b.awards ?? 0} · Jerseys +${b.jerseys ?? 0} · Career Stats +${b.stats ?? 0}`;
    const tot = ind.totals ?? {};
    const span = ind.firstYear && ind.retiredYear ? (ind.firstYear === ind.retiredYear ? `${ind.firstYear}` : `${ind.firstYear}–${ind.retiredYear}`) : `${ind.inductedYear}`;
    const badges = [
      ...(ind.titles ?? []).slice(0, 4).map(t => `<span class="pp-award gold">🏆 ${esc(t.label)}</span>`),
      ...(ind.awards ?? []).filter(a => !/^World Cup \d{4} Champion$/.test(a)).slice(0, 3).map(a => `<span class="pp-award">★ ${esc(a)}</span>`),
    ];
    const totalHonours = (ind.titles?.length ?? 0) + (ind.awards?.filter(a => !/^World Cup \d{4} Champion$/.test(a)).length ?? 0);
    const extra = Math.max(0, totalHonours - badges.length);

    return `<article class="hof-plaque ${isImmortal ? 'hof-immortal' : ''}">
      <div class="row between wrap" style="gap:10px;align-items:center">
        <div class="row" style="gap:10px;align-items:center">
          <b class="disp xl num ${idx === 0 ? 'gold' : 'dim'}" style="min-width:26px;text-align:center">#${idx + 1}</b>
          <div class="hof-portrait">
            ${sprite(ind.pid, cl?.color ?? '#d4af37', 50)}
            ${ind.sigChamp ? `<span class="hof-sig" title="Signature champion: ${esc(CHAMPS[ind.sigChamp]?.name ?? ind.sigChamp)}">${champSprite(ind.sigChamp, 22)}</span>` : ''}
          </div>
          <div>
            <div class="row wrap" style="gap:6px;align-items:center">
              ${flagIcon(ind.nationality, 18)}
              <b class="disp lg">${p ? pLink(p) : esc(ind.name)}</b>
              <span class="pill">${ROLE_SHORT[ind.role] ?? ind.role}</span>
              ${cl ? `<span class="small dim">${esc(cl.name)}</span>` : ''}
            </div>
            <div class="small dim" style="margin-top:2px">Active ${span} · Class of ${ind.inductedYear}${(ind.retiredJerseys ?? []).length ? ` · #${ind.retiredJerseys[0].number} retired` : ''}</div>
          </div>
        </div>
        <div class="hof-score-box" title="${esc(tip)}">
          <span class="pill ${isImmortal ? 'hi' : ''}">${isImmortal ? '★ Immortal Legend' : 'Hall of Famer'}</span>
          <b class="disp xl num gold">${Math.round(ind.score)}</b>
          <span class="dim" style="font-size:10px">HoF SCORE</span>
        </div>
      </div>
      <div class="hof-stats">
        <span><b>${tot.gp ?? 0}</b> <i class="dim">GP</i></span>
        <span><b>${tot.winPct ?? 0}%</b> <i class="dim">WR</i></span>
        <span><b>${(tot.kda ?? 0).toFixed(1)}</b> <i class="dim">KDA</i></span>
        <span><b>${(tot.k ?? 0).toLocaleString()}</b> <i class="dim">Kills</i></span>
        <span><b>${tot.mvp ?? 0}</b> <i class="dim">MVPs</i></span>
        ${tot.wcCaps ? `<span><b>${tot.wcCaps}</b> <i class="dim">WC Caps</i></span>` : ''}
      </div>
      ${badges.length ? `<div class="hof-badges">${badges.join('')}${extra ? `<span class="dim small">+${extra} more</span>` : ''}</div>` : ''}
    </article>`;
  };

  const inductedBody = inductees.length
    ? `<div class="hof-plaques">${inductees.map((ind, idx) => plaqueHtml(ind, idx)).join('')}</div>`
    : empty(
      'No Hall of Fame inductees yet',
      `At each Dec 31 season rollover, the committee automatically inducts up to ${HOF_MAX_PER_YEAR} retired legends with an in-save HoF Legacy Score of ${HOF_THRESHOLD}+ (${HOF_IMMORTAL}+ for Immortal Legend). Track active contenders on the right.`,
    );

  const watchRow = (x, isRetired) => {
    const pctFill = Math.min(100, Math.round((x.score / HOF_THRESHOLD) * 100));
    const status = x.score >= HOF_IMMORTAL
      ? '<span class="tag gold">Immortal</span>'
      : x.score >= HOF_THRESHOLD
        ? `<span class="tag good">${isRetired ? 'Qualified' : 'HoF Lock'}</span>`
        : x.score >= 45
          ? '<span class="tag blue">On Pace</span>'
          : '<span class="dim small">Rising</span>';
    return `<tr class="${u && x.p.teamId === u.id ? 'me' : ''}">
      <td><span class="tm">${sprite(x.p.id, x.club?.color ?? '#556', 20)} ${flagIcon(nationalityOf(x.p), 15)} ${pLink(x.p)} <span class="dim small">${esc(x.club?.tag ?? (isRetired ? 'Ret' : 'FA'))}</span></span></td>
      <td class="n num dim small">${x.titles.length}🏆</td>
      <td class="n num"><b>${Math.round(x.score)}</b></td>
      <td style="width:68px">${bar(pctFill, x.score >= HOF_THRESHOLD ? 'var(--c-good)' : 'var(--c-action)', '64px')}</td>
      <td class="n">${status}</td>
    </tr>`;
  };

  el.innerHTML = `<div class="wc-dash">
    <div class="wc-head">
      <div class="row wrap" style="gap:10px;align-items:center">
        <h2 class="disp lg" style="margin:0">★ Lanebound Hall of Fame</h2>
        <span class="pill hi">${inductees.length} Inductee${inductees.length === 1 ? '' : 's'}</span>
        ${immortals ? `<span class="pill">★ ${immortals} Immortal${immortals === 1 ? '' : 's'}</span>` : ''}
      </div>
      <span class="small dim">Auto Committee · Immediate on Retirement · Max ${HOF_MAX_PER_YEAR}/yr · Score ≥ ${HOF_THRESHOLD} (In-Save Only)</span>
    </div>

    <div class="wc-grid hof-grid">
      <div class="wc-col">
        ${card('Hall of Fame inductees', inductees.length ? 'Ranked by HoF Score' : 'Awaiting first legend', `<div class="wc-body">${inductedBody}</div>`)}
      </div>
      <div class="wc-col">
        ${card('Eligible retired watchlist', `${retiredQueue.length} tracked`, `<div class="wc-body">${retiredQueue.length ? `<table>
          <thead><tr><th>Player</th><th class="n">Titles</th><th class="n">Score</th><th>Progress</th><th class="n">Status</th></tr></thead>
          <tbody>${retiredQueue.map(x => watchRow(x, true)).join('')}</tbody>
        </table>` : '<span class="dim small">Retired players with HoF Score ≥ 25 who haven\'t been inducted yet appear here.</span>'}</div>`, 'wc-pi-card')}
        ${card('Active players on pace', `Live in-save HoF Score (≥ ${HOF_THRESHOLD} threshold)`, `<div class="wc-body">${activePace.length ? `<table>
          <thead><tr><th>Player</th><th class="n">Titles</th><th class="n">Score</th><th>Progress</th><th class="n">Pace</th></tr></thead>
          <tbody>${activePace.map(x => watchRow(x, false)).join('')}</tbody>
        </table>` : '<span class="dim small">Play seasons, win splits, and lift international trophies to build Hall of Fame resumes.</span>'}</div>`)}
      </div>
    </div>
  </div>`;
}

export function stats(el, args, sub) {
  const W = state.W, u = userTeam(W);
  if (sub === 'datahub') return datahubView(el, W, u);
  if (sub === 'records') return recordsView(el, W, u);
  if (sub === 'hof') return hofView(el, W, u);
  ui.year ??= archiveYears(W)[0] ?? W.year;
  const lastSeries = Object.values(W.series).filter(s => involvesUser(W, s) && s.games.length).at(-1);
  const scope = ui.scope;
  const keys = scope === 'exhibitions' ? [] : compKeys(W, { scope, year: ui.year, sid: lastSeries?.id, region: ui.sregion || undefined, tier: scope === 'series' ? '' : ui.tier });
  const bar = `<div class="scope"><span class="seg" role="group">${[['season', `Season ${W.year}`], ['career', 'Career'], ['archive', 'Archive'], ['exhibitions', 'Exhibitions'], ['series', 'This series']].map(([k, l]) => `<span role="button" tabindex="0" data-scope="${k}" class="${scope === k ? 'on' : ''}">${l}</span>`).join('')}</span>
    ${scope === 'archive' ? select('syear', (archiveYears(W).length ? archiveYears(W) : [W.year]).map(y => [y, y]), ui.year) : ''}
    ${scope !== 'series' ? `${select('sregion', [['', 'All leagues'], ...REGIONS.map(r => [r, REGION_INFO[r].tag])], ui.sregion)}${select('tier', [['', 'All tiers'], ['0', 'Top leagues'], ['1', TIERS[1]], ['2', TIERS[2]]], ui.tier)}` : `<span class="dim">${lastSeries ? `${esc(W.comps[lastSeries.comp].name)} · ${esc(lastSeries.label)}` : 'No series played yet'}</span>`}
    ${sub === 'champions' && scope !== 'series' ? select('pt', [['', 'All patches'], ...(W.patches ?? []).map(x => [x.id, `Patch ${x.id}`]).reverse()], ui.pt ?? '') : ''}
    ${sub === 'players' || sub === 'overview' ? `${select('role', [['', 'All roles'], ...ROLES.map(r => [r, roleLabel(r)])], ui.role)}${select('mingp', [[1, 'Min 1 game'], [3, 'Min 3'], [10, 'Min 10'], [20, 'Min 20']], ui.minGp)}` : ''}
    <span class="sp"></span>${['players', 'champions', 'cards', 'teams', 'games', 'economy'].includes(sub) ? '<button class="btn btn-secondary" id="csv">Export CSV</button>' : ''}</div>`;
  let body = '', csv = null;
  const nothing = scope === 'exhibitions' ? empty('No exhibition games', 'Exhibitions and scrims are not recorded yet.') : empty('No games in this scope', 'Play some games or widen the filters.');
  if (sub === 'overview') {
    const pr = playerRows(W, keys, { role: ui.role, minGp: scope === 'series' ? 1 : ui.minGp }), ch = champRows(W, keys), tr = teamRows(W, keys);
    const top = (rows, k, fmt, n = 5) => rows.slice().sort((a, b) => b[k] - a[k]).slice(0, n);
    const lead = (title, k, fmt) => card(title, '', `<table><tbody>${top(pr, k).map((r, i) => `<tr><td class="dim">${i + 1}</td><td><a href="#/player/${r.id}">${esc(r.name)}</a> <span class="dim small">${esc(r.team)} · ${roleLabel(r.role)}</span></td><td class="n">${fmt(r[k])}</td></tr>`).join('')}</tbody></table>`);
    body = pr.length ? `<div class="g4">${lead('Rating', 'rating', v => num(v, 2))}${lead('KDA', 'kda', v => num(v, 2))}${lead('Damage / min', 'dpm', v => Math.round(v))}${lead('Point s / min', 'objm', v => num(v))}</div>
      <div class="g2 mt">${card('Most present champions', `${ch[0]?.games ?? 0} games`, `<table><tbody>${top(ch, 'presence').map(r => `<tr><td><a class="tm" href="#/champions/${r.id}">${champSprite(r.id, 22)} ${esc(r.name)}</a></td><td class="n">${num(r.presence, 0)}%</td><td class="n dim">${r.picks}P ${r.bans}B</td><td class="n">${r.picks ? num(r.winPct, 0) + '% W' : ''}</td></tr>`).join('')}</tbody></table>`)}
      ${card('Best teams', '', `<table><tbody>${top(tr.filter(t => t.gp >= 3), 'winPct').map(r => `<tr class="${r.id === u.id ? 'me' : ''}"><td><a href="#/team/${r.id}">${esc(r.name)}</a></td><td class="n">${r.w}-${r.gp - r.w}</td><td class="n">${num(r.winPct, 0)}%</td><td class="n">${r.sdpg >= 0 ? '+' : ''}${num(r.sdpg)} SD</td></tr>`).join('')}</tbody></table>`)}</div>` : nothing;
  } else if (sub === 'players') {
    const pr = playerRows(W, keys, { role: ui.role, minGp: scope === 'series' ? 1 : ui.minGp });
    csv = () => toCSV(pr, PLAYER_COLS);
    body = pr.length ? card('Players', `${pr.length} players`, `<div class="scroll">${table('st-players', PLAYER_COLS, pr, { me: r => W.players[r.id]?.teamId === u.id, defaultSort: { key: 'rating', dir: -1 } })}</div>`) : nothing;
  } else if (sub === 'champions') {
    const ch = champRows(W, keys, { pt: ui.pt || undefined });
    csv = () => toCSV(ch, CHAMP_COLS);
    body = ch[0]?.games ? card('Champions', `${ch[0].games} games · presence = picked or banned`, `<div class="scroll">${table('st-champs', CHAMP_COLS, ch, { link: r => `#/champions/${r.id}`, defaultSort: { key: 'presence', dir: -1 } })}</div>`) : (scope === 'career' ? empty('Champion data covers the current season', 'Per-game draft data is pruned at each season review.') : nothing);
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
