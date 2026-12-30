// Small DOM helpers shared by every screen: escaping, formatting, crests, portraits, tables, modals, toasts.
import { ROLES } from '../data.js';
import { crestMarkup, avatarURL, avatarMarkup } from './art.js';
import { flagIcon } from './flags.js';

export { flagIcon };

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
export const $ = (sel, el = document) => el.querySelector(sel);
export const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
export const on = (root, sel, ev, fn) => $$(sel, root).forEach(el => el.addEventListener(ev, e => fn(el, e)));
export const money = n => { const a = Math.abs(n), s = n < 0 ? '−' : ''; return a >= 1e6 ? `${s}$${(a / 1e6).toFixed(2)}M` : a >= 1000 ? `${s}$${Math.round(a / 1000)}k` : `${s}$${Math.round(a)}`; };
export const pct = (v, d = 0) => `${(v * 100).toFixed(d)}%`;
export const num = (v, d = 1) => (Number.isFinite(v) ? v.toFixed(d) : '–');
export const kfmt = v => `${(v / 1000).toFixed(1)}k`;
export const ROLE_SHORT = { Top: 'VAN', Jungle: 'ROV', Mid: 'STR', Carry: 'CAR', Support: 'WAR' };
export { ROLES };
// Underlined term with a hover explanation (the card-keyword look).
export const kw = (label, tip) => `<u class="kw" title="${esc(tip)}">${esc(label)}</u>`;

// ---------- Crest: procedural esports shield & emblem ----------
export const crest = (t, size = 24) => crestMarkup(t, size);

// ---------- Illustrated esports player portraits (cached SVG) ----------
export const spriteURL = (id, color = '#4DA3FF') => avatarURL(id, color);
export const sprite = (id, color, size = 40) => avatarMarkup(id, color, size);

// ---------- Solo Queue rank emblems (Option A: Heraldic Crest) ----------
export function rankCrest(tier, size = 20) {
  let body = '';
  switch (tier) {
    case 'Challenger':
      body = `<path d="M8 22L18 16L22 26L14 34L8 22Z" fill="#d99a26" stroke="#fde68a" stroke-width="1.5"/>
        <path d="M56 22L46 16L42 26L50 34L56 22Z" fill="#d99a26" stroke="#fde68a" stroke-width="1.5"/>
        <path d="M12 34L20 30L24 44L14 42L12 34Z" fill="#9a6b16"/>
        <path d="M52 34L44 30L40 44L50 42L52 34Z" fill="#9a6b16"/>
        <path d="M32 7L46 17L43 44L32 57L21 44L18 17L32 7Z" fill="#1c2436" stroke="#f5b942" stroke-width="2.5"/>
        <path d="M22 14L27 20L32 10L37 20L42 14L40 23H24L22 14Z" fill="#fde68a"/>
        <polygon points="32,25 40,35 32,48 24,35" fill="#38bdf8" stroke="#e0f2fe" stroke-width="1.5"/>
        <polygon points="32,25 36,35 32,48 28,35" fill="#7dd3fc" opacity=".6"/>`;
      break;
    case 'Grandmaster':
      body = `<path d="M9 18L20 22L22 36L11 32L9 18Z" fill="#991b1b" stroke="#ff5c6c" stroke-width="1.5"/>
        <path d="M55 18L44 22L42 36L53 32L55 18Z" fill="#991b1b" stroke="#ff5c6c" stroke-width="1.5"/>
        <path d="M32 9L46 18L43 44L32 56L21 44L18 18L32 9Z" fill="#1d1822" stroke="#ff5c6c" stroke-width="2.5"/>
        <path d="M22 16L32 23L42 16L39 27H25L22 16Z" fill="#ef4444"/>
        <polygon points="32,27 39,36 32,47 25,36" fill="#ff5c6c" stroke="#fecdd3" stroke-width="1.5"/>`;
      break;
    case 'Master':
      body = `<path d="M11 23L20 20L22 34L13 33L11 23Z" fill="#6b21a8" stroke="#c084fc" stroke-width="1.5"/>
        <path d="M53 23L44 20L42 34L51 33L53 23Z" fill="#6b21a8" stroke="#c084fc" stroke-width="1.5"/>
        <path d="M32 10L45 19L42 44L32 55L22 44L19 19L32 10Z" fill="#1a172b" stroke="#c084fc" stroke-width="2.5"/>
        <polygon points="32,21 40,33 32,46 24,33" fill="#a855f7" stroke="#f3e8ff" stroke-width="1.5"/>
        <circle cx="32" cy="33" r="3.5" fill="#f3e8ff"/>`;
      break;
    default:
      body = `<path d="M32 10L46 20L43 44L32 55L21 44L18 20L32 10Z" fill="#121e2e" stroke="#5bc0f8" stroke-width="2.5"/>
        <polygon points="32,18 42,32 32,47 22,32" fill="#0284c7" stroke="#bae6fd" stroke-width="1.5"/>
        <polygon points="32,18 37,32 32,47 27,32" fill="#7dd3fc" opacity=".65"/>`;
      break;
  }
  return `<svg class="rank-crest" width="${size}" height="${size}" viewBox="0 0 64 64" fill="none" aria-hidden="true">${body}</svg>`;
}

