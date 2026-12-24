// AI-to-AI transfer engine: club plans, need slots, valuation, talks, free agency and telemetry.
// Pure data logic (no DOM). World mutation (money/join/remove) goes through hooks passed by club.js,
// so this module never imports club.js and stays free of cycles.
import { hashStr, mulberry32, teamPlayers, academyPlayers, team, payroll, autoStarters, ROSTER_MIN, FIRST_TEAM_MAX, ACADEMY_MAX, wageFor, isMoveLocked } from './world.js';
import { ROLES, overall, clamp } from './data.js';
import { transferWindow, smartAskingPrice, marketValue, interestScore, recordTransfer } from './transfers.js';
import { transferRoom, effectiveWageBudget, isCapEmbargoed } from './finance.js';
import { metaFit } from './meta.js';
import { isRivalry } from './people.js';
import { newsTransfer, newsBiddingWar } from './news.js';

// One place for every AI-market knob. Balance passes change these, not the algorithms.
export const TRANSFER_TUNING = {
  activity: 1.2,        // global deal volume
  aggression: 1.15,     // how often AI pays above value
  youthBias: 0.5,       // prospect vs ready-now
  competition: 1,       // how many clubs join talks for one player
  protection: 1,        // core-player resistance
  loanRate: 0.65,
  tradeRate: 0.35,
  openerSpread: [0.85, 1.22],
  maxDealsPerClubPerWindow: 3,
  paidTalkCap: 18,       // paid-transfer talks opened per weekly tick across all regions
  freeAgentCap: 180,     // free agents evaluated per weekly tick
  willingnessFloor: 0.35,
};

export const PROTECTED_LIMIT = 5; // each club may protect up to five players (premium pricing only)
const PROTECTED_PREMIUM = 1.35;

/** Lazily create the additive save fields. No SAVE_VERSION bump (repo convention). */
export function ensureTransferState(W) {
  W.transferLog ??= [];
  W.transferTalks ??= {};
  for (const t of W.teams ?? []) t.marketPlan ??= null;
}

/** Seeded RNG stream for this world. Advances per call, so repeated ticks differ but clones replay identically. */
export function transferRng(W) {
  const seed = W.transferRngState ?? hashStr([W.userTeamId ?? '', W.year ?? 0, W.day ?? 0, W.rngSalt ?? 0].join(':'));
  W.transferRngState = (seed + 0x9E3779B9) >>> 0;
  return mulberry32(seed);
}

/** Mean overall of a club's best 12 players (first team + academy). The relative yardstick for need slots. */
export function squadQuality(W, t) {
  const top = [...teamPlayers(W, t), ...academyPlayers(W, t)]
    .filter(Boolean)
    .sort((a, b) => overall(b) - overall(a))
    .slice(0, 12);
  return top.length ? top.reduce((n, p) => n + overall(p), 0) / top.length : 0;
}

function identityOf(t) {
  const rng = mulberry32(hashStr(String(t.id)));
  return { youthBias: rng(), starBias: rng(), regionBias: rng(), wageDiscipline: rng(), risk: rng() };
}

function marketWindowKey(W) {
  const w = transferWindow(W);
  return w.open ? w.key : `${W.year}:closed`;
}

/**
 * The club's transfer plan for this window: direction (win-now/balanced/develop/rebuild),
 * a stable seeded identity, protected/shop lists and open needs. Cached per window.
 */
export function clubPlan(W, t) {
  ensureTransferState(W);
  const key = marketWindowKey(W);
  if (t.marketPlan && t.marketPlan.windowKey === key) { t.marketPlan.year = W.year; return t.marketPlan; }
  const identity = t.marketPlan?.identity ?? identityOf(t);
  const sameWindow = t.marketPlan?.windowKey === key;
  const starters = teamPlayers(W, t).filter(p => t.starters.includes(p.id));
  const avgAge = starters.length ? starters.reduce((n, p) => n + p.age, 0) / starters.length : 24;
  const q = squadQuality(W, t);
  const target = String(t.target ?? '');
  let direction;
  if (t.cash < 0) direction = 'rebuild';
  else if (t.tier === 0) direction = /win|title|final/i.test(target) ? 'win-now' : (avgAge > 27 && identity.youthBias > 0.6 ? 'rebuild' : 'balanced');
  else if (t.tier === 1) direction = /promotion|win/i.test(target) ? 'win-now' : (identity.youthBias > 0.55 && t.academy.length >= 3 ? 'develop' : 'balanced');
  else direction = identity.youthBias > 0.5 && avgAge < 24 ? 'develop' : (t.cash < 150000 ? 'rebuild' : 'balanced');
  // An elite, deep squad resists a full rebuild unless the club is broke.
  if (direction === 'rebuild' && t.cash >= 0 && q > 74 && t.tier === 0 && identity.starBias > 0.7) direction = 'win-now';
  t.marketPlan = {
    year: W.year, windowKey: key, direction, horizonYears: 3, identity,
    protectedIds: sameWindow ? (t.marketPlan?.protectedIds ?? []) : [],
    shopIds: sameWindow ? (t.marketPlan?.shopIds ?? []) : [],
    needs: sameWindow ? (t.marketPlan?.needs ?? []) : [],
    windowDeals: sameWindow ? (t.marketPlan?.windowDeals ?? 0) : 0,
  };
  return t.marketPlan;
}

/** Drop cached plans (season start, tier moves, after big board/finance changes). Identity is re-derived deterministically. */
export function refreshPlans(W) {
  for (const t of W.teams ?? []) if (t.marketPlan) t.marketPlan = null;
}

// Slot levels as a fraction of squad quality Q (FM-style WANTED_STAFF ladder).
const SLOT_LEVELS = {
  star: 1.1,
  starter: 0.96,
  rotation: 0.87,
  depth: 0.8,
  prospect: 0.85,
};

/**
 * Open needs for one club this window: at most 3, highest urgency first.
 * Slots persist by role+level so talks started in an earlier week keep their status.
 */
