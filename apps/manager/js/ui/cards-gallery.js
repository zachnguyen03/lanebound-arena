// TCG-style Tactic Cards Gallery (Champions -> Cards): browse, filter, preview rarities, and inspect every card.
import { CARDS, CARD_IDS, RARITY, SIG_MULT, cardView, playerCards } from '../cards.js';
import { userTeam, teamPlayers } from '../career.js';
import { state } from './state.js';
import { cardHTML } from './cards.js';
import { esc, $, on, modal, empty, ROLE_SHORT } from './dom.js';

const ui = {
  q: '',
  cat: 'all',      // all | signature | gamble | role | team | holder | enemy | owned
  tag: 'all',      // all | fight | scale | comeback | objective | early | draft | gamble
  cost: 'all',     // all | 1 | 2 | 3
  rarity: 'rare',  // common | rare | epic (preview rarity for non-signature cards)
  sigLv: 3,        // 1 | 2 | 3 (preview tier for signature cards)
  sort: 'cat',     // cat | name | cost
};

const TAG_LIST = [
  ['all', 'All tags'],
  ['fight', 'Fight'],
  ['scale', 'Scale'],
  ['comeback', 'Comeback'],
  ['objective', 'Objective'],
  ['early', 'Early'],
  ['draft', 'Draft'],
];

function squadCardOwners(W) {
  const map = new Map(); // cardId -> [{ player, held }]
  if (!W) return map;
  const u = userTeam(W);
  if (!u) return map;
  for (const p of teamPlayers(W, u)) {
    for (const h of playerCards(p)) {
      let arr = map.get(h.id);
      if (!arr) { arr = []; map.set(h.id, arr); }
      arr.push({ p, held: h });
    }
  }
  return map;
}

function cardHeldSpec(id, rarity = ui.rarity, sigLv = ui.sigLv) {
  const def = CARDS[id];
  if (def?.signature) return { id, rarity: 'signature', lv: sigLv };
  return { id, rarity };
}

function roleSummary(def) {
  if (def.role) return ROLE_SHORT[def.role] ?? def.role;
  if (def.roles?.length) return def.roles.map(r => ROLE_SHORT[r] ?? r).join(' · ');
  return 'Any role';
}