// ---------- Small visual parts ----------
import { potentialGrade } from '../world.js';
export const bar = (v, color = 'var(--c-good)', w = '100%') => `<span class="bar" style="max-width:${w}"><i style="width:${Math.max(0, Math.min(100, v))}%;background:${color}"></i></span>`;
export const potGrade = pOrVal => {
  const g = potentialGrade(pOrVal);
  const cls = g === 'SS' ? 'pot-ss' : g.startsWith('S') ? 'pot-s' : g.startsWith('A') ? 'pot-a' : g.startsWith('B') ? 'pot-b' : 'pot-c';
  return `<span class="pot-g ${cls}" title="Potential grade ${g}">${g}</span>`;
};
export const condColor = c => (c >= 75 ? 'var(--c-good)' : c >= 55 ? 'var(--c-warn)' : 'var(--c-bad)');
export const ratingColor = r => (r >= 7 ? 'var(--c-good)' : r >= 6 ? 'var(--c-text)' : 'var(--c-bad)');
export function spark(vals, w = 48, h = 16) {
  if (!vals?.length) return `<span class="dim">–</span>`;
  const min = 3, max = 10, xs = i => (vals.length === 1 ? w / 2 : (i * w) / (vals.length - 1)), ys = v => h - ((v - min) / (max - min)) * h;
  const last = vals.at(-1), col = ratingColor(last);
  return `<svg width="${w + 4}" height="${h + 4}" viewBox="-2 -2 ${w + 4} ${h + 4}" aria-label="Form ${vals.join(', ')}"><polyline fill="none" stroke="${col}" stroke-width="1.5" points="${vals.map((v, i) => `${xs(i)},${ys(v)}`).join(' ')}"/><circle cx="${xs(vals.length - 1)}" cy="${ys(last)}" r="2" fill="${col}"/></svg>`;
}
export const wl = list => list.map(w => `<span class="f ${w ? 'w' : 'l'}">${w ? 'W' : 'L'}</span>`).join(' ');
export const seg = (name, opts, cur) => `<span class="seg" role="group">${opts.map(([v, l]) => `<span role="button" tabindex="0" data-${name}="${v}" class="${String(cur) === String(v) ? 'on' : ''}">${l}</span>`).join('')}</span>`;
export const select = (name, opts, cur, attrs = '') => `<select data-${name} ${attrs}>${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
export const empty = (title, body = '', action = '') => `<div class="empty"><b>${esc(title)}</b>${body ? `<span class="dim">${body}</span>` : ''}${action}</div>`;
export const card = (title, meta, body, cls = '') => `<section class="card ${cls}"><div class="ch"><h3>${title}</h3>${meta ? `<span class="meta">${meta}</span>` : ''}</div>${body}</section>`;

// ---------- Sortable table ----------
// cols: [{ key, label, n (numeric), fmt(row), w }]. Sort state lives in `sortState[id]`.
const sortState = {};
export function table(id, cols, rows, { me = () => false, link, defaultSort, limit = 400 } = {}) {
  const st = sortState[id] ??= defaultSort ?? { key: null, dir: -1 };
  const sorted = st.key ? [...rows].sort((a, b) => { const x = a[st.key], y = b[st.key]; return (typeof x === 'string' ? x.localeCompare(y) : (x ?? -1e9) - (y ?? -1e9)) * st.dir; }) : rows;
  return `<table data-table="${id}"><thead><tr>${cols.map(c => `<th class="${c.n ? 'n' : ''} ${st.key === c.key ? 'sort' : ''}" data-sort="${c.key}" ${c.title ? `title="${esc(c.title)}"` : ''} style="cursor:pointer">${c.label}</th>`).join('')}</tr></thead>
    <tbody>${sorted.slice(0, limit).map(r => `<tr class="${me(r) ? 'me' : ''} ${link ? 'link' : ''}" ${link ? `data-href="${link(r)}"` : ''}>${cols.map(c => `<td class="${c.n ? 'n' : ''}">${c.fmt ? c.fmt(r) : esc(r[c.key])}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
// Wire sorting + row links for every table in root; rerender() redraws the screen.
export function wireTables(root, rerender) {
  on(root, 'th[data-sort]', 'click', th => {
    const id = th.closest('table').dataset.table, st = sortState[id] ??= { key: null, dir: -1 }, k = th.dataset.sort;
    if (st.key === k) st.dir *= -1; else { st.key = k; st.dir = -1; }
    rerender();
  });
  on(root, 'tr[data-href]', 'click', tr => { location.hash = tr.dataset.href; });
}

// ---------- Toast + modal ----------
export function toast(msg, bad = false) {
  const el = document.createElement('div');
  el.className = `toast${bad ? ' bad' : ''}`; el.setAttribute('role', 'status'); el.textContent = msg;
  document.body.append(el);
  setTimeout(() => el.remove(), 3800);
}
export function modal(html, mount, { wide = false, onClose } = {}) {
  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  scrim.innerHTML = `<div class="modal ${wide ? 'wide' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  const close = () => { scrim.remove(); document.removeEventListener('keydown', key); onClose?.(); };
  const key = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  scrim.addEventListener('click', e => { if (e.target === scrim) close(); });
  document.body.append(scrim);
  on(scrim, '[data-close]', 'click', close);
  mount?.(scrim.firstElementChild, close);
  return close;
}
export function download(name, text, type = 'text/csv') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

// ---------- News & Inbox editorial helpers ----------
export const NEWS_META = {
  title: { label: 'CHAMPION', cls: 'gold', href: '#/competitions/bracket', cta: 'Competitions' },
  intl: { label: 'INTL', cls: 'gold', href: '#/competitions/international', cta: 'International' },
  worldcup: { label: 'World Cup', cls: 'gold', href: '#/competitions/worldcup', cta: 'World Cup' },
  patch: { label: 'PATCH', cls: 'blue', href: '#/champions/meta', cta: 'Meta & Patch' },
  transfer: { label: 'TRANSFER', cls: 'good', href: '#/transfers/market', cta: 'Transfer Market' },
  result: { label: 'UPSET', cls: 'blue', href: '#/competitions/league', cta: 'Standings' },
  streak: { label: 'STREAK', cls: 'blue', href: '#/competitions/league', cta: 'Standings' },
  award: { label: 'AWARD', cls: 'gold', href: '#/competitions/awards', cta: 'Awards' },
  milestone: { label: 'MILESTONE', cls: 'gold', href: '#/stats/overview', cta: 'Stats' },
  race: { label: 'TITLE RACE', cls: 'warn', href: '#/competitions/league', cta: 'Standings' },
  coach: { label: 'COACHING', cls: 'warn', href: '#/competitions/league', cta: 'Standings' },
  club: { label: 'CLUB', cls: 'bad', href: '#/club', cta: 'Club' },
  soloq: { label: 'SOLO QUEUE', cls: 'blue', href: '#/soloq', cta: 'Solo Queue' },
  news: { label: 'NEWS', cls: 'dim', href: '#/inbox', cta: 'Inbox' },
};
export function newsMeta(type, tone = 0) {
  const m = NEWS_META[type] ?? NEWS_META.news;
  const cls = type === 'streak' || type === 'club' || type === 'coach'
    ? (tone > 0 ? 'good' : tone < 0 ? 'bad' : m.cls)
    : m.cls;
  return { ...m, cls };
}
function stylizeInline(raw) {
  let s = esc(raw);
  // Patch severity tags: [Hard Nerf], [Nerf], [Major Buff], [Buff], [Adjust]
  s = s.replace(/\[(Major Buff|Buff)\]/g, '<span class="inb-tag good">$1</span>');
  s = s.replace(/\[(Hard Nerf|Nerf)\]/g, '<span class="inb-tag bad">$1</span>');
  s = s.replace(/\[(Adjust)\]/g, '<span class="inb-tag warn">$1</span>');
  // Tier upgrades (Tier I / II / III)
  s = s.replace(/\b(Tier\s+(?:I{1,3}|\d+))\b/g, '<span class="inb-pill gold">$1</span>');
  // Currency ($250k, $1.50M, $12,000)
  s = s.replace(/(\$[\d,.]+[kKmM]?)\b/g, '<b class="inb-money">$1</b>');
  // Average ratings (e.g. "8.42 avg rating", "rating 18/20", "8.42 rating")
  s = s.replace(/\b(\d+\.\d{2})\s+(avg rating|rating)\b/g, '<span class="inb-stat">$1</span> $2');
  s = s.replace(/\b(rating\s+\d+\/\d+)\b/gi, '<span class="inb-stat">$1</span>');
  // Series scores like 3-1, 3-2, 2-0 (bounded by space/parens/punctuation)
  s = s.replace(/(^|[\s(])([0-3]-[0-3])(?=[\s).,;!?]|$)/g, '$1<b class="inb-score">$2</b>');
  return s;
}

const ROLE_TAG_SHORT = { Top: 'TOP', Jungle: 'JGL', Mid: 'MID', Carry: 'BOT', Support: 'SUP' };

export function fmtNewsBody(body) {
  if (!body) return '';
  const blocks = String(body).trim().split(/\n\n+/);
  let seenProse = false;
  return blocks.map(block => {
    const rawLines = block.split('\n').map(l => l.trim()).filter(Boolean);
    if (!rawLines.length) return '';
    const first = rawLines[0];

    // 1. Spotlight callout for Split MVP / Finals MVP / Tournament MVP
    const mvpMatch = /^(Split MVP|Finals MVP|Tournament MVP):\s*(.+)$/i.exec(first);
    if (mvpMatch) {
      const [, kind, rest] = mvpMatch;
      const tail = rawLines.slice(1).map(l => `<div class="inb-spot-sub">${stylizeInline(l)}</div>`).join('');
      const [mainPart, ...detailParts] = rest.split(/\s+—\s+/);
      const detail = detailParts.length ? `<div class="inb-spot-sub">${stylizeInline(detailParts.join(' — '))}</div>` : '';
      return `<div class="inb-spotlight gold">
        <div class="inb-spot-kicker">🏆 ${esc(kind.toUpperCase())}</div>
        <div class="inb-spot-main">${stylizeInline(mainPart)}</div>
        ${detail}${tail}
      </div>`;
    }

    // 2. Patch notes block ("Balance changes:") with grouped champion items + ▲ / ▼ sub-changes
    if (/^Balance changes:/i.test(first) && rawLines.length > 1) {
      const items = [];
      let cur = null;
      for (const l of rawLines.slice(1)) {
        if (l.startsWith('•') || l.startsWith('- ')) {
          if (cur) items.push(cur);
          cur = { head: l.replace(/^[•-]\s*/, ''), changes: [] };
        } else if (cur && (l.startsWith('▲') || l.startsWith('▼'))) {
          cur.changes.push(l);
        } else if (cur) {
          cur.changes.push(l);
        } else {
          items.push({ head: l, changes: [] });
        }
      }
      if (cur) items.push(cur);
      return `<div class="inb-sec">
        <div class="inb-sec-head"><span>⚡ Balance Changes</span></div>
        <div class="inb-patch-grid">${items.map(it => {
          const [nameAndTag, ...reasonParts] = it.head.split(/\s+—\s+/);
          const reason = reasonParts.length ? `<span class="inb-patch-why">${stylizeInline(reasonParts.join(' — '))}</span>` : '';
          const chHtml = it.changes.length
            ? `<div class="inb-patch-changes">${it.changes.map(c => {
                const dir = c.startsWith('▲') ? 'good' : c.startsWith('▼') ? 'bad' : 'dim';
                return `<div class="inb-patch-ch ${dir}">${stylizeInline(c)}</div>`;
              }).join('')}</div>`
            : '';
          return `<div class="inb-patch-item">
            <div class="inb-patch-head"><span class="inb-patch-name">${stylizeInline(nameAndTag)}</span>${reason}</div>
            ${chHtml}
          </div>`;
        }).join('')}</div>
      </div>`;
    }

    // 3. All-Pro / All-Event 1st Team lineup card grid
    if (/^(All-Pro|All-Event)\b.*:/i.test(first) && rawLines.length > 1) {
      const slots = rawLines.slice(1).map(l => {
        const clean = l.replace(/^[•-]\s*/, '');
        const m = /^(Top|Jungle|Mid|Carry|Support):\s*(.+?)(?:\s+\(([^)]+)\))?$/i.exec(clean);
        if (!m) return `<div class="inb-slot"><span class="inb-slot-name">${stylizeInline(clean)}</span></div>`;
        const [, role, name, tag] = m;
        const rKey = role.charAt(0).toUpperCase() + role.slice(1).toLowerCase();
        return `<div class="inb-slot">
          <span class="inb-role">${ROLE_TAG_SHORT[rKey] ?? esc(role.toUpperCase())}</span>
          <b class="inb-slot-name">${esc(name)}</b>
          ${tag ? `<span class="inb-club-tag">${esc(tag)}</span>` : ''}
        </div>`;
      }).join('');
      return `<div class="inb-sec">
        <div class="inb-sec-head"><span>★ ${esc(first.replace(/:$/, ''))}</span></div>
        <div class="inb-lineup">${slots}</div>
      </div>`;
    }

    // 4. Signature Cards Awarded showcase
    if (/^Signature Cards?\b.*:/i.test(first) && rawLines.length > 1) {
      const cards = rawLines.slice(1).map(l => {
        const clean = l.replace(/^[•-]\s*/, '');
        const m = /^([^:]+):\s*(.+)$/.exec(clean);
        if (!m) return `<div class="inb-sig-item">✦ ${stylizeInline(clean)}</div>`;
        return `<div class="inb-sig-item">
          <span class="inb-sig-name">✦ ${esc(m[1])}</span>
          <span class="inb-sig-desc">${stylizeInline(m[2])}</span>
        </div>`;
      }).join('');
      return `<div class="inb-sec">
        <div class="inb-sec-head gold"><span>✦ ${esc(first.replace(/:$/, ''))}</span></div>
        <div class="inb-sig-list">${cards}</div>
      </div>`;
    }

    // 5. Generic bullet lists
    const bullets = rawLines.filter(l => l.startsWith('•') || l.startsWith('- '));
    if (bullets.length && bullets.length >= rawLines.length - 1) {
      const hasLead = !first.startsWith('•') && !first.startsWith('- ');
      const lead = hasLead ? `<div class="inb-sec-head"><span>${esc(first.replace(/:$/, ''))}</span></div>` : '';
      const items = bullets.map(l => {
        const clean = l.replace(/^[•-]\s*/, '');
        const kv = /^([^:]{2,32}):\s+(.+)$/.exec(clean);
        return kv
          ? `<li><b class="inb-li-k">${esc(kv[1])}:</b> ${stylizeInline(kv[2])}</li>`
          : `<li>${stylizeInline(clean)}</li>`;
      }).join('');
      return `<div class="inb-sec">${lead}<ul class="inb-ul">${items}</ul></div>`;
    }

    // 6. Callout paragraphs (Squad reaction, Prize money, Patch tip)
    const isReaction = /^Squad reaction:/i.test(first);
    const isPrize = /^Prize money:/i.test(first);
    const isTip = /^Buffed champions/i.test(first);
    if (isReaction || isPrize || isTip) {
      const cls = isPrize ? 'good' : isTip ? 'blue' : 'warn';
      return `<div class="inb-callout ${cls}">${rawLines.map(stylizeInline).join('<br>')}</div>`;
    }

    // 7. Standard prose (first paragraph gets editorial lead emphasis)
    const cls = !seenProse ? 'inb-p inb-intro' : 'inb-p';
    seenProse = true;
    return `<p class="${cls}">${rawLines.map(stylizeInline).join('<br>')}</p>`;
  }).join('');
}

// Score lead over time (blue up, red down). upto cuts the line at a time; marker draws a gold cursor.
let scoreGraphId = 0;
export const scoreGraph = (tl, w = 340, h = 110, marker = null, upto = Infinity) => {
  const pts0 = tl.filter(x => x.t <= upto);
  if (pts0.length < 2) return `<svg width="100%" viewBox="0 0 ${w} ${h + 14}"></svg>`;
  const diffs = pts0.map(x => x.s[0] - x.s[1]), m = Math.max(5, ...tl.map(x => Math.abs(x.s[0] - x.s[1]))), T = Math.max(240, tl.at(-1).t);
  const X = t => (t / T) * w, Y = v => h / 2 - (v / m) * (h / 2 - 7);
  const pts = pts0.map((x, i) => `${X(x.t).toFixed(1)},${Y(diffs[i]).toFixed(1)}`).join(' '), end = X(pts0.at(-1).t);
  const lastY = Y(diffs.at(-1)), lastV = diffs.at(-1);
  const id = ++scoreGraphId;
  const strokeC = lastV > 0 ? 'var(--c-blue)' : lastV < 0 ? 'var(--c-red)' : 'var(--c-text)';
  return `<svg width="100%" viewBox="0 0 ${w} ${h + 14}" preserveAspectRatio="none" class="gold-graph" role="img" aria-label="Score lead over time">
    <defs>
      <linearGradient id="gbf${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--c-blue)" stop-opacity=".42"/><stop offset="100%" stop-color="var(--c-blue)" stop-opacity=".04"/></linearGradient>
      <linearGradient id="grf${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="var(--c-red)" stop-opacity=".04"/><stop offset="100%" stop-color="var(--c-red)" stop-opacity=".42"/></linearGradient>
      <clipPath id="gtop${id}"><rect x="0" y="0" width="${w}" height="${h / 2}"/></clipPath>
      <clipPath id="gbot${id}"><rect x="0" y="${h / 2}" width="${w}" height="${h / 2}"/></clipPath>
    </defs>
    <line x1="0" x2="${w}" y1="${h * 0.25}" y2="${h * 0.25}" stroke="var(--c-line)" stroke-dasharray="3 3" stroke-width="0.7"/>
    <line x1="0" x2="${w}" y1="${h * 0.75}" y2="${h * 0.75}" stroke="var(--c-line)" stroke-dasharray="3 3" stroke-width="0.7"/>
    <line x1="0" x2="${w}" y1="${h / 2}" y2="${h / 2}" stroke="var(--c-line-2)" stroke-width="1"/>
    <polygon points="0,${h / 2} ${pts} ${end},${h / 2}" fill="url(#gbf${id})" clip-path="url(#gtop${id})"/>
    <polygon points="0,${h / 2} ${pts} ${end},${h / 2}" fill="url(#grf${id})" clip-path="url(#gbot${id})"/>
    <polyline points="${pts}" fill="none" stroke="var(--c-text)" stroke-width="1.75" stroke-linejoin="round" stroke-linecap="round"/>
    <circle cx="${end.toFixed(1)}" cy="${lastY.toFixed(1)}" r="2.8" fill="${strokeC}" stroke="var(--c-field)" stroke-width="1"/>
    ${marker != null ? `<line x1="${X(marker)}" x2="${X(marker)}" y1="0" y2="${h}" stroke="var(--c-action)" stroke-width="1.6"/>` : ''}
    <text x="3" y="10" fill="var(--c-blue)" font-size="9" font-family="var(--f-mono)" opacity=".85">+${m}</text>
    <text x="3" y="${h - 2}" fill="var(--c-red)" font-size="9" font-family="var(--f-mono)" opacity=".85">−${m}</text>
    ${[0, 1, 2, 3, 4].filter(t => t * 60 <= T).map(t => `<text x="${Math.min(w - 14, Math.max(2, X(t * 60)))}" y="${h + 11}" fill="var(--c-faint)" font-size="9" font-family="var(--f-mono)">${t}m</text>`).join('')}
  </svg>`;
};

/** Phone layout is on. Same rule as mobile.css. */
export const isPhone = () => matchMedia('(max-width:900px),(max-height:500px)').matches;