export function clubNeeds(W, t) {
  const plan = clubPlan(W, t);
  const Q = squadQuality(W, t);
  if (!Q) return [];
  // Cache per relevant roster/budget state so repeated calls in one tick (and talks between weeks) keep slot status.
  const needsKey = [plan.windowKey, t.players.length, t.academy.length, t.starters.join(','), t.cash, transferRoom(t), payroll(W, t)].join('|');
  if (plan.needsKey === needsKey) return plan.needs;
  const squad = teamPlayers(W, t);
  const academy = academyPlayers(W, t);
  const starterPlayersList = (t.starters ?? []).map(id => W.players[id]).filter(Boolean);
  const starterQ = starterPlayersList.length
    ? starterPlayersList.reduce((n, p, idx) => n + overall(p, ROLES[idx] ?? p.role), 0) / starterPlayersList.length
    : Q;
  const weakestSubWage = squad.filter(x => !t.starters.includes(x.id) && !isMoveLocked(W, x)).sort((a, b) => overall(a) - overall(b))[0]?.wage ?? 0;
  const room = Math.max(0, effectiveWageBudget(t) - payroll(W, t) + weakestSubWage);
  const feeRoom = transferRoom(t);
  const slots = [];
  const add = (role, level, urgency, curStarterOv = 0) => {
    const baseQ = level === 'star' || level === 'starter' ? Math.max(Q, starterQ) : Q;
    const minQuality = Math.max(curStarterOv + (level === 'star' ? 3 : 2), baseQ * SLOT_LEVELS[level]);
    slots.push({
      role, level, minQuality,
      maxAge: level === 'prospect' ? 20 : plan.direction === 'develop' ? 25 : 33,
      maxFee: Math.max(0, feeRoom),
      maxWage: Math.max(0, room),
      urgency,
      status: 'open',
      candidates: [],
      createdDay: W.day,
      deadlineDay: W.day + 28,
    });
  };

  for (let i = 0; i < ROLES.length; i++) {
    const role = ROLES[i];
    const inRole = [...squad, ...academy].filter(p => p.role === role);
    const best = inRole.sort((a, b) => overall(b, role) - overall(a, role))[0];
    const starter = t.starters?.[i] ? W.players[t.starters[i]] : null;
    const bestQ = best ? overall(best, role) : 0;

    // Empty or clearly below-par role -> urgent starter slot.
    if (!starter || bestQ < starterQ * 0.86) add(role, 'starter', 0.95, bestQ);
    // Starter leaving for free soon and no protected renewal -> starter slot.
    else if (starter.contractEnd <= W.year && !plan.protectedIds.includes(starter.id)) add(role, 'starter', 0.82, bestQ);
    // Clear weakest link compared to the club's starter average -> aggressive upgrade slot.
    else if (bestQ < starterQ - 2.5 && feeRoom > 40000) add(role, plan.direction === 'win-now' ? 'star' : 'starter', plan.direction === 'win-now' ? 0.78 : 0.62, bestQ);
    // Win-now / Tier-0 clubs still look to upgrade any sub-star starter if they have budget.
    else if (plan.direction === 'win-now' && bestQ < starterQ + 1 && feeRoom > 150000) add(role, 'star', 0.52, bestQ);
    // Thin role depth.
    if (inRole.filter(p => p.squad === 'first').length < 2 && t.players.length < FIRST_TEAM_MAX) add(role, 'rotation', 0.45, 0);
  }
  // Prospect pipeline for develop/rebuild clubs.
  if ((plan.direction === 'develop' || plan.direction === 'rebuild') && academy.length < ACADEMY_MAX && plan.identity.youthBias > 0.35) {
    add(ROLES[Math.floor(plan.identity.youthBias * ROLES.length)] ?? ROLES[0], 'prospect', 0.3);
  }

  // Keep at most 3, prioritizing urgency; persist status from the previous window state.
  const prev = new Map((t.marketPlan?.needs ?? []).map(s => [`${s.role}:${s.level}`, s]));
  const kept = slots.sort((a, b) => b.urgency - a.urgency).slice(0, 3).map(s => {
    const old = prev.get(`${s.role}:${s.level}`);
    return old ? { ...s, status: old.status, createdDay: old.createdDay, candidates: old.candidates ?? [] } : s;
  });
  t.marketPlan.needs = kept;
  t.marketPlan.needsKey = needsKey;
  return kept;
}

/** Once-per-tick index of every market-eligible player by role, best first. */
export function buildMarketIndex(W) {
  const index = new Map(ROLES.map(r => [r, []]));
  for (const p of Object.values(W.players)) {
    if (!p || p.retired || !p.teamId || p.loan || p.preContract || isMoveLocked(W, p)) continue;
    index.get(p.role)?.push(p.id);
  }
  for (const ids of index.values()) ids.sort((a, b) => overall(W.players[b]) - overall(W.players[a]));
  return index;
}

/** Rank at most 40 candidates for a slot. Skips too-good/too-weak, unaffordable and unavailable players. */
export function shortlistSlot(W, t, slot, index) {
  const out = [];
  for (const pid of index.get(slot.role) ?? []) {
    const p = W.players[pid];
    if (!p || p.teamId === t.id) continue;
    if (isMoveLocked(W, p)) continue; // must stay at least one split at a new club
    if (p.teamId === W.userTeamId) continue; // user players only through the offer flow
    const seller = team(W, p.teamId);
    if (!seller || seller.players.length <= ROSTER_MIN) continue;
    const ov = overall(p, slot.role);
    const eff = slot.level === 'prospect' ? ov * 0.6 + p.potential * 0.4 : ov;
    if (eff < slot.minQuality * 0.85) continue;
    // Only cap upside for depth/rotation/prospect roles; starter/star slots welcome any affordable upgrade!
    if ((slot.level === 'rotation' || slot.level === 'depth' || slot.level === 'prospect') && eff > slot.minQuality * 1.2) continue;
    if (p.age > slot.maxAge) continue;
    const price = smartAskingPrice(W, p, t);
    if (slot.maxFee && price > slot.maxFee) continue;
    const wage = wageFor(p);
    if (slot.maxWage && wage > slot.maxWage) continue;
    const gap = eff - slot.minQuality;
    const youth = p.age <= 20 ? (p.potential - ov) * 0.8 + (slot.level === 'prospect' ? 10 : 0) : 0;
    const region = seller.region === t.region ? 12 : -8;
    const poach = (seller.tier > t.tier ? 10 : 0) + ((t.rep ?? 50) - (seller.rep ?? 50) >= 12 ? 8 : 0);
    const availability = (p.listed ? 12 : 0) + (p.wantsOut ? 10 : 0) + (p.contractEnd <= W.year ? 8 : 0);
    const priceFit = slot.maxFee ? clamp(1 - price / slot.maxFee, 0, 1) * 8 : 0;
    out.push({ pid, score: Math.max(0, gap * 3.2 + youth + region + poach + availability + priceFit), price, wage });
    if (out.length >= 40) break;
  }
  return out.sort((a, b) => b.score - a.score);
}