function openCardModal(W, id, ownersMap) {
  const def = CARDS[id];
  if (!def) return;
  let curRar = def.signature ? 'signature' : ui.rarity;
  let curLv = def.signature ? ui.sigLv : 1;
  const owners = ownersMap.get(id) ?? [];

  const renderInner = () => {
    const held = def.signature ? { id, rarity: 'signature', lv: curLv } : { id, rarity: curRar };
    const v = cardView(held);
    const rarObj = RARITY[v.rarity];
    const multTxt = def.signature
      ? `${SIG_MULT[curLv]}× effect (Tier ${['', 'I', 'II', 'III'][curLv]})`
      : def.gamble
        ? 'Fixed reward (Gamble cards do not scale with rarity)'
        : `${rarObj.mult}× effect`;

    const switcher = def.signature
      ? `<div class="cg-m-sw">${[1, 2, 3].map(lv => `<button type="button" class="chip ${curLv === lv ? 'on' : ''}" data-mlv="${lv}">Tier ${['', 'I', 'II', 'III'][lv]} (${SIG_MULT[lv]}×)</button>`).join('')}</div>`
      : `<div class="cg-m-sw">${['common', 'rare', 'epic'].map(r => `<button type="button" class="chip ${curRar === r ? 'on' : ''}" data-mrar="${r}">${RARITY[r].label}${def.gamble ? '' : ` (${RARITY[r].mult}×)`}</button>`).join('')}</div>`;

    const obtainText = def.signature
      ? `Awarded to players who win: ${def.award}. Repeat wins upgrade Tier I → II → III.`
      : def.gamble
        ? 'High-risk Gamble card unlocked via player traits & standing. Fixed rewards with a failure penalty.'
        : def.role || def.roles?.length
          ? `Role-restricted card (${roleSummary(def)}) unlocked via player standing & attributes.`
          : 'General tactic card unlocked via player traits, standing, and OVR milestones.';

    const ownersHtml = owners.length
      ? `<div class="cg-owners">${owners.map(({ p, held: h }) => `<a class="cg-owner-pill" href="#/player/${p.id}" data-close><b>${esc(p.name)}</b> <span class="dim small">${esc(ROLE_SHORT[p.role] ?? p.role)} · ${esc(RARITY[h.rarity]?.label ?? h.rarity)}${h.rarity === 'signature' && h.lv > 1 ? ` ${['', 'I', 'II', 'III'][h.lv]}` : ''}</span></a>`).join('')}</div>`
      : '<span class="dim small">No player on your current squad holds this card yet.</span>';

    return `<div class="ch">
        <div class="row wrap" style="gap:8px">
          <h3 class="disp lg">${esc(def.name)}</h3>
          ${def.signature ? '<span class="pill hi">✦ Signature</span>' : ''}
          ${def.gamble ? '<span class="tag bad">Gamble</span>' : ''}
          ${def.repeat ? '<span class="pill">Repeatable</span>' : ''}
        </div>
        <span class="meta">Focus ${v.cost} · Rest ${rarObj.rest}g</span>
      </div>
      <div class="mbody cg-modal-body">
        <div class="cg-modal-stage">
          <div class="cg-modal-card cg-aura-${v.rarity}${def.gamble ? ' cg-aura-gamble' : ''}">
            ${cardHTML(held, 'full', { foil: v.rarity === 'epic' || v.rarity === 'signature' })}
          </div>
          ${switcher}
        </div>
        <div class="cg-modal-info">
          <div class="cg-kv-grid">
            <div class="cg-kv"><span class="caps dim">Eligibility</span><b>${esc(roleSummary(def))}</b></div>
            <div class="cg-kv"><span class="caps dim">Focus Cost</span><b class="num">${v.cost}</b></div>
            <div class="cg-kv"><span class="caps dim">Cooldown</span><b class="num">${rarObj.rest} game${rarObj.rest === 1 ? '' : 's'} rest</b></div>
            <div class="cg-kv"><span class="caps dim">Scaling</span><b>${esc(multTxt)}</b></div>
          </div>
          ${def.tags?.length ? `<div class="cg-m-sec"><span class="caps dim">Playstyle Tags</span><div class="chips" style="margin-top:4px">${def.tags.map(t => `<span class="pill">${esc(t)}</span>`).join('')}</div></div>` : ''}
          <div class="cg-m-sec"><span class="caps dim">How to Earn</span><p class="small dim" style="margin:4px 0 0;line-height:1.45">${esc(obtainText)}</p></div>
          <div class="cg-m-sec"><span class="caps dim">Held by Your Squad (${owners.length})</span><div style="margin-top:6px">${ownersHtml}</div></div>
        </div>
      </div>
      <div class="mfoot"><button type="button" class="btn btn-primary" data-close>Close</button></div>`;
  };

  modal(renderInner(), m => {
    const rebind = () => {
      on(m, '[data-mrar]', 'click', b => { curRar = b.dataset.mrar; m.innerHTML = renderInner(); rebind(); });
      on(m, '[data-mlv]', 'click', b => { curLv = +b.dataset.mlv; m.innerHTML = renderInner(); rebind(); });
    };
    rebind();
  }, { wide: true });
}