/** Small chemistry nudge from traits a club likes/dislikes. */
function chemistryFit(W, t, p) {
  let v = 0;
  if (p.traits?.includes('Team player') || p.traits?.includes('Shotcaller')) v += 0.05;
  if (p.traits?.includes('Hot-headed') || p.traits?.includes('Tilts when behind')) v -= 0.05;
  return v;
}

/** The most a buyer would pay: market value adjusted by need, plan, scarcity, contract, rivalry, meta and risk. */
export function buyerValuation(W, buyer, p, slot = null) {
  const plan = clubPlan(W, buyer);
  const seller = p.teamId ? team(W, p.teamId) : null;
  const needGap = slot
    ? clamp((overall(p, slot.role ?? p.role) - (slot.minQuality ?? 0) * 0.8) / Math.max(1, (slot.minQuality ?? 1) * 0.4), 0, 2) + 0.5
    : 1;
  const planFit = 1 + plan.identity.youthBias * (p.age <= 21 ? 0.2 : -0.1)
    + plan.identity.starBias * (overall(p) >= 68 ? 0.15 : 0);
  const scarcity = buyer.starters?.[ROLES.indexOf(p.role)] ? 1 : 1.15;
  const contractFactor = p.contractEnd <= W.year ? 0.7 : 1;
  const rivalryMult = seller && isRivalry(W, buyer.id, seller.id) ? 1.15 : 1;
  const meta = 1 + clamp(metaFit(W, p), -0.1, 0.25);
  const risk = 1 + (plan.identity.risk - 0.5) * 0.3 * TRANSFER_TUNING.aggression;
  const value = marketValue(W, p) * needGap * planFit * scarcity * contractFactor * rivalryMult * meta * risk;
  return Math.max(5000, Math.round(value / 1000) * 1000);
}

/** The least a seller would accept: asking price adjusted by plan, replacement difficulty and contract. */
export function sellerReservation(W, seller, p, buyer = null) {
  const plan = clubPlan(W, seller);
  let m = 1;
  if (plan.shopIds?.includes(p.id)) m *= 0.9;
  if (!p.listed && plan.protectedIds?.includes(p.id)) m *= PROTECTED_PREMIUM; // protected = premium price only
  const cover = [...teamPlayers(W, seller), ...academyPlayers(W, seller)].filter(x => x.id !== p.id && x.role === p.role).length;
  const replacement = cover === 0 ? 1.25 : cover === 1 ? 1.1 : 1;
  // Contract length is already priced by smartAskingPrice; don't discount it twice.
  return Math.max(5000, Math.round((smartAskingPrice(W, p, buyer ?? undefined) * m * replacement) / 1000) * 1000);
}

/**
 * Start a bidding talk for one player. `suitors` is [{ club, slot }]; each offer stores the
 * buyer's valuation ceiling, the seller's asking price and the bid history.
 */
export function openTalks(W, p, suitors) {
  ensureTransferState(W);
  const seller = p.teamId ? team(W, p.teamId) : null;
  const asking = seller ? sellerReservation(W, seller, p) : 0;
  const offers = suitors.map(({ club, slot }) => ({
    clubId: club.id,
    slotRole: slot?.role ?? p.role,
    slotLevel: slot?.level ?? 'starter',
    ceiling: buyerValuation(W, club, p, slot),
    bid: 0,
    round: 0,
    active: true,
  }));
  W.transferTalks[p.id] = { pid: p.id, stage: 'bidding', asking, offers, winnerClubId: null, fee: 0, counter: 0 };
  return W.transferTalks[p.id];
}

/** Reopen the need slot of a losing suitor so the club can pivot to another target. */
function reopenSlot(W, offer) {
  const club = team(W, offer.clubId);
  const slot = club?.marketPlan?.needs?.find(s => s.role === offer.slotRole && s.level === offer.slotLevel);
  if (slot) slot.status = 'open';
}

/**
 * Run up to three bid rounds for every open talk and pick a winner when the best bid reaches
 * the seller's asking price. Losers' slots reopen. Returns the talks that reached 'terms'.
 */
export function advanceTalks(W, rng = transferRng(W)) {
  ensureTransferState(W);
  const agreed = [];
  for (const talk of Object.values(W.transferTalks)) {
    if (talk.stage !== 'bidding') continue;
    const p = W.players[talk.pid];
    const seller = p?.teamId ? team(W, p.teamId) : null;
    if (!p || !seller) { talk.stage = 'collapsed'; continue; }
    talk.asking = sellerReservation(W, seller, p);
    const [lo, hi] = TRANSFER_TUNING.openerSpread;

    for (let round = 1; round <= 3 && !talk.winnerClubId; round++) {
      for (const o of talk.offers) {
        if (!o.active) continue;
        if (o.round >= round) continue;
        const opener = lo + rng() * (hi - lo);
        o.bid = Math.round(Math.min(o.ceiling, Math.max(5000, (o.round === 0 ? talk.asking * opener : o.bid * 1.1))) / 1000) * 1000;
        o.round = round;
      }
      const active = talk.offers.filter(o => o.active).sort((a, b) => b.bid - a.bid);
      if (!active.length) break;
      if (active[0].bid >= talk.asking) {
        talk.winnerClubId = active[0].clubId;
        talk.fee = active[0].bid;
      } else {
        talk.counter = Math.max(talk.asking, Math.round(active[0].bid * 1.1 / 1000) * 1000);
        for (const o of active) if (o.ceiling < talk.asking && o.round >= 2) o.active = false;
      }
    }

    if (!talk.winnerClubId) {
      // Last-minute compromise: a seller meets a bid within 5% of the ask.
      const best = talk.offers.filter(o => o.active).sort((a, b) => b.bid - a.bid)[0];
      if (best && best.bid >= talk.asking * 0.95) { talk.winnerClubId = best.clubId; talk.fee = best.bid; }
    }
    if (talk.winnerClubId) {
      talk.stage = 'terms';
      for (const o of talk.offers) {
        const won = o.clubId === talk.winnerClubId;
        if (!won && o.active) reopenSlot(W, o);
        o.active = won;
      }
      agreed.push(talk);
    } else {
      talk.stage = 'collapsed';
      for (const o of talk.offers) if (o.active) reopenSlot(W, o);
    }
  }
  return agreed;
}

/**
 * Complete fee-agreed talks: negotiate personal terms with the winning bidder first, then the
 * next-best suitor if the player rejects. Commits through the world hooks.
 */
export function resolveTalks(W, hooks) {
  ensureTransferState(W);
  const done = [];
  for (const talk of Object.values(W.transferTalks)) {
    if (talk.stage !== 'terms') continue;
    const p = W.players[talk.pid];
    const seller = p?.teamId ? team(W, p.teamId) : null;
    if (!p || !seller || p.loan || p.preContract || isMoveLocked(W, p) || seller.players.length <= ROSTER_MIN) { talk.stage = 'collapsed'; continue; }
    const ranked = [...talk.offers].sort((a, b) => b.bid - a.bid);
    let completed = false;
    for (const offer of ranked) {
      const buyer = team(W, offer.clubId);
      if (!buyer || offer.bid <= 0 || buyer.id === seller.id) continue;
      if (buyer.cash < offer.bid || transferRoom(buyer) < offer.bid) { reopenSlot(W, offer); continue; }
      if (isCapEmbargoed(buyer)) continue;
      // If roster is full or wage room is tight, cut a clearly weaker unlocked non-starter to make room for an upgrade.
      let cut = null;
      const baseRoom = Math.max(0, effectiveWageBudget(buyer) - payroll(W, buyer));
      if (buyer.players.length >= FIRST_TEAM_MAX || baseRoom < wageFor(p)) {
        const weak = teamPlayers(W, buyer)
          .filter(x => !buyer.starters.includes(x.id) && !isMoveLocked(W, x))
          .sort((a, b) => overall(a) - overall(b))[0];
        if (weak && overall(p) >= overall(weak) + 3 && buyer.players.length > ROSTER_MIN) cut = weak;
        else if (buyer.players.length >= FIRST_TEAM_MAX) { reopenSlot(W, offer); continue; }
      }
      const room = Math.max(0, effectiveWageBudget(buyer) - payroll(W, buyer) + (cut?.wage ?? 0));
      if (room < 5000) { reopenSlot(W, offer); continue; }
      // Try the standard package, then stretch (still inside the wage budget) before giving up.
      const wages = [...new Set([
        Math.floor(Math.min(room, Math.round(wageFor(p) * 1.15 / 500) * 500) / 500) * 500,
        Math.floor(Math.min(room, Math.round(wageFor(p) * 1.4 / 500) * 500) / 500) * 500,
      ])].filter(w => w >= 5000);
      let terms = null;
      for (const wage of wages) {
        const r = negotiateTerms(W, p, buyer, { wage, years: 2, role: offer.slotRole });
        if (r.ok) { terms = r; break; }
      }
      if (!terms) { reopenSlot(W, offer); continue; }
      if (cut) {
        hooks.removeFromClub(W, cut);
        if (!W.freeAgents.includes(cut.id)) W.freeAgents.push(cut.id);
        recordTransfer(W, cut, buyer.id, null, 0, 'release', 0);
      }
      hooks.money(W, buyer, -offer.bid, 'transfers');
      hooks.money(W, seller, offer.bid, 'transfers');
      hooks.removeFromClub(W, p);
      hooks.join(W, buyer, p, { wage: terms.wage, years: terms.years, squad: 'first' });
      hooks.autoStarters?.(W, buyer);
      hooks.autoStarters?.(W, seller);
      talk.winnerClubId = buyer.id;
      talk.fee = offer.bid;
      talk.stage = 'done';
      recordTransfer(W, p, seller.id, buyer.id, offer.bid, 'transfer', terms.wage);
      newsTransfer(W, p, seller, buyer, offer.bid);
      if (talk.offers.length > 1) newsBiddingWar(W, p, talk.offers.length, buyer, offer.bid);
      logTransfer(W, {
        kind: 'deal', from: seller.id, to: buyer.id, pid: p.id, fee: offer.bid,
        value: marketValue(W, p), fromTier: seller.tier, toTier: buyer.tier, reason: 'paid',
      });
      done.push({ pid: p.id, from: seller.id, to: buyer.id, fee: offer.bid });
      completed = true;
      break;
    }
    if (!completed) talk.stage = 'collapsed';
  }
  return done;
}

/**
 * How willing player `p` is to join club `t` on `terms` (0..1). Mirrors the user-side
 * termsLikelihood inputs (money, morale, club level, role, rivalry, just-joined) so AI and
 * user deals speak the same language.
 */
export function willingnessScore(W, p, t, terms = {}) {
  const wage = terms.wage ?? wageFor(p);
  const years = terms.years ?? 2;
  const ask = wageFor(p) * (1 + Math.max(0, (60 - t.rep) / 200));
  const value = (wage * years + (terms.bonus ?? 0)) / Math.max(1, ask * years);
  let l = 0.5 + (value - 1) * 2.2;
  l += ((p.morale ?? 60) - 60) / 200;
  // Club level vs player ability.
  l += clamp((squadQuality(W, t) - overall(p)) / 40, -0.25, 0.25);
  // Promised role: a clear starting spot helps.
  if (terms.role) {
    const idx = ROLES.indexOf(terms.role);
    const cur = t.starters?.[idx] ? W.players[t.starters[idx]] : null;
    if (!cur || overall(p, terms.role) > overall(cur, terms.role)) l += 0.15;
  }
  // Just joined another club (from the transfer history).
  const last = p.transfers?.[0];
  if (last && last.year === W.year && last.toId === p.teamId) l -= 0.3;
  // Cross-region move and rivalry with the current club.
  if (p.region && p.region !== t.region) l -= 0.05;
  const from = p.teamId ? team(W, p.teamId) : null;
  if (from && isRivalry(W, from.id, t.id)) l -= 0.2;
  return clamp(l, 0, 1);
}

/** Offer personal terms. Below 0.5 willingness the player rejects and the club moves on. */
export function negotiateTerms(W, p, t, terms = {}) {
  const ask = Math.round(wageFor(p) * (1 + Math.max(0, (60 - t.rep) / 200)) / 500) * 500;
  const wage = terms.wage ?? ask;
  const years = terms.years ?? 2;
  const l = willingnessScore(W, p, t, { ...terms, wage, years });
  if (l < 0.5) return { ok: false, likelihood: l, wage, years, msg: `${p.name} rejects the terms.` };
  return { ok: true, likelihood: l, wage, years, msg: `${p.name} agrees to ${years} year(s).` };
}