export function cardsGalleryView(el) {
  const W = state.W;
  const ownersMap = squadCardOwners(W);
  const sigCount = CARD_IDS.filter(id => CARDS[id].signature).length;
  const gambleCount = CARD_IDS.filter(id => CARDS[id].gamble).length;
  const ownedCount = ownersMap.size;

  const filtered = CARD_IDS.filter(id => {
    const def = CARDS[id];
    const v = cardView(cardHeldSpec(id));
    if (ui.cat === 'signature' && !def.signature) return false;
    if (ui.cat === 'gamble' && !def.gamble) return false;
    if (ui.cat === 'role' && !def.role && !(def.roles?.length)) return false;
    if (ui.cat === 'team' && !v?.targets.includes('team')) return false;
    if (ui.cat === 'holder' && !v?.targets.includes('holder')) return false;
    if (ui.cat === 'enemy' && !v?.targets.includes('enemy')) return false;
    if (ui.cat === 'owned' && !ownersMap.has(id)) return false;
    if (ui.tag !== 'all' && !(def.tags ?? []).includes(ui.tag)) return false;
    if (ui.cost !== 'all' && def.cost !== +ui.cost) return false;
    if (ui.q) {
      const q = ui.q.toLowerCase();
      const hay = `${def.name} ${def.award ?? ''} ${(def.tags ?? []).join(' ')} ${roleSummary(def)} ${v?.when ?? ''} ${v?.then ?? ''} ${v?.fail ?? ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const catRank = id => {
    const d = CARDS[id];
    if (d.signature) return 0;
    if (d.gamble) return 1;
    if (d.role || d.roles?.length) return 2;
    return 3;
  };
  filtered.sort((a, b) => {
    if (ui.sort === 'name') return CARDS[a].name.localeCompare(CARDS[b].name);
    if (ui.sort === 'cost') return CARDS[a].cost - CARDS[b].cost || CARDS[a].name.localeCompare(CARDS[b].name);
    return catRank(a) - catRank(b) || CARDS[a].cost - CARDS[b].cost || CARDS[a].name.localeCompare(CARDS[b].name);
  });

  const cats = [
    ['all', `All (${CARD_IDS.length})`],
    ['signature', `✦ Signature (${sigCount})`],
    ['gamble', `Gamble (${gambleCount})`],
    ['role', 'Role Cards'],
    ['team', 'Team'],
    ['holder', 'Holder'],
    ['enemy', 'Enemy'],
    ...(W ? [['owned', `Squad Held (${ownedCount})`]] : []),
  ];

  const cardsHtml = filtered.length
    ? `<div class="cg-grid">${filtered.map(id => {
        const def = CARDS[id];
        const held = cardHeldSpec(id);
        const owners = ownersMap.get(id) ?? [];
        const aura = def.signature ? 'signature' : def.gamble ? 'gamble' : ui.rarity;
        const ownedBadge = owners.length
          ? `<span class="cg-owned" title="Held by: ${esc(owners.map(o => o.p.name).join(', '))}">★ ${owners.length}</span>`
          : '';
        return `<div class="cg-slot cg-aura-${aura}" data-cg-card="${esc(id)}" role="button" tabindex="0" aria-label="Inspect ${esc(def.name)}">
          <div class="cg-card-wrap">${cardHTML(held, 'full', { foil: def.signature || ui.rarity === 'epic', inert: true })}</div>
          <div class="cg-slot-foot">
            <span class="cg-role-pill">${esc(roleSummary(def))}</span>
            ${def.gamble ? '<span class="cg-g-pill">GAMBLE</span>' : ''}
            ${def.repeat ? '<span class="cg-rep-pill" title="Repeatable">↻</span>' : ''}
            ${ownedBadge}
          </div>
        </div>`;
      }).join('')}</div>`
    : `<div class="pad">${empty('No matching cards', 'Try clearing your search or switching category filters.')}</div>`;

  el.innerHTML = `<div class="cg-page">
    <header class="card cg-hero">
      <div class="cg-hero-l">
        <div class="row wrap" style="gap:10px;align-items:baseline">
          <h1 class="disp xxl">Tactic Cards</h1>
          <span class="cg-hero-sub dim small">${CARD_IDS.length} cards · ${sigCount} Signatures · ${gambleCount} Gambles${W ? ` · <b class="gold">${ownedCount}</b> held by your squad` : ''}</span>
        </div>
        <p class="dim small" style="margin:4px 0 0">Click any card to inspect rarity scaling, cooldowns, and squad holders. Toggle preview rarity on the right to compare stat scaling.</p>
      </div>
      <div class="cg-hero-r">
        <div class="cg-preview-ctrl">
          <span class="caps dim small">Preview Rarity</span>
          <div class="chips">
            ${['common', 'rare', 'epic'].map(r => `<button type="button" class="chip ${ui.rarity === r ? 'on' : ''}" data-cg-rar="${r}">${RARITY[r].label}</button>`).join('')}
          </div>
        </div>
        <div class="cg-preview-ctrl">
          <span class="caps dim small">Sig Tier</span>
          <div class="chips">
            ${[1, 2, 3].map(lv => `<button type="button" class="chip ${ui.sigLv === lv ? 'on' : ''}" data-cg-siglv="${lv}">${['', 'I', 'II', 'III'][lv]}</button>`).join('')}
          </div>
        </div>
      </div>
    </header>

    <section class="card cg-filters">
      <div class="cg-filter-row">
        <input type="search" id="cgSearch" class="cg-search" placeholder="Search card name, trigger, effect…" value="${esc(ui.q)}">
        <div class="chips">${cats.map(([k, l]) => `<button type="button" class="chip ${ui.cat === k ? 'on' : ''}" data-cg-cat="${k}">${l}</button>`).join('')}</div>
      </div>
      <div class="cg-filter-row cg-filter-row2">
        <div class="row wrap" style="gap:6px;align-items:center">
          <span class="caps dim small">Tag</span>
          <div class="chips">${TAG_LIST.map(([k, l]) => `<button type="button" class="chip ${ui.tag === k ? 'on' : ''}" data-cg-tag="${k}">${l}</button>`).join('')}</div>
        </div>
        <div class="row wrap" style="gap:10px;align-items:center;margin-left:auto">
          <div class="row" style="gap:5px;align-items:center">
            <span class="caps dim small">Focus</span>
            <div class="chips">${[['all', 'Any'], ['1', '1'], ['2', '2'], ['3', '3']].map(([k, l]) => `<button type="button" class="chip ${ui.cost === k ? 'on' : ''}" data-cg-cost="${k}">${l}</button>`).join('')}</div>
          </div>
          <select id="cgSort" class="cg-sort" aria-label="Sort cards">
            <option value="cat" ${ui.sort === 'cat' ? 'selected' : ''}>Sort: Category</option>
            <option value="name" ${ui.sort === 'name' ? 'selected' : ''}>Sort: Name (A–Z)</option>
            <option value="cost" ${ui.sort === 'cost' ? 'selected' : ''}>Sort: Focus Cost</option>
          </select>
          <span class="dim small num">${filtered.length}/${CARD_IDS.length}</span>
        </div>
      </div>
    </section>

    <div class="cg-stage">${cardsHtml}</div>
  </div>`;

  const search = $('#cgSearch', el);
  if (search) {
    search.oninput = e => {
      ui.q = e.target.value;
      const pos = e.target.selectionStart;
      cardsGalleryView(el);
      const next = $('#cgSearch', el);
      if (next) { next.focus(); try { next.setSelectionRange(pos, pos); } catch {} }
    };
  }
  on(el, '[data-cg-cat]', 'click', b => { ui.cat = b.dataset.cgCat; cardsGalleryView(el); });
  on(el, '[data-cg-tag]', 'click', b => { ui.tag = b.dataset.cgTag; cardsGalleryView(el); });
  on(el, '[data-cg-cost]', 'click', b => { ui.cost = b.dataset.cgCost; cardsGalleryView(el); });
  on(el, '[data-cg-rar]', 'click', b => { ui.rarity = b.dataset.cgRar; cardsGalleryView(el); });
  on(el, '[data-cg-siglv]', 'click', b => { ui.sigLv = +b.dataset.cgSiglv; cardsGalleryView(el); });
  $('#cgSort', el)?.addEventListener('change', e => { ui.sort = e.target.value; cardsGalleryView(el); });
  on(el, '[data-cg-card]', 'click', s => openCardModal(W, s.dataset.cgCard, ownersMap));
  on(el, '[data-cg-card]', 'keydown', (s, e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openCardModal(W, s.dataset.cgCard, ownersMap); } });
}