/** Up to five protected players for the user's club (premium pricing only, never a hard block). */
export function protectedIdsOf(W, t) {
  if (!t) return [];
  if (W?.userTeamId === t.id) {
    t.protectedIds = (t.protectedIds ?? []).filter(id => W.players[id]?.teamId === t.id);
    return t.protectedIds;
  }
  return clubPlan(W, t).protectedIds ?? [];
}

/** Protect/unprotect one of the user's players. Returns an error string or null. */
export function setProtected(W, pid, on = true) {
  const t = team(W, W.userTeamId), p = W.players[pid];
  if (!t || !p || p.teamId !== t.id) return 'Player is not at your club.';
  t.protectedIds = (t.protectedIds ?? []).filter(id => W.players[id]?.teamId === t.id);
  if (on) {
    if (p.listed) return 'Unlist the player before protecting them.';
    if (t.protectedIds.includes(pid)) return null;
    if (t.protectedIds.length >= PROTECTED_LIMIT) return `You can protect at most ${PROTECTED_LIMIT} players.`;
    t.protectedIds.push(pid);
  } else {
    t.protectedIds = t.protectedIds.filter(id => id !== pid);
  }
  return null;
}

/**
 * Refresh the club's protected core (up to five best non-listed players, preferring signature
 * and starting players) and its shop list (surplus, expiring, rebuild assets, prospects blocked
 * by a starter). Max 5 on each list; protected means premium pricing only.
 */
export function chooseShopList(W, t) {
  const plan = clubPlan(W, t);
  const squad = teamPlayers(W, t);
  const academy = academyPlayers(W, t);
  const ranked = [...squad].filter(p => p && !p.listed).sort((a, b) =>
    (b.sig ? 1 : 0) - (a.sig ? 1 : 0) ||
    (t.starters.includes(b.id) ? 1 : 0) - (t.starters.includes(a.id) ? 1 : 0) ||
    overall(b) - overall(a) || String(a.id).localeCompare(String(b.id)));
  plan.protectedIds = ranked.slice(0, PROTECTED_LIMIT).map(p => p.id);
  const shop = [];
  for (const p of squad) {
    if (plan.protectedIds.includes(p.id)) continue;
    const roleCount = squad.filter(x => x.role === p.role).length;
    const surplus = !t.starters.includes(p.id) && roleCount > 2;
    const expiring = p.contractEnd <= W.year;
    const rebuild = plan.direction === 'rebuild' && overall(p) >= 65;
    const blocked = academy.some(a => a.role === p.role && overall(a) >= overall(p) - 3);
    if (surplus || expiring || rebuild || blocked) shop.push(p.id);
  }
  plan.shopIds = shop.slice(0, 5);
  return plan.shopIds;
}

/**
 * May the club sell `p` for `offer`? A protected starter is blocked unless the fee clears the
 * reservation times the protection factor; near the deadline a starter with no cover is blocked.
 */
export function canSell(W, t, p, offer = 0, { nearDeadline = false } = {}) {
  if (isMoveLocked(W, p)) return false;
  const plan = clubPlan(W, t);
  if (!t.starters.includes(p.id)) return true;
  if (!p.listed && plan.protectedIds.includes(p.id) && offer < sellerReservation(W, t, p) * TRANSFER_TUNING.protection) return false;
  if (nearDeadline) {
    const cover = [...teamPlayers(W, t), ...academyPlayers(W, t)].filter(x => x.id !== p.id && x.role === p.role).length;
    if (cover === 0) return false;
  }
  return true;
}

/** After a sale: promote a same-role academy player, else open (or raise) a starter need for the role. */
export function repairSquad(W, t, role, hooks = {}) {
  const plan = clubPlan(W, t);
  const prospect = academyPlayers(W, t).filter(p => p.role === role).sort((a, b) => overall(b) - overall(a))[0];
  if (prospect && t.players.length < FIRST_TEAM_MAX) {
    t.academy = t.academy.filter(id => id !== prospect.id);
    t.players.push(prospect.id);
    prospect.squad = 'first';
    hooks.autoStarters?.(W, t);
    return { ok: true, via: 'academy', pid: prospect.id };
  }
  const needs = clubNeeds(W, t);
  let slot = needs.find(s => s.role === role && s.level === 'starter');
  if (!slot) {
    slot = {
      role, level: 'starter', minQuality: squadQuality(W, t) * SLOT_LEVELS.starter,
      maxAge: plan.direction === 'develop' ? 25 : 33, maxFee: transferRoom(t),
      maxWage: Math.max(0, effectiveWageBudget(t) - payroll(W, t)), urgency: 1,
      status: 'open', candidates: [], createdDay: W.day, deadlineDay: W.day + 14,
    };
    plan.needs = [slot, ...(plan.needs ?? [])].slice(0, 3);
  } else {
    slot.urgency = 1;
  }
  return { ok: true, via: 'need', slot };
}

/** Whether an AI club renews an expiring player, and on what terms. Replaces the flat 70% roll. */
export function renewDecision(W, t, p) {
  if (isCapEmbargoed(t)) return { renew: false, reason: 'cap-embargo' };
  const plan = clubPlan(W, t);
  const q = squadQuality(W, t);
  const keeper = plan.protectedIds.includes(p.id) ||
    (t.starters.includes(p.id) && overall(p) >= q * 0.85 && !plan.shopIds.includes(p.id));
  const need = (plan.needs ?? []).some(s => s.role === p.role);
  if (!keeper && !need) return { renew: false, reason: 'plan' };
  const room = effectiveWageBudget(t) - payroll(W, t) + p.wage;
  if (wageFor(p) > room) return { renew: false, reason: 'cap' };
  const terms = {
    wage: Math.round(wageFor(p) * (keeper ? 1.1 : 1) / 500) * 500,
    years: keeper ? 3 : 1,
    role: p.role,
  };
  const willing = willingnessScore(W, p, t, terms);
  return willing >= 0.5 ? { renew: true, terms } : { renew: false, reason: 'player' };
}

/** AI clubs approach expiring players from other clubs after day 180 (same rules as the user's Bosman). */
export function aiPreContracts(W) {
  ensureTransferState(W);
  if ((W.day ?? 0) < 180) return 0;
  // Count already-agreed future arrivals so a club never stacks past its first-team cap.
  const pendingByClub = {};
  for (const x of Object.values(W.players)) if (x?.preContract?.to) pendingByClub[x.preContract.to] = (pendingByClub[x.preContract.to] ?? 0) + 1;
  let n = 0;
  for (const t of W.teams) {
    if (t.id === W.userTeamId || isCapEmbargoed(t)) continue;
    if (t.players.length + (pendingByClub[t.id] ?? 0) >= FIRST_TEAM_MAX) continue;
    const slot = clubNeeds(W, t)[0];
    if (!slot) continue;
    const cands = Object.values(W.players).filter(p =>
      p && !p.retired && p.teamId && p.teamId !== t.id && p.teamId !== W.userTeamId &&
      !p.preContract && !p.loan && !isMoveLocked(W, p) && p.contractEnd <= W.year && p.role === slot.role &&
      overall(p) >= slot.minQuality * 0.85 && overall(p) <= slot.minQuality * 1.2 &&
      wageFor(p) <= slot.maxWage && payroll(W, t) + wageFor(p) <= effectiveWageBudget(t),
    ).sort((a, b) => overall(b) - overall(a)).slice(0, 8);
    const target = cands.find(p => willingnessScore(W, p, t, {
      wage: Math.round(wageFor(p) * 1.2 / 500) * 500, years: 2, role: slot.role,
    }) >= 0.5);
    if (!target) continue;
    target.preContract = {
      to: t.id, wage: Math.round(wageFor(target) * 1.2 / 500) * 500, years: 2,
      bonus: 0, promises: [], year: W.year + 1,
    };
    pendingByClub[t.id] = (pendingByClub[t.id] ?? 0) + 1;
    logTransfer(W, { kind: 'pre-contract', from: target.teamId, to: t.id, pid: target.id, fee: 0, value: marketValue(W, target) });
    n++;
  }
  return n;
}

/**
 * Free-agent market. In the off-season every interested club competes with a package and the
 * player picks one winner; in-season only clubs below the roster minimum may sign (emergency).
 */
export function runFreeAgency(W, hooks) {
  ensureTransferState(W);
  if (!transferWindow(W).open) return 0;
  const offSeason = transferWindow(W).name === 'Off-season';
  const pool = (W.freeAgents ?? []).map(id => W.players[id])
    .filter(p => p && !p.retired && !p.teamId)
    .sort((a, b) => (hashStr(a.id + ':' + W.day) % 997) - (hashStr(b.id + ':' + W.day) % 997));
  let signed = 0;
  for (const p of pool.slice(0, TRANSFER_TUNING.freeAgentCap)) {
    if (isMoveLocked(W, p)) continue; // released before serving one split: cannot sign elsewhere yet
    const suitors = [];
    for (const t of W.teams) {
      if (t.id === W.userTeamId || isCapEmbargoed(t)) continue;
      if (!offSeason && t.players.length >= ROSTER_MIN) {
        // Mid-season free-agency upgrades: allow signing a clear starter upgrade (+3 OVR over current starter)
        const roleIdx = ROLES.indexOf(p.role);
        const curStarter = roleIdx >= 0 && t.starters?.[roleIdx] ? W.players[t.starters[roleIdx]] : null;
        if (curStarter && overall(p, p.role) < overall(curStarter, p.role) + 3) continue;
      }
      const squad = p.age <= 20 && t.academy.length < ACADEMY_MAX && overall(p) < 66 ? 'academy' : 'first';
      // A full club may still upgrade: it must drop a clearly weaker non-starter.
      let replace = null;
      if (squad === 'first' && t.players.length >= FIRST_TEAM_MAX) {
        const weak = teamPlayers(W, t).filter(x => !t.starters.includes(x.id) && !isMoveLocked(W, x)).sort((a, b) => overall(a) - overall(b))[0];
        if (!weak || overall(p) <= overall(weak) + 2) continue;
        replace = weak;
      }
      const room = effectiveWageBudget(t) - payroll(W, t) + (replace?.wage ?? 0);
      if (room < 5000) continue;
      const proxy = replace ? { ...t, players: t.players.filter(id => id !== replace.id) } : t;
      const r = interestScore(W, p, proxy);
      if (!r) continue;
      const wage = Math.floor(Math.min(room, Math.max(wageFor(p), wageFor(p) * (1 + r.score / 400))) / 500) * 500;
      if (wage < 5000) continue;
      const years = p.age <= 21 ? 3 : 2;
      const willing = willingnessScore(W, p, proxy, { wage, years, role: p.role });
      if (willing < TRANSFER_TUNING.willingnessFloor) continue;
      suitors.push({ club: t, wage, years, willing, replace, squad });
    }
    if (!suitors.length) continue;
    suitors.sort((a, b) => (b.willing + b.wage / 1e6) - (a.willing + a.wage / 1e6));
    const win = suitors[0];
    if (win.replace) {
      hooks.removeFromClub?.(W, win.replace);
      W.freeAgents.push(win.replace.id);
    }
    hooks.join(W, win.club, p, { wage: win.wage, years: win.years, squad: win.squad });
    hooks.autoStarters?.(W, win.club);
    recordTransfer(W, p, null, win.club.id, 0, 'free', win.wage);
    newsTransfer(W, p, null, win.club, 0);
    logTransfer(W, {
      kind: 'deal', from: null, to: win.club.id, pid: p.id, fee: 0,
      value: marketValue(W, p), fromTier: null, toTier: win.club.tier, reason: 'free',
    });
    signed++;
  }
  return signed;
}

/**
 * Senior AI loans during a window: surplus non-starters go to a same-region club in a lower
 * tier where they would start (borrower pays 70% of wages). Academy loans stay in calendar.js.
 */
export function runAiLoans(W) {
  ensureTransferState(W);
  if (!transferWindow(W).open) return 0;
  const rng = transferRng(W);
  let n = 0;
  const taken = new Set(); // one loanee per host so a later autoStarters can't displace an earlier one
  for (const parent of W.teams) {
    if (parent.id === W.userTeamId || parent.players.length <= ROSTER_MIN) continue;
    const surplus = teamPlayers(W, parent)
      .filter(p => p && !parent.starters.includes(p.id) && !p.loan && !isMoveLocked(W, p) && p.contractEnd > W.year)
      .sort((a, b) => overall(a) - overall(b));
    for (const p of surplus.slice(0, 2)) {
      if (rng() > 0.03 * TRANSFER_TUNING.loanRate) continue;
      const host = W.teams.find(h =>
        h.id !== parent.id && h.id !== W.userTeamId && h.region === parent.region && !taken.has(h.id) &&
        h.tier > parent.tier && h.players.length < FIRST_TEAM_MAX &&
        (!h.starters?.[ROLES.indexOf(p.role)] || overall(p, p.role) > overall(W.players[h.starters[ROLES.indexOf(p.role)]], p.role) + 2),
      );
      if (!host) continue;
      parent.players = parent.players.filter(id => id !== p.id);
      if (parent.starters.includes(p.id)) { parent.starters = parent.starters.filter(id => id !== p.id); autoStarters(W, parent); }
      host.players.push(p.id);
      p.teamId = host.id;
      p.squad = 'first';
      p.loan = { from: parent.id, origSquad: 'first', untilYear: W.year, wageShare: 0.7 };
      autoStarters(W, host);
      if (!host.starters.includes(p.id)) { // not actually starting -> undo
        host.players = host.players.filter(id => id !== p.id);
        delete p.loan;
        p.teamId = parent.id;
        parent.players.push(p.id);
        autoStarters(W, host);
        continue;
      }
      logTransfer(W, { kind: 'loan', from: parent.id, to: host.id, pid: p.id, fee: 0, value: marketValue(W, p) });
      recordTransfer(W, p, parent.id, host.id, 0, 'loan', p.wage);
      taken.add(host.id);
      n++;
    }
  }
  return n;
}

/**
 * Rare 1-for-1 swap plus cash when two clubs' top needs complement each other and the two
 * players are within 15% in value. Returns the deal or null.
 */
export function tryAiTrade(W, a, b, hooks) {
  if (!a || !b || a.id === b.id) return null;
  const planA = clubPlan(W, a), planB = clubPlan(W, b);
  const slotA = planA.needs?.[0], slotB = planB.needs?.[0];
  if (!slotA || !slotB) return null;
  const pickFor = (from, to, slot) => teamPlayers(W, from)
    .filter(p => p && !p.loan && !p.preContract && !isMoveLocked(W, p) && p.role === slot.role && overall(p) >= (slot.minQuality ?? 0) * 0.85 &&
      !from.marketPlan?.protectedIds?.includes(p.id))
    .sort((x, y) => overall(y) - overall(x))[0];
  const fromB = pickFor(b, a, slotA);
  const fromA = pickFor(a, b, slotB);
  if (!fromA || !fromB) return null;
  const vA = marketValue(W, fromA), vB = marketValue(W, fromB);
  if (Math.abs(vA - vB) > Math.max(vA, vB) * 0.15) return null;
  const cash = Math.max(0, Math.round((vB - vA) / 1000) * 1000); // A pays the difference
  if (cash > transferRoom(a) || cash > a.cash) return null;
  if (payroll(W, a) - fromA.wage + fromB.wage > effectiveWageBudget(a)) return null;
  if (payroll(W, b) - fromB.wage + fromA.wage > effectiveWageBudget(b)) return null;

  hooks.removeFromClub(W, fromA);
  hooks.removeFromClub(W, fromB);
  hooks.join(W, b, fromA, { wage: fromA.wage, years: 2, squad: 'first' });
  hooks.join(W, a, fromB, { wage: fromB.wage, years: 2, squad: 'first' });
  if (cash) { hooks.money(W, a, -cash, 'transfers'); hooks.money(W, b, cash, 'transfers'); }
  hooks.autoStarters?.(W, a);
  hooks.autoStarters?.(W, b);
  recordTransfer(W, fromA, a.id, b.id, 0, 'swap', fromA.wage);
  recordTransfer(W, fromB, b.id, a.id, 0, 'swap', fromB.wage);
  logTransfer(W, { kind: 'deal', from: a.id, to: b.id, pid: fromB.id, fee: 0, value: vB, fromTier: a.tier, toTier: b.tier, reason: 'trade' });
  logTransfer(W, { kind: 'deal', from: b.id, to: a.id, pid: fromA.id, fee: 0, value: vA, fromTier: b.tier, toTier: a.tier, reason: 'trade' });
  return { a: fromA.id, b: fromB.id, cash };
}

/**
 * One weekly pass of the whole AI market. Every AI club is planned and evaluated; expensive
 * shortlisting/talks only run for clubs with an open urgent slot and deal room. Hooks:
 * { money, join, removeFromClub, autoStarters, aiMarket }.
 */
export function runTransferAI(W, hooks = {}) {
  ensureTransferState(W);
  const stats = { clubs: 0, slots: 0, talks: 0, deals: 0, loans: 0, trades: 0, free: 0, preContracts: 0 };
  if (!transferWindow(W).open) return stats;
  const rng = transferRng(W);
  const aiTeams = W.teams.filter(t => t.id !== W.userTeamId && !isCapEmbargoed(t));
  stats.clubs = aiTeams.length;

  // 1. Plans, protection, shop lists and deadwood trimming.
  for (const t of aiTeams) {
    clubPlan(W, t);
    chooseShopList(W, t);
    // Reset stale shortlisting/paused slots from prior weeks so clubs keep hunting.
    for (const s of t.marketPlan?.needs ?? []) {
      if (s.status === 'shortlisting' || s.status === 'paused') s.status = 'open';
    }
    // Trim deadwood: list clearly below-par non-starters and release excess deadweight near cap.
    const starters = (t.starters ?? []).map(id => W.players[id]).filter(Boolean);
    const sQ = starters.length ? starters.reduce((n, p) => n + overall(p), 0) / starters.length : squadQuality(W, t);
    const bench = teamPlayers(W, t)
      .filter(p => p && !t.starters.includes(p.id) && !p.loan && !isMoveLocked(W, p))
      .sort((a, b) => overall(a) - overall(b));
    for (const b of bench) {
      if (overall(b) < sQ - 8 && b.age >= 22) b.listed = true;
    }
    if (t.players.length >= FIRST_TEAM_MAX - 1 && bench.length && overall(bench[0]) < sQ - 11 && bench[0].age >= 23 && t.players.length > ROSTER_MIN + 1) {
      const cut = bench[0];
      hooks.removeFromClub?.(W, cut);
      if (!W.freeAgents.includes(cut.id)) W.freeAgents.push(cut.id);
      recordTransfer(W, cut, t.id, null, 0, 'release', 0);
    }
  }

  // 2. Needs and shortlists.
  const index = buildMarketIndex(W);
  for (const t of aiTeams) {
    if ((t.marketPlan.windowDeals ?? 0) >= TRANSFER_TUNING.maxDealsPerClubPerWindow) continue;
    for (const slot of clubNeeds(W, t)) {
      if (slot.status !== 'open' || slot.urgency < 0.3) continue;
      const cands = shortlistSlot(W, t, slot, index).slice(0, 3);
      if (!cands.length) { slot.status = 'paused'; continue; }
      slot.candidates = cands;
      slot.status = 'shortlisting';
      stats.slots++;
    }
  }

  // 3. Open talks where clubs shortlist the same player (capped).
  const byPlayer = new Map();
  for (const t of aiTeams) {
    for (const slot of t.marketPlan?.needs ?? []) {
      if (slot.status !== 'shortlisting') continue;
      for (const c of slot.candidates.slice(0, 3)) {
        if (!byPlayer.has(c.pid)) byPlayer.set(c.pid, []);
        byPlayer.get(c.pid).push({ club: t, slot });
      }
    }
  }
  const nearDeadline = (transferWindow(W).daysLeft ?? 99) <= 10;
  // Prioritize highest-urgency / highest-OVR targets across all regions (seeded tie-break so one region never hogs talks).
  const rankedTargets = [...byPlayer.entries()]
    .map(([pid, suitors]) => {
      const p = W.players[pid];
      const maxUrg = Math.max(...suitors.map(s => s.slot.urgency ?? 0));
      const multBonus = Math.min(0.4, (suitors.length - 1) * 0.15);
      return { pid, suitors, score: maxUrg + multBonus + (p ? overall(p) / 200 : 0) + rng() * 0.25 };
    })
    .sort((a, b) => b.score - a.score);
  for (const { pid, suitors } of rankedTargets) {
    if (stats.talks >= TRANSFER_TUNING.paidTalkCap) break;
    const p = W.players[pid];
    if (!p || !p.teamId || p.teamId === W.userTeamId) continue;
    if (['bidding', 'terms'].includes(W.transferTalks[pid]?.stage)) continue;
    const seller = team(W, p.teamId);
    if (!seller) continue;
    if (!canSell(W, seller, p, buyerValuation(W, suitors[0].club, p, suitors[0].slot), { nearDeadline })) continue;
    openTalks(W, p, suitors.slice(0, 3));
    for (const s of suitors) s.slot.status = 'talking';
    stats.talks++;
  }

  // 3b. Seller-driven: a listed player pulls buyers even without a pre-existing slot.
  const listedPlayers = Object.values(W.players)
    .filter(p => p && !p.retired && p.listed && p.teamId && p.teamId !== W.userTeamId && !isMoveLocked(W, p))
    .sort((a, b) => overall(b) - overall(a));
  for (const p of listedPlayers) {
    if (stats.talks >= TRANSFER_TUNING.paidTalkCap) break;
    if (['bidding', 'terms'].includes(W.transferTalks[p.id]?.stage)) continue;
    const seller = team(W, p.teamId);
    if (!seller) continue;
    const buyers = W.teams
      .filter(t => t.id !== W.userTeamId && t.id !== seller.id && !isCapEmbargoed(t) && (t.marketPlan?.windowDeals ?? 0) < TRANSFER_TUNING.maxDealsPerClubPerWindow)
      .map(t => ({ club: t, r: interestScore(W, p, t) }))
      .filter(x => x.r)
      .sort((a, b) => b.r.score - a.r.score)
      .slice(0, 2);
    if (!buyers.length) continue;
    if (!canSell(W, seller, p, Math.max(...buyers.map(x => buyerValuation(W, x.club, p))), { nearDeadline })) continue;
    openTalks(W, p, buyers.map(x => ({ club: x.club, slot: { role: p.role, level: 'starter', minQuality: squadQuality(W, x.club) * SLOT_LEVELS.starter } })));
    stats.talks++;
  }

  // 4. Advance bid rounds and complete fee + terms.
  advanceTalks(W, rng);
  const done = resolveTalks(W, hooks);
  stats.deals += done.length;
  for (const d of done) {
    const buyer = team(W, d.to);
    if (buyer?.marketPlan) buyer.marketPlan.windowDeals = (buyer.marketPlan.windowDeals ?? 0) + 1;
    const seller = team(W, d.from);
    if (seller) repairSquad(W, seller, W.players[d.pid]?.role, hooks);
  }

  // 5. Loans, rare trades, pre-contracts and free agency.
  stats.loans = runAiLoans(W);
  if (rng() < TRANSFER_TUNING.tradeRate * 0.1 && aiTeams.length >= 2) {
    const a = aiTeams[Math.floor(rng() * aiTeams.length)];
    const b = aiTeams[Math.floor(rng() * aiTeams.length)];
    if (a && b && tryAiTrade(W, a, b, hooks)) stats.trades++;
  }
  stats.preContracts = aiPreContracts(W);
  stats.free = runFreeAgency(W, hooks);
  if (rng() < 0.3) hooks.aiMarket?.(W, false); // leftover squad maintenance only, never preempting
  return stats;
}

/** Append a transfer event (newest first, capped). */
export function logTransfer(W, event) {
  ensureTransferState(W);
  W.transferLog.unshift({ year: W.year, day: W.day, ...event });
  if (W.transferLog.length > 5000) W.transferLog.length = 5000;
}

/** Aggregate the transfer log for balance checks (deals, free share, net spend, fee/value). */
export function transferMetrics(W) {
  const log = W.transferLog ?? [];
  const deals = log.filter(e => e.kind === 'deal');
  const freeShare = deals.length ? deals.filter(e => !e.fee).length / deals.length : 0;
  const ratios = deals.filter(e => e.fee > 0 && e.value > 0).map(e => e.fee / e.value);
  const netSpendByTier = {};
  const byReason = {};
  for (const e of deals) {
    const fee = e.fee ?? 0;
    netSpendByTier[e.toTier ?? 0] = (netSpendByTier[e.toTier ?? 0] ?? 0) + fee;
    netSpendByTier[e.fromTier ?? 0] = (netSpendByTier[e.fromTier ?? 0] ?? 0) - fee;
    byReason[e.reason ?? 'unknown'] = (byReason[e.reason ?? 'unknown'] ?? 0) + 1;
  }
  return {
    deals: deals.length,
    freeShare,
    netSpendByTier,
    byReason,
    feeOverValue: ratios.length ? ratios.reduce((a, b) => a + b, 0) / ratios.length : 0,
    unfilledSlots: log.filter(e => e.kind === 'unfilled').length,
    capViolations: log.filter(e => e.kind === 'cap-violation').length,
    crisisClubs: log.filter(e => e.kind === 'crisis').length,
  };
}
