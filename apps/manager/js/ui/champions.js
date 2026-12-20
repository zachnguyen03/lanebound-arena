// Champions Spotlight tab: filterable 30-champion roster, live L1-L7 stats,
// structured P/Q/W/R breakdown, and interactive 2.5D arena ability preview canvas.
import { CHAMPS, CHAMP_IDS, ROLES, roleLabel } from '../data.js';
import { tierList } from '../meta.js';
import { champRows, compKeys } from '../stats.js';
import { state, go } from './state.js';
import { esc, $, $$, on, num, card } from './dom.js';
import { championMetaView } from './champion-meta.js';
import { CHAMPIONS, CLASS_GROWTH } from '../../../../data/champions/defs.ts';
import { KITS } from '../../../../data/champions/kits.ts';
import { SANDBOX_KIT_PATCH } from '../../../../sim/balance.ts';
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

// Skill scale matching sim formula: 1 + 0.05 * (L - 1) (DEFAULT_CONSTANTS.SKILL_SCALE_PER_LV)
function skillScale(L) {
  return 1 + 0.05 * (L - 1);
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
    growth: g,
  };
}

/** Kit as played in Manager matches: sandbox balance patch over spec data. */
function effectiveKit(slug) {
  const kit = KITS[slug];
  const patch = SANDBOX_KIT_PATCH[slug];
  if (!kit || !patch) return kit;
  return {
    ...kit,
    ...(patch.Q ? { Q: { ...kit.Q, ...patch.Q } } : {}),
    ...(patch.W ? { W: { ...kit.W, ...patch.W } } : {}),
    ...(patch.R ? { R: { ...kit.R, ...patch.R } } : {}),
  };
}

// 5-axis combat identity profile (0-100) derived from defs + kits
function combatIdentity(slug) {
  const def = CHAMPIONS[slug];
  const kit = effectiveKit(slug);
  if (!def || !kit) return { dmg: 50, def: 50, cc: 50, mob: 50, utl: 50 };
  const s5 = statsAt(slug, 5);
  const abs = [kit.Q, kit.W, kit.R];

  // Damage: auto DPS + max offense stat + total ability base+ratio burst
  const autoDps = s5.atk * s5.as * (1 + (s5.crit / 100) * 0.75);
  const burst = abs.reduce((sum, a) => {
    if (!a?.damage || a.damage === 'none') return sum;
    return sum + ((a.damage.base ?? 0) + (a.damage.atk ?? 0) * s5.atk + (a.damage.pow ?? 0) * s5.pow) * 1.48;
  }, 0);
  const dmg = Math.max(18, Math.min(98, Math.round((autoDps * 0.55 + burst * 0.048) * 1.05)));

  // Toughness: effective HP + self shields / DR / heals
  const ehp = s5.hp * (1 + (s5.pres + s5.mres) / 200);
  let defBonus = 0;
  for (const a of abs) {
    if (a?.shield && (a.shape === 'self' || a.shape === 'circle_self' || a.shape === 'streak' || a.shield_caster_too)) defBonus += 12;
    if (a?.self_dr || a?.outside_circle_dr) defBonus += 14;
    if (a?.heal && a.shape === 'self') defBonus += 10;
  }
  if (kit.passive?.bedrock_res || kit.passive?.straw_dr || kit.passive?.twofaces_dr || kit.passive?.breakwater_dr || kit.passive?.salt_circle_dr) defBonus += 10;
  const toughness = Math.max(18, Math.min(98, Math.round(((ehp - 1100) / 1450) * 76 + 22 + defBonus)));

  // Control: CC durations, slows, knockbacks, pulls, cages, walls
  let ccRaw = 0;
  for (const a of abs) {
    for (const c of a?.cc ?? []) ccRaw += c.duration_s * (c.category === 'Lock' ? 28 : 20);
    if (a?.slow) ccRaw += a.slow.duration_s * a.slow.pct * 22;
    if (a?.knockback || a?.pull || a?.knock_aside || a?.push_out_r || a?.pull_in_r || a?.throw_ally) ccRaw += 18;
    if (a?.cage_leash || a?.pair_chain || a?.motor_drift || a?.wall_segment || a?.decoy) ccRaw += 22;
    if (a?.chain && a?.cc?.length) ccRaw += 16;
  }
  const cc = Math.max(12, Math.min(98, Math.round(14 + ccRaw * 0.72)));

  // Mobility: move speed + dashes / streaks / swaps / ally MS
  let mobRaw = (def.l1.ms - 2.15) * 135;
  for (const a of abs) {
    if (a?.shape === 'self_dash' || a?.shape === 'streak' || a?.dash_to_point || a?.dash_tiles) mobRaw += 32;
    if (a?.swap || a?.teleport_to_decoy || a?.phased) mobRaw += 24;
    if (a?.ally_ms_buff) mobRaw += 14;
  }
  if (kit.passive?.updraft_ms) mobRaw += 16;
  const mob = Math.max(18, Math.min(98, Math.round(24 + mobRaw)));

  // Utility: heals, ally shields, dispels, buffs, zone denial, spellward
  let utlRaw = 0;
  for (const a of abs) {
    if (a?.heal) utlRaw += 26;
    if (a?.shield) utlRaw += 22;
    if (a?.dispel || a?.spellward_s || a?.ally_dr || a?.ally_ms_buff || a?.outside_circle_dr) utlRaw += 26;
    if (a?.wall_segment || a?.decoy || a?.swap || a?.harvest_moon || a?.as_buff) utlRaw += 18;
  }
  if (kit.passive?.hedge_res || kit.passive?.updraft_ms || kit.passive?.kiln_amp || kit.passive?.lantern_lit_amp) utlRaw += 18;
  const utl = Math.max(14, Math.min(98, Math.round(18 + utlRaw)));

  return { dmg, def: toughness, cc, mob, utl };
}

function renderRadarSvg(idScores, accent) {
  const cx = 86, cy = 76, r = 52;
  const axes = [
    { key: 'dmg', lbl: 'DMG', ang: -Math.PI / 2 },
    { key: 'def', lbl: 'DEF', ang: -Math.PI / 2 + (Math.PI * 2) / 5 },
    { key: 'cc',  lbl: 'CC',  ang: -Math.PI / 2 + (Math.PI * 4) / 5 },
    { key: 'mob', lbl: 'MOB', ang: -Math.PI / 2 + (Math.PI * 6) / 5 },
    { key: 'utl', lbl: 'UTL', ang: -Math.PI / 2 + (Math.PI * 8) / 5 },
  ];
  const poly = frac => axes.map(a => `${(cx + Math.cos(a.ang) * r * frac).toFixed(1)},${(cy + Math.sin(a.ang) * r * frac).toFixed(1)}`).join(' ');
  const dataPts = axes.map(a => {
    const f = Math.max(0.15, (idScores[a.key] ?? 50) / 100);
    return `${(cx + Math.cos(a.ang) * r * f).toFixed(1)},${(cy + Math.sin(a.ang) * r * f).toFixed(1)}`;
  }).join(' ');
  const labels = axes.map(a => {
    const lx = cx + Math.cos(a.ang) * (r + 16);
    const ly = cy + Math.sin(a.ang) * (r + 13) + 3;
    const val = idScores[a.key];
    return `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" fill="${val >= 72 ? '#f0f6fc' : '#8b949e'}" font-size="9" font-weight="700" text-anchor="middle">${a.lbl} ${val}</text>`;
  }).join('');
  return `<svg width="172" height="148" viewBox="0 0 172 148" aria-label="Combat identity radar">
    <g fill="none" stroke="#242e42" stroke-width="1">
      <polygon points="${poly(1)}"/>
      <polygon points="${poly(0.66)}"/>
      <polygon points="${poly(0.33)}"/>
      ${axes.map(a => `<line x1="${cx}" y1="${cy}" x2="${(cx + Math.cos(a.ang) * r).toFixed(1)}" y2="${(cy + Math.sin(a.ang) * r).toFixed(1)}"/>`).join('')}
    </g>
    <polygon points="${dataPts}" fill="${accent}38" stroke="${accent}" stroke-width="2.1"/>
    ${labels}
  </svg>`;
}

// Compute #/30 roster rank at level L (1 = highest)
function rosterRanks(L) {
  const all = CHAMP_IDS.map(id => {
    const s = statsAt(id, L);
    return { id, ...s, avgRes: (s.pres + s.mres) * 0.5 };
  });
  const rankOf = (key, slug) => {
    const sorted = all.slice().sort((a, b) => b[key] - a[key]);
    return sorted.findIndex(x => x.id === slug) + 1;
  };
  return { rankOf };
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

function abilityDesc(slug, slot, ab, st, L) {
  if (!ab) return '';
  const cName = CHAMPS[slug]?.name ?? slug;
  const sc = skillScale(L);
  const dmg = ab.damage && ab.damage !== 'none'
    ? Math.round(((ab.damage.base ?? 0) + (ab.damage.atk ?? 0) * st.atk + (ab.damage.pow ?? 0) * st.pow) * sc)
    : 0;
  const sch = ab.school === 'magic' ? 'magic' : 'physical';

  // Sentence 1: Delivery & core action
  let s1 = '';
  if (ab.chain) {
    s1 = `${cName} hurls a bouncing strike at an enemy within ${ab.range} tiles for ${dmg} ${sch} damage, chaining up to ${ab.chain.bounces} additional nearby enemies within ${ab.chain.range} tiles for ${Math.round((ab.chain.damage_pct ?? 0.85) * 100)}% damage.`;
  } else if (ab.wall_segment) {
    s1 = `${cName} raises a ${ab.wall_segment.length}-tile impassable barrier at the target location (up to ${ab.range} tiles away) lasting ${ab.wall_segment.duration_s}s to zone enemies and split teamfights.`;
  } else if (ab.swap) {
    s1 = `${cName} locks onto a target within ${ab.range} tiles and swaps positions with them${dmg ? `, dealing ${dmg} ${sch} damage to an enemy` : ''}, instantly displacing key carries or frontliners.${ab.ally_dr ? ` On an ally it only swaps places: the ally takes ${Math.round(ab.ally_dr.pct * 100)}% less damage for ${ab.ally_dr.duration_s}s and is not rooted.` : ''}`;
  } else if (ab.decoy) {
    s1 = `${cName} plants a taunting decoy (${ab.decoy.hp} HP, ${ab.decoy.duration_s}s duration) that forces nearby enemies within ${ab.decoy.taunt_r} tiles to attack it for ${ab.decoy.taunt_s}s.`;
  } else if (ab.harvest_moon) {
    s1 = `${cName} enters a ${ab.harvest_moon.duration_s}s hyper-carry stance, gaining +${Math.round(ab.harvest_moon.as_pct * 100)}% Attack Speed and splashing bonus damage in a ${ab.harvest_moon.splash_r}-tile radius around every hit.`;
  } else if (ab.dash_to_point) {
    s1 = `${cName} charges up to ${ab.range} tiles to the aimed point${ab.knock_aside ? ', knocking enemies aside along the path' : ''}${dmg ? ` and slamming down for ${dmg} ${sch} damage` : ''}.`;
  } else if (ab.channel_s) {
    s1 = `${cName} channels for ${ab.channel_s}s, unleashing ${ab.channel_volleys ?? 'continuous'} sweeping ${ab.angle_deg ?? 60}° volleys up to ${ab.range} tiles away for ${dmg} ${sch} damage per volley.`;
  } else if (ab.shape === 'line') {
    s1 = `${cName} fires a ${ab.pierce === 'all' ? 'piercing ' : ''}${ab.length ?? ab.range}-tile linear skillshot (${ab.width ?? 0.6}t wide) dealing ${dmg} ${sch} damage${ab.pierce === 'all' ? ' to every enemy in its path' : ' to the first enemy struck'}.`;
  } else if (ab.shape === 'cone' || ab.shape === 'cone_target') {
    s1 = `${cName} unleashes a sweeping ${ab.angle_deg ?? 60}° cone up to ${ab.range} tiles forward, hitting all enemies inside for ${dmg} ${sch} damage.`;
  } else if (ab.throw_ally) {
    s1 = `${cName} hurls an allied champion within ${ab.throw_ally.ally_range} tiles to an enemy up to ${ab.throw_ally.range} tiles away; after ${ab.throw_ally.flight_s}s in the air the ally crashes down, dealing ${dmg} ${sch} damage to enemies within ${ab.throw_ally.land_radius} tiles. With no ally close enough, ${cName} lunges ${ab.range} tiles onto the target instead.`;
  } else if (ab.shape === 'streak') {
    s1 = `${cName} lunges ${ab.dash_tiles ?? ab.range} tiles straight onto an enemy target, striking them for ${dmg} ${sch} damage on impact.`;
  } else if (ab.shape === 'self_dash') {
    s1 = `${cName} dashes ${ab.dash_tiles ?? 2} tiles to reposition rapidly${ab.shield ? ' while generating a protective shield' : ''}${ab.as_buff ? `, gaining +${Math.round(ab.as_buff.pct * 100)}% Attack Speed for ${ab.as_buff.duration_s}s` : ''}${dmg ? ` and dealing ${dmg} ${sch} damage` : ''}.`;
  } else if (ab.shape === 'circle_point' || ab.shape === 'circle_target') {
    s1 = `${cName} calls down a ${ab.radius ?? 2.4}-tile zone up to ${ab.range} tiles away${ab.land_delay_s ? ` (lands after ${ab.land_delay_s}s)` : ''}${dmg ? `, dealing ${dmg} ${sch} damage to all enemies inside` : ''}.`;
  } else if (ab.shape === 'circle_self') {
    s1 = `${cName} erupts in a ${ab.radius ?? 2.6}-tile radius around themselves${ab.pulse_count ? ` (${ab.pulse_count} pulses)` : ''}${dmg ? `, dealing ${dmg} ${sch} damage to surrounding foes` : ''}.`;
  } else if (ab.shape === 'circle_ally' || ab.shape === 'ally_target') {
    s1 = `${cName} targets an ally within ${ab.range} tiles${ab.radius ? ` (and allies within ${ab.radius}t)` : ''}${ab.heal ? ' to restore health' : ''}${ab.shield ? `${ab.heal ? ' and ' : ' to '}grant a protective shield` : ''}${ab.dispel ? ' while cleansing debuffs' : ''}${dmg ? `, dealing ${dmg} ${sch} damage to enemies inside` : ''}.`;
  } else if (ab.shape === 'target') {
    s1 = `${cName} locks directly onto an enemy within ${ab.range} tiles${dmg ? `, dealing ${dmg} ${sch} damage` : ''}.`;
  } else {
    const heal = ab.heal ? Math.round((ab.heal.base + ab.heal.pow * st.pow) * sc) : 0;
    s1 = `${cName} activates ${ab.name} to ${heal ? `restore ${heal} health and ` : ''}empower their combat presence${ab.as_buff ? ` (+${Math.round(ab.as_buff.pct * 100)}% AS for ${ab.as_buff.duration_s}s)` : ''}${ab.self_dr ? ` (${Math.round(ab.self_dr.pct * 100)}% damage reduction)` : ''}.`;
  }

  // Sentence 2: Secondary CC / utility / scaling effects
  const extras = [];
  if (ab.cc?.length) {
    extras.push(`Applies ${ab.cc.map(x => `${x.kind} (${x.duration_s}s)`).join(' + ')}`);
  }
  if (ab.slow) extras.push(`slows targets by ${Math.round(ab.slow.pct * 100)}% for ${ab.slow.duration_s}s`);
  if (ab.knockback) extras.push(`knocks targets back ${ab.knockback} tiles`);
  if (ab.pull) extras.push(`pulls targets inward ${ab.pull} tiles`);
  if (ab.finisher) extras.push(`deals up to +${Math.round(ab.finisher * 100)}% bonus finisher damage based on missing HP`);
  if (ab.mark_bonus) extras.push(`consumes marks for +${Math.round((ab.mark_bonus - 1) * 100)}% bonus damage`);
  if (ab.ricochet) extras.push(`ricochets to a nearby foe within ${ab.ricochet.range}t for ${Math.round(ab.ricochet.damage_pct * 100)}% damage`);
  if (ab.pair_chain) extras.push(`tethers two nearby enemies for ${ab.pair_chain.duration_s}s, mirroring ${Math.round(ab.pair_chain.mirror_pct * 100)}% damage`);
  if (ab.cage_leash) extras.push(`cages enemies inside a ${ab.cage_leash.radius}t ring for ${ab.cage_leash.duration_s}s`);
  if (ab.motor_drift) extras.push(`drags enemies toward the vortex center for ${ab.motor_drift.duration_s}s`);
  if (ab.push_out_r) extras.push(`pushes enemies outward to ${ab.push_out_r}t and reduces outside damage by ${Math.round((ab.outside_circle_dr?.pct ?? 0) * 100)}%`);
  if (ab.pull_in_r) extras.push(`pulls enemies inside the ring in to within ${ab.pull_in_r}t of its centre and reduces damage allies take from outside by ${Math.round((ab.outside_circle_dr?.pct ?? 0) * 100)}%`);
  if (ab.leap_boost) extras.push(`grants the target Updraft for ${ab.leap_boost.duration_s}s: their next dash or leap travels ${ab.leap_boost.dist_mult}x as far and its landing knocks up enemies within ${ab.leap_boost.knockup_r}t for ${ab.leap_boost.knockup_s}s`);
  if (ab.wall_segment) extras.push('enemies knocked, pulled or pushed into the barrier stop against it and are stunned for 1s');
  if (ab.phased) extras.push(`phases out for ${ab.phased.duration_s}s while slashing multiple times`);
  if (ab.spellward_s) extras.push(`grants Spellward for ${ab.spellward_s}s`);
  if (ab.carry_allies) extras.push(`allies standing in the wave ride it to its far end (${ab.carry_allies.flight_s}s) without taking damage`);
  if (ab.smoke) extras.push(`leaves a ${ab.smoke.radius}-tile smoke cloud for ${ab.smoke.duration_s}s: allies inside cannot be targeted (skills or basic attacks) by enemies standing outside it, though area skills still hit`);
  if (ab.mark_auto_bonus) extras.push(`basic attacks on a marked target deal +${Math.round(ab.mark_auto_bonus * 100)}% damage (the mark stays)`);
  if (ab.as_scaling) extras.push(`damage scales with attack speed (current / starting AS, up to x${ab.as_scaling.cap})`);
  if (ab.kill_refund) extras.push(`a champion kill refunds ${Math.round(ab.kill_refund * 100)}% of its cooldown`);
  if (ab.ally_dr && !ab.swap) extras.push(`grants allies ${Math.round(ab.ally_dr.pct * 100)}% damage reduction for ${ab.ally_dr.duration_s}s`);
  if (ab.ally_ms_buff) extras.push(`boosts nearby ally move speed by +${Math.round(ab.ally_ms_buff.pct * 100)}%`);
  if (ab.cd_refund) extras.push(`refunds ${ab.cd_refund.seconds}s cooldown on ${ab.cd_refund.skill} on hit`);
  if (ab.ground_on_pulse) extras.push(`grounds enemies for ${ab.ground_on_pulse.duration_s}s on each pulse (blocks dashes)`);
  if (ab.anti_heal) extras.push(`reduces healing taken by ${Math.round(ab.anti_heal.pct * 100)}% for ${ab.anti_heal.duration_s}s`);
  if (ab.shield_break) extras.push(`shatters ${Math.round(ab.shield_break.frac * 100)}% of active shields${ab.shield_break.bonus_dmg ? ` (+${Math.round(ab.shield_break.bonus_dmg * 100)}% bonus damage)` : ''}`);
  if (ab.empower_autos?.bonus?.target_max_hp) extras.push(`empowers next ${ab.empower_autos.count} basic attacks with +${Math.round(ab.empower_autos.bonus.target_max_hp * 100)}% target max HP bonus damage`);

  const s2 = extras.length ? ` ${extras[0][0].toUpperCase()}${extras[0].slice(1)}${extras.length > 1 ? `, and ${extras.slice(1).join(', ')}` : ''}.` : '';
  return s1 + s2;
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
  if (p.grapple_count) parts.push(`Empowers next ${p.grapple_count} basic attacks after W/R for bonus damage${p.grapple_bonus?.target_max_hp ? ` (+${Math.round(p.grapple_bonus.target_max_hp * 100)}% target max HP)` : ''}.`);
  if (p.links_amp) parts.push(`Chained enemies take +${Math.round(p.links_amp * 100)}% bonus skill damage for ${p.links_dur_s}s.`);
  if (p.fold_count) parts.push(`Empowers next ${p.fold_count} basic attack(s) after casting any ability.`);
  if (p.gleaning_amp) parts.push(`Deals +${Math.round(p.gleaning_amp * 100)}% bonus damage against taunted or bound targets.`);
  if (p.rust_as) {
    const presTxt = p.rust_pres ? ` and PRes by ${Math.round(p.rust_pres * 100)}%` : '';
    const durTxt = p.rust_dur_s ? ` for ${p.rust_dur_s}s` : '';
    parts.push(`Basic attacks and Q/R apply Rust, reducing enemy attack speed by ${Math.round(p.rust_as * 100)}%${presTxt} per stack (max ${p.rust_max}${durTxt}).`);
  }
  if (p.salt_circle_dr) parts.push(`Gains ${Math.round(p.salt_circle_dr * 100)}% damage reduction while standing near her salt field.`);
  if (p.updraft_ms) parts.push(`Nearby allies within ${p.updraft_r} tiles gain +${Math.round(p.updraft_ms * 100)}% move speed.`);
  if (p.trophy_atk) parts.push(`Each champion kill (last hit) permanently grants +${+(p.trophy_atk * 100).toFixed(1)}% ATK (max ${p.trophy_max} stacks, kept through death).`);
  if (p.prism_q_cd_s) parts.push(`Every basic attack takes ${p.prism_q_cd_s}s off Q's remaining cooldown.`);
  if (p.lantern_lit_amp) parts.push(`Illuminated enemies take +${Math.round(p.lantern_lit_amp * 100)}% bonus damage for ${p.lantern_lit_dur_s}s${p.lit_reveals_smoke ? ' and are revealed inside smoke' : ''}.`);
  if (p.skill_break) {
    const slots = p.skill_break.skills?.length ? p.skill_break.skills.join('/') : 'Skill';
    parts.push(`${slots} hits inflict Break for ${p.skill_break.duration_s}s, disabling enemy passives.`);
  }
  if (p.skill_anti_heal) parts.push(`Skill hits apply Grievous, reducing enemy healing by ${Math.round(p.skill_anti_heal.pct * 100)}% for ${p.skill_anti_heal.duration_s}s.`);
  if (p.skill_shield_break) parts.push(`Skill hits shatter ${Math.round(p.skill_shield_break.frac * 100)}% of active shields${p.skill_shield_break.bonus_dmg ? ` and deal +${Math.round(p.skill_shield_break.bonus_dmg * 100)}% bonus damage to shielded targets` : ''}.`);
  if (p.skill_shred) {
    const resLabel = p.skill_shred.school === 'magic' ? 'MRes' : p.skill_shred.school === 'physical' ? 'PRes' : 'PRes & MRes';
    parts.push(`Skill hits shred ${Math.round(p.skill_shred.pct * 100)}% ${resLabel} for ${p.skill_shred.duration_s}s.`);
  }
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
  if (obj.target_max_hp) terms.push(`${Math.round(obj.target_max_hp * 100)}% Target Max HP`);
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

  const kit = effectiveKit(slug);
  const def = CHAMPIONS[slug];
  const prof = vfxProfile(slug);
  const ab = slotKey === 'Q' || slotKey === 'W' || slotKey === 'R' ? kit?.[slotKey] : null;
  const hasPoses = MINI_25D_POSE_SLUGS.has(slug);
  const poseRec = hasPoses ? loadImg(`./champions/${slug}/mini-25d-poses.png`) : null;
  const miniRec = loadImg(`./champions/${slug}/mini-25d.png`);
  // Helvar — Crystal Scar authored strips (served from Watch public assets).
  const helvarRec = slug === 'helvar' ? {
    stone: loadImg('./champions/helvar/vfx/stoneverse-right-blue.png'),
    chip: loadImg('./champions/helvar/vfx/chip-right.png'),
    splinter: loadImg('./champions/helvar/vfx/q-stoneverse.png'),
    fissure: loadImg('./champions/helvar/vfx/w-faultline.png'),
    cliff: loadImg('./champions/helvar/vfx/r-cliffwake.png'),
    fracture: loadImg('./champions/helvar/vfx/fracture-mark.png'),
  } : null;

  // Teodric — Rust-Breaker authored VFX strips (served from Watch public assets).
  const teodricRec = slug === 'teodric' ? {
    rust: loadImg('./champions/teodric/vfx/teodric-rust/teodric-rust-air-blue-1x.png'),
    shatter: loadImg('./champions/teodric/vfx/teodric-rust-shatter/teodric-rust-shatter-ground-blue-1x.png'),
    thorns: loadImg('./champions/teodric/vfx/teodric-oath-thorns/teodric-oath-thorns-ground-blue-1x.png'),
    corrode: loadImg('./champions/teodric/vfx/teodric-corrode-wave/teodric-corrode-wave-ground-blue-1x.png'),
  } : null;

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
  const casterY = 4.6;
  // Target dummies arranged so line/cone/chain/AoE previews look dramatic and accurate!
  const dummies = [
    { id: 'red:mid', x: 9.4, y: 4.6, hp: 1000, maxHp: 1000 },
    { id: 'red:adc', x: 11.2, y: 3.5, hp: 900, maxHp: 900 },
    { id: 'red:support', x: 11.0, y: 5.7, hp: 950, maxHp: 950 },
  ];
  const primary = dummies[0];
  const allyDummy = { id: 'blue:adc', x: 7.2, y: 4.8, hp: 820, maxHp: 1000 };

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

  function drawHelvarStrip(rec, cellW, cellH, frames, ax, ay, frame, x, y, opts = {}) {
    if (!rec?.ready) return;
    const fi = ((Math.floor(frame) % frames) + frames) % frames;
    const scale = opts.scale ?? 2;
    ctx.save();
    ctx.globalAlpha *= opts.alpha ?? 1;
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(x), Math.round(y));
    if (opts.rot) ctx.rotate(opts.rot);
    if (opts.flipX) ctx.scale(-1, 1);
    ctx.drawImage(
      rec.img,
      fi * cellW, 0, cellW, cellH,
      Math.round(-ax * scale), Math.round(-ay * scale), cellW * scale, cellH * scale,
    );
    ctx.restore();
  }

  function helvarWallPoint(cx, cy) {
    const ox = world(cx, cy).px;
    const oy = world(cx, cy).py;
    const tx = world(primary.x, primary.y).px;
    const ty = world(primary.x, primary.y).py;
    return {
      x: Math.min(W - 118, tx + 2.4 * TILE_W),
      y: ty,
      rot: Math.atan2(tx - ox, -(ty - oy)),
    };
  }

  function drawHelvarGroundFx(t, cx, cy) {
    if (!helvarRec || slotKey !== 'W') return;
    const hitT = t - castS;
    if (hitT < 0) return;
    const ox = world(cx, cy).px;
    const oy = world(cx, cy).py;
    const tx = world(primary.x, primary.y).px;
    const ty = world(primary.x, primary.y).py;
    const rot = Math.atan2(ty - oy, tx - ox);
    const frame = Math.min(5, Math.floor((hitT * 1000) / 80));
    const remain = loopDur - t;
    const alpha = remain < 0.35 ? Math.max(0, remain / 0.35) : 1;
    drawHelvarStrip(helvarRec.fissure, 96, 32, 6, 2, 16, frame, ox, oy, { rot, alpha });
  }

  function drawHelvarAirFx(t, cx, cy) {
    if (!helvarRec) return;
    const ox = world(cx, cy).px;
    const oy = world(cx, cy).py;
    const tx = world(primary.x, primary.y).px;
    const ty = world(primary.x, primary.y).py;
    const hitT = t - castS;
    const fadeOut = Math.max(0, Math.min(1, (loopDur - t) / 0.25));

    if (slotKey === 'Q') {
      if (hitT < 0) return;
      if (hitT < 0.32) {
        const p = Math.min(1, hitT / 0.30);
        const px = ox + (tx - ox) * p;
        drawHelvarStrip(helvarRec.stone, 17, 8, 2, 15, 4, Math.floor((hitT * 1000) / 80) % 2, px, oy - 24);
      }
      const impactT = hitT - 0.30;
      if (impactT >= 0 && impactT < 0.75) {
        const frame = Math.min(4, Math.floor((impactT * 1000) / 60));
        const alpha = Math.max(0, 1 - Math.max(0, impactT - 0.30) / 0.30) * fadeOut;
        drawHelvarStrip(helvarRec.splinter, 32, 24, 5, 24, 12, frame, tx, ty - 24, { alpha });
      }
      if (impactT >= 0) {
        const frame = impactT < 0.1 ? 0 : impactT < 0.2 ? 1 : impactT < 0.3 ? 2 : 3;
        drawHelvarStrip(helvarRec.fracture, 16, 16, 4, 8, 8, frame, tx, ty - 26, { alpha: fadeOut });
      }
    } else if (slotKey === 'R') {
      if (hitT < 0) return;
      const wall = helvarWallPoint(cx, cy);
      let frame = 4;
      let alpha = 1;
      if (hitT < 0.09) frame = 0;
      else if (hitT < 0.18) frame = 1;
      else if (hitT < 0.27) frame = 2;
      else if (hitT < 0.36) frame = 3;
      else if (hitT < 1.85) frame = 4;
      else {
        frame = 5;
        const u = Math.min(1, Math.max(0, (hitT - 1.85) / 0.25));
        alpha = 1 - u;
      }
      drawHelvarStrip(helvarRec.cliff, 64, 64, 6, 32, 60, frame, wall.x, wall.y, { rot: wall.rot, alpha: alpha * fadeOut });
    } else if (slotKey === 'AA') {
      if (hitT <= 0 || hitT >= 0.46) return;
      const p = Math.min(1, hitT / 0.28);
      const px = ox + (tx - ox) * p;
      const alpha = Math.max(0, 1 - Math.max(0, hitT - 0.30) / 0.16);
      drawHelvarStrip(helvarRec.chip, 8, 7, 1, 4, 3.5, 0, px, oy - 24, { alpha });
    } else if (slotKey === 'P') {
      if (hitT <= 0) return;
      const frame = hitT < 0.1 ? 0 : hitT < 0.2 ? 1 : hitT < 0.3 ? 2 : 3;
      drawHelvarStrip(helvarRec.fracture, 16, 16, 4, 8, 8, frame, tx, ty - 28, { alpha: fadeOut });
    }
  }

  function drawTeodricStrip(rec, cellW, cellH, frames, ax, ay, frame, x, y, opts = {}) {
    if (!rec?.ready) return;
    const fi = Math.max(0, Math.min(frames - 1, Math.floor(frame)));
    const scale = opts.scale ?? 2;
    ctx.save();
    ctx.globalAlpha *= opts.alpha ?? 1;
    ctx.imageSmoothingEnabled = false;
    ctx.translate(Math.round(x), Math.round(y));
    if (opts.rot) ctx.rotate(opts.rot);
    ctx.drawImage(
      rec.img,
      1 + fi * (cellW + 1), 1, cellW, cellH,
      Math.round(-ax * scale), Math.round(-ay * scale), cellW * scale, cellH * scale,
    );
    ctx.restore();
  }

  function teodricFrameAt(msArr, elapsedMs) {
    let acc = 0;
    for (let i = 0; i < msArr.length; i++) {
      acc += msArr[i];
      if (elapsedMs < acc) return i;
    }
    return msArr.length - 1;
  }

  function drawTeodricGroundFx(t, cx, cy) {
    if (!teodricRec) return;
    const ox = world(cx, cy).px;
    const oy = world(cx, cy).py;
    const tx = world(primary.x, primary.y).px;
    const ty = world(primary.y ? primary.x : 8.6, primary.y).py;
    const hitT = t - castS;
    const fadeOut = Math.max(0, Math.min(1, (loopDur - t) / 0.25));

    if (slotKey === 'Q') {
      // Rust Shatter burst at target's feet on Q hit (when target is Rusted).
      const shatterMs = [60, 80, 90, 90, 90, 100, 100, 110];
      const elapsedMs = (t - Math.max(0, castS - 0.06)) * 1000;
      if (elapsedMs >= 0 && elapsedMs < 720) {
        const fi = teodricFrameAt(shatterMs, elapsedMs);
        drawTeodricStrip(teodricRec.shatter, 64, 46, 8, 32, 23, fi, tx, ty, { scale: 2, alpha: fadeOut });
      }
    } else if (slotKey === 'W') {
      // Oathguard riveted salt-steel thorn ring + haste chevrons around Teodric.
      const thornsMs = [100, 90, 100, 140, 140, 110, 100, 100];
      const elapsedMs = t * 1000;
      if (elapsedMs >= 0 && elapsedMs < 880) {
        const fi = teodricFrameAt(thornsMs, elapsedMs);
        drawTeodricStrip(teodricRec.thorns, 56, 40, 8, 28, 20, fi, ox, oy, { scale: 2, alpha: fadeOut });
      }
    } else if (slotKey === 'R') {
      // Corrode Rupture 70-deg rolling rust-shrapnel cone wave from Teodric's feet.
      const corrodeMs = [200, 200, 90, 90, 100, 120, 120, 120];
      const elapsedMs = t * 1000;
      if (elapsedMs >= 0 && elapsedMs < 1040) {
        const fi = teodricFrameAt(corrodeMs, elapsedMs);
        const rot = Math.atan2(ty - oy, tx - ox);
        drawTeodricStrip(teodricRec.corrode, 100, 94, 8, 4, 47, fi, ox, oy, { rot, scale: 2, alpha: fadeOut });
      }
    }
    void hitT;
  }

  function drawTeodricAirFx(t, cx, cy) {
    if (!teodricRec) return;
    const tx = world(primary.x, primary.y).px;
    const ty = world(primary.y ? primary.x : 8.6, primary.y).py;
    const fadeOut = Math.max(0, Math.min(1, (loopDur - t) / 0.25));
    // Show 3-stack Rust pips over target dummy on Passive, Q windup (before shatter), and R after hit.
    if (slotKey === 'P' || (slotKey === 'Q' && t < castS + 0.08) || (slotKey === 'R' && t >= castS)) {
      const loopFrame = 3 + (Math.floor((t * 1000) / 150) % 4);
      drawTeodricStrip(teodricRec.rust, 22, 40, 10, 11, 38, loopFrame, tx, ty - 6, { scale: 2, alpha: fadeOut });
    }
    void cx;
    void cy;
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
    if (teleAlpha > 0.02 && !ab.smoke) {
      ctx.save();
      ctx.globalAlpha = teleAlpha;
      const col = slotKey === 'R' ? '#f5c451' : prof.primary;
      ctx.strokeStyle = col;
      ctx.fillStyle = slotKey === 'R' ? 'rgba(245, 196, 81, 0.14)' : `rgba(${prof.rgb}, 0.14)`;
      ctx.lineWidth = 2;

      if (ab.wall_segment) {
        const halfLen = (ab.wall_segment.length ?? 6) * TILE_H * (slug === 'helvar' ? 0.5 : 0.34);
        const wall = slug === 'helvar' ? helvarWallPoint(cx, cy) : { x: tx, y: ty };
        ctx.beginPath();
        ctx.moveTo(wall.x, wall.y - halfLen);
        ctx.lineTo(wall.x, wall.y + halfLen);
        ctx.lineWidth = 5;
        ctx.stroke();
      } else if (ab.throw_ally) {
        const ax = world(casterHomeX + 1.1, casterY + 0.45).px;
        const ay = world(casterHomeX + 1.1, casterY + 0.45).py;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(ax, ay - 14);
        ctx.quadraticCurveTo((ax + tx) * 0.5, Math.min(ay, ty) - 62, tx, ty - 14);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.ellipse(tx, ty, 1.5 * TILE_W * 0.72, 1.5 * TILE_H * 0.72, 0, 0, Math.PI * 2);
        ctx.fill(); ctx.stroke();
      } else if (ab.shape === 'line') {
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

    // Reworked Setup Skill Custom Ground/Active VFX!
    // 1. Calder W Smoke Drink: volumetric billowing smoke cloud + warm embers
    if (ab.smoke && hitT > 0) {
      const grow = Math.min(1, hitT / 0.25);
      const rx = ab.smoke.radius * TILE_W * 0.85 * grow;
      const ry = ab.smoke.radius * TILE_H * 0.78 * grow;
      ctx.save();
      const grad = ctx.createRadialGradient(ox, oy, rx * 0.1, ox, oy, Math.max(8, rx));
      grad.addColorStop(0, 'rgba(22, 26, 36, 0.78)');
      grad.addColorStop(0.58, 'rgba(72, 82, 98, 0.58)');
      grad.addColorStop(0.88, 'rgba(148, 158, 174, 0.34)');
      grad.addColorStop(1, 'rgba(148, 158, 174, 0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(ox, oy, rx * 1.08, ry * 1.08, 0, 0, Math.PI * 2);
      ctx.fill();
      for (let i = 0; i < 8; i++) {
        const pa = (i / 8) * Math.PI * 2 + t * (i % 2 === 0 ? 0.55 : -0.4);
        const df = 0.4 + 0.25 * Math.sin(t * 1.9 + i * 1.7);
        const px = ox + Math.cos(pa) * rx * df;
        const py = oy + Math.sin(pa) * ry * df;
        const pr = (0.36 + 0.08 * Math.sin(t * 2.5 + i)) * rx;
        const pg = ctx.createRadialGradient(px, py, 2, px, py, Math.max(4, pr));
        pg.addColorStop(0, i % 3 === 0 ? 'rgba(202, 210, 222, 0.38)' : 'rgba(98, 108, 124, 0.42)');
        pg.addColorStop(1, 'rgba(60, 68, 82, 0)');
        ctx.fillStyle = pg;
        ctx.beginPath();
        ctx.ellipse(px, py, pr, pr * 0.78, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = 'rgba(255, 148, 77, 0.75)';
      for (let i = 0; i < 6; i++) {
        const ex = ox + Math.sin(t * 1.5 + i * 2.1) * rx * 0.55;
        const ey = oy + Math.cos(t * 1.2 + i * 1.7) * ry * 0.45 - ((t * 18 + i * 7) % 18);
        ctx.beginPath(); ctx.arc(ex, ey, 2.2, 0, Math.PI * 2); ctx.fill();
      }
      ctx.strokeStyle = 'rgba(130, 196, 255, 0.72)';
      ctx.lineWidth = 2;
      ctx.setLineDash([7, 5]);
      ctx.lineDashOffset = -t * 26;
      ctx.beginPath(); ctx.ellipse(ox, oy, rx, ry, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      ctx.font = '800 9px "Oxanium", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#e2e8f0';
      ctx.fillText('SMOKE · UNTARGETABLE', ox, oy - ry - 6);
      ctx.restore();
    }

    // 2. Fenwick R Reed Curtain: 6-tile impassable glowing emerald wall + pin indicator
    if (slug === 'fenwick' && ab.wall_segment && hitT > 0) {
      const grow = Math.min(1, hitT / 0.22);
      const halfLen = (ab.wall_segment.length ?? 6) * TILE_H * 0.34 * grow;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const wg = ctx.createLinearGradient(tx - 10, ty, tx + 10, ty);
      wg.addColorStop(0, 'rgba(52, 211, 153, 0)');
      wg.addColorStop(0.5, 'rgba(52, 211, 153, 0.72)');
      wg.addColorStop(1, 'rgba(52, 211, 153, 0)');
      ctx.fillStyle = wg;
      ctx.fillRect(tx - 11, ty - halfLen, 22, halfLen * 2);
      ctx.strokeStyle = '#6ee7b7';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.moveTo(tx, ty - halfLen);
      ctx.lineTo(tx, ty + halfLen);
      ctx.stroke();
      for (const endY of [ty - halfLen, ty + halfLen]) {
        ctx.fillStyle = '#a7f3d0';
        ctx.beginPath(); ctx.arc(tx, endY, 5.5, 0, Math.PI * 2); ctx.fill();
      }
      ctx.font = '800 9px "Oxanium", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#a7f3d0';
      ctx.fillText(`${ab.wall_segment.length}t WALL · PIN STUN`, tx, ty - halfLen - 10);
      ctx.restore();
    }

    // 3. Ostra R Seawall: inward tidal vortex suction streaks
    if (ab.pull_in_r !== undefined && hitT > 0) {
      const pu = Math.min(1, hitT / 0.55);
      const pullR = Math.max(0.22, 1 - pu * 0.72);
      const rx = (ab.radius ?? 3.2) * TILE_W * 0.72;
      const ry = (ab.radius ?? 3.2) * TILE_H * 0.72;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0.15, 1 - pu * 0.65);
      ctx.strokeStyle = '#38bdf8';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(ox, oy, rx * pullR, ry * pullR, 0, 0, Math.PI * 2); ctx.stroke();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2 + pu * 1.4;
        ctx.beginPath();
        ctx.moveTo(ox + Math.cos(a) * rx * Math.min(1, pullR + 0.25), oy + Math.sin(a) * ry * Math.min(1, pullR + 0.25));
        ctx.lineTo(ox + Math.cos(a + 0.28) * rx * Math.max(0.12, pullR - 0.18), oy + Math.sin(a + 0.28) * ry * Math.max(0.12, pullR - 0.18));
        ctx.stroke();
      }
      ctx.restore();
    }

    // 4. Ivo R Turncoat: twin curved swap arcs
    if (ab.swap && hitT > 0) {
      const su = Math.min(1, hitT / 0.45);
      const ax = world(casterHomeX, casterY).px;
      const ay = world(casterHomeX, casterY).py;
      const bx = world(primary.x, primary.y).px;
      const by = world(primary.x, primary.y).py;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = Math.max(0, 1 - su * 0.85);
      ctx.strokeStyle = '#c084fc';
      ctx.lineWidth = 3.5;
      ctx.beginPath(); ctx.moveTo(ax, ay - 22); ctx.quadraticCurveTo((ax + bx) * 0.5, ay - 76, bx, by - 22); ctx.stroke();
      ctx.strokeStyle = '#f5c451';
      ctx.beginPath(); ctx.moveTo(bx, by - 16); ctx.quadraticCurveTo((ax + bx) * 0.5, ay + 34, ax, ay - 16); ctx.stroke();
      ctx.restore();
    }

    // 5. Brannoch W Cairn Toss: airborne throw arc & earthen landing slam
    if (ab.throw_ally && hitT > 0) {
      const ax = world(casterHomeX + 1.1, casterY + 0.45).px;
      const ay = world(casterHomeX + 1.1, casterY + 0.45).py;
      const fu = Math.min(1, hitT / 0.5);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#f5b952';
      ctx.lineWidth = 3;
      ctx.setLineDash([6, 4]);
      ctx.globalAlpha = Math.max(0.15, 1 - fu * 0.6);
      ctx.beginPath(); ctx.moveTo(ax, ay - 16); ctx.quadraticCurveTo((ax + tx) * 0.5, Math.min(ay, ty) - 68, tx, ty - 16); ctx.stroke();
      ctx.setLineDash([]);
      if (hitT >= 0.48) {
        const lu = Math.min(1, (hitT - 0.48) / 0.45);
        ctx.globalAlpha = Math.max(0, 1 - lu);
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 4 * (1 - lu) + 1;
        ctx.beginPath(); ctx.ellipse(tx, ty, (24 + lu * 52), (14 + lu * 30), 0, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }

    // 6. Ves W Tailwind Updraft: swirling cyan wind aura & boosted dash trail on ally
    if (ab.leap_boost && hitT > 0) {
      const a0 = world(allyDummy.x, allyDummy.y);
      const du = Math.max(0, Math.min(1, (hitT - 0.25) / 0.35));
      const endPx = a0.px + (tx - a0.px - 22) * du;
      const endPy = a0.py + (ty - a0.py) * du;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.strokeStyle = '#7dd3fc';
      ctx.lineWidth = 2.6;
      ctx.setLineDash([7, 5]);
      ctx.lineDashOffset = -t * 48;
      ctx.beginPath(); ctx.ellipse(endPx, endPy + 2, 26, 13, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      if (du > 0.05) {
        ctx.globalAlpha = Math.max(0.15, 1 - du * 0.5);
        ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(a0.px, a0.py - 18); ctx.lineTo(endPx, endPy - 18); ctx.stroke();
      }
      if (du >= 0.95) {
        const lu = Math.min(1, (hitT - 0.6) / 0.4);
        ctx.globalAlpha = Math.max(0, 1 - lu);
        ctx.beginPath(); ctx.ellipse(tx, ty, 22 + lu * 46, 13 + lu * 26, 0, 0, Math.PI * 2); ctx.stroke();
      }
      ctx.restore();
    }

    // Active Q/W impact/projectile VFX after windup (Helvar uses authored strips)
    if (slotKey !== 'R' && hitT > 0 && !ab.smoke && !ab.throw_ally && !ab.leap_boost && slug !== 'helvar') {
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
          // Huntress Q: golden Hunter's Mark reticle (+15% AA)
          if (ab.mark_auto_bonus) {
            ctx.save();
            ctx.strokeStyle = '#fbbf24';
            ctx.lineWidth = 2;
            ctx.beginPath(); ctx.arc(tx, ty - 26, 16, 0, Math.PI * 2); ctx.stroke();
            ctx.beginPath();
            ctx.moveTo(tx - 22, ty - 26); ctx.lineTo(tx - 10, ty - 26);
            ctx.moveTo(tx + 10, ty - 26); ctx.lineTo(tx + 22, ty - 26);
            ctx.moveTo(tx, ty - 48); ctx.lineTo(tx, ty - 36);
            ctx.moveTo(tx, ty - 16); ctx.lineTo(tx, ty - 4);
            ctx.stroke();
            ctx.restore();
          }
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
        // Maelis W / Isra W post-dash +50% AS overdrive ring
        if (ab.shape === 'self_dash' && ab.as_buff) {
          ctx.strokeStyle = '#fbbf24';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([6, 4]);
          ctx.lineDashOffset = -t * 48;
          ctx.beginPath();
          ctx.ellipse(ox, oy + 2, 28, 14, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
        }
      }
    }

    ctx.restore();
  }

  function frame(now) {
    const elapsed = ((now - t0) / 1000) % loopDur;
    const inCast = elapsed < castS;
    const hitT = elapsed - castS;

    // Caster movement for dash/streak/swap skills
    let cx = casterHomeX;
    let cy = casterY;
    if ((ab?.shape === 'streak' || ab?.dash_to_point) && !ab?.throw_ally && hitT > 0) {
      const dp = Math.min(1, hitT / 0.22);
      cx = casterHomeX + (primary.x - 1.1 - casterHomeX) * dp;
    } else if (ab?.shape === 'self_dash' && hitT > 0) {
      const dp = Math.min(1, hitT / 0.22);
      cx = casterHomeX + 2.2 * dp;
    } else if (ab?.swap && hitT > 0.12) {
      const sp = Math.min(1, (hitT - 0.12) / 0.16);
      cx = casterHomeX + (primary.x - casterHomeX) * sp;
      cy = casterY + (primary.y - casterY) * sp;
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
    if (slotKey === 'R' && slug !== 'helvar' && slug !== 'teodric') {
      drawHdUltsGround(ctx, fakeState, fakeUlts);
    }
    if (slug === 'helvar' && slotKey === 'W') {
      drawHelvarGroundFx(elapsed, cx, cy);
    }
    if (slug === 'teodric') {
      drawTeodricGroundFx(elapsed, cx, cy);
    }
    if (!(slug === 'teodric' && (slotKey === 'W' || slotKey === 'R'))) {
      drawTelegraphAndSkillFx(elapsed, cx, cy);
    }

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

    // Draw Ally dummy for ally-targeted, Cairn Toss throw, Updraft leap boost, or Lock-Tide ally carry!
    if (ab && (ab.shape === 'ally_target' || ab.shape === 'circle_ally' || ab.throw_ally || ab.carry_allies)) {
      let ax = allyDummy.x, ay = allyDummy.y;
      if (ab.throw_ally) {
        ax = casterHomeX + 1.1; ay = casterY + 0.45;
        if (hitT > 0) {
          const fu = Math.min(1, hitT / 0.5);
          ax = ax + (primary.x - 0.5 - ax) * fu;
          ay = ay + (primary.y - ay) * fu - Math.sin(fu * Math.PI) * 1.65;
        }
      } else if (ab.carry_allies) {
        ax = casterHomeX + 1.5; ay = casterY + 0.2;
        if (hitT > 0) {
          const cu = Math.min(1, hitT / 0.5);
          ax = ax + (primary.x + 1.4 - ax) * cu;
        }
      } else if (ab.leap_boost && hitT > 0.25) {
        const du = Math.min(1, (hitT - 0.25) / 0.35);
        ax = allyDummy.x + (primary.x - 0.9 - allyDummy.x) * du;
        ay = allyDummy.y + (primary.y - allyDummy.y) * du;
      }
      drawDummy({ ...allyDummy, x: ax, y: ay }, 'blue', 0);
    }

    // Draw Target Dummies (animated inward pull for Ostra Seawall, swap for Ivo Turncoat!)
    const hitFlash = hitT > 0.05 && hitT < 0.45 ? 1 - (hitT - 0.05) / 0.4 : 0;
    for (let i = 0; i < dummies.length; i++) {
      let dx = dummies[i].x, dy = dummies[i].y;
      if (ab?.pull_in_r !== undefined && hitT > 0) {
        const pu = Math.min(1, hitT / 0.42);
        dx = dx + (cx + 1.1 - dx) * pu * 0.72;
        dy = dy + (cy - dy) * pu * 0.72;
      } else if (ab?.swap && i === 0 && hitT > 0.12) {
        const sp = Math.min(1, (hitT - 0.12) / 0.16);
        dx = primary.x + (casterHomeX - primary.x) * sp;
        dy = primary.y + (casterY - primary.y) * sp;
      }
      const f = i === 0 ? hitFlash : (ab?.chain || ab?.pull_in_r !== undefined || ab?.shape === 'line' || ab?.shape === 'cone' || ab?.shape === 'circle_point' ? hitFlash * 0.85 : 0);
      drawDummy({ ...dummies[i], x: dx, y: dy }, 'red', f);
    }

    // Draw Champion 2.5D Sprite
    drawChampSprite(cx, cy, poseIdx, bobY);

    // Air pass: Helvar / Teodric authored strips, AA slash/projectile, or Watch HD Ult centerpiece.
    if (slug === 'helvar') {
      drawHelvarAirFx(elapsed, cx, cy);
    } else if (slug === 'teodric' && slotKey !== 'AA') {
      drawTeodricAirFx(elapsed, cx, cy);
    } else if (slotKey === 'AA' && hitT > 0 && hitT < 0.48) {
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
    // Kit-driven preview overlays: snare, ricochet, pin.
    if (ab?.trap) {
      const p = world(casterHomeX, casterY);
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = `rgba(${prof.rgb}, 0.9)`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(p.px, p.py, ab.trap.radius * TILE_W * 0.72, ab.trap.radius * TILE_H * 0.72, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (ab?.chain) {
      const a = world(9.4, 4.6), b = world(11.2, 3.5);
      ctx.save();
      ctx.strokeStyle = `rgba(${prof.rgb}, 0.9)`;
      ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(a.px, a.py - 20); ctx.lineTo(b.px, b.py - 20); ctx.stroke();
      ctx.restore();
    }
    if (ab?.crater && slug !== 'helvar') {
      const p = world(9.4, 4.6);
      ctx.save();
      ctx.strokeStyle = `rgba(${prof.rgb}, 0.9)`;
      ctx.setLineDash([3, 5]);
      ctx.beginPath(); ctx.ellipse(p.px, p.py, 2 * TILE_W * 0.72, 2 * TILE_H * 0.72, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.setLineDash([]);
      for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(p.px + (i - 1) * 18, p.py, 4, 0, Math.PI * 2); ctx.stroke(); }
      ctx.restore();
    }
    if (ab?.wall_segment && slug !== 'helvar') {
      const p = world(13.5, 4.6);
      ctx.save();
      ctx.strokeStyle = `rgba(${prof.rgb}, 0.95)`;
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(p.px, p.py - ab.wall_segment.length * TILE_H * 0.5); ctx.lineTo(p.px, p.py + ab.wall_segment.length * TILE_H * 0.5); ctx.stroke();
      ctx.restore();
    }
    if (ab?.pin_marked) {
      const p = world(9.4, 4.6);
      ctx.save();
      ctx.strokeStyle = `rgba(${prof.rgb}, 0.9)`;
      ctx.beginPath(); ctx.ellipse(p.px, p.py, 1.1 * TILE_W * 0.72, 1.1 * TILE_H * 0.72, 0, 0, Math.PI * 2); ctx.stroke();
      ctx.restore();
    }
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

export function championsView(el, args, sub) {
  stopPreview();
  if (sub === 'meta') return championMetaView(el);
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
  const kit = effectiveKit(slug);
  const st = statsAt(slug, ui.level);
  const tr = tierById[slug];
  const sr = statById[slug];
  const isMelee = (def?.l1.range ?? 1.5) <= 2.4;
  const prof = vfxProfile(slug);
  const idScores = combatIdentity(slug);
  const { rankOf } = rosterRanks(ui.level);
  const autoDps = st ? +(st.atk * st.as * (1 + (st.crit / 100) * 0.75)).toFixed(1) : 0;
  const effHp = st ? Math.round(st.hp * (1 + (st.pres + st.mres) / 200)) : 0;

  const rankCls = r => (r <= 5 ? 'hi' : r >= 22 ? 'lo' : '');
  const fmtG = (v, suffix = '/L') => (v >= 1 ? `+${v.toFixed(1).replace(/\.0$/, '')}${suffix}` : v > 0 ? `+${v.toFixed(2)}${suffix}` : 'fixed');

  const offenseTiles = st ? [
    { name: 'Attack (ATK)', val: `${st.atk}`, g: fmtG(st.growth.atk), pct: (st.atk / 145) * 100, col: '#f08c4a', rank: rankOf('atk', slug) },
    { name: 'Power (POW)', val: `${st.pow}`, g: fmtG(st.growth.pow), pct: (st.pow / 125) * 100, col: '#c084fc', rank: rankOf('pow', slug) },
    { name: 'Attack Speed', val: `${st.as}/s`, g: fmtG(st.growth.as), pct: (st.as / 1.65) * 100, col: '#fbbf24', rank: rankOf('as', slug) },
    { name: 'Crit Chance', val: `${st.crit}%`, g: st.growth.crit > 0 ? `+${Math.round(st.growth.crit * 100)}%/L` : 'fixed', pct: (st.crit / 25) * 100, col: '#f87171', rank: rankOf('crit', slug) },
  ] : [];

  const defenseTiles = st ? [
    { name: 'Health', val: st.hp.toLocaleString(), g: `+${Math.round(st.growth.hp)}/L · ${st.regen}/s`, pct: (st.hp / 1850) * 100, col: '#3fb950', rank: rankOf('hp', slug) },
    { name: 'Resists (P / M)', val: `${st.pres} / ${st.mres}`, g: `+${st.growth.pres.toFixed(1)}/L`, pct: ((st.pres + st.mres) / 145) * 100, col: '#60a5fa', rank: rankOf('avgRes', slug) },
    { name: 'Attack Range', val: `${st.range}t`, g: isMelee ? 'melee' : 'ranged', pct: (st.range / 7.5) * 100, col: '#94a3b8', rank: rankOf('range', slug) },
    { name: 'Move Speed', val: `${st.ms}`, g: 'tiles/s', pct: ((st.ms - 1.9) / 0.85) * 100, col: '#38bdf8', rank: rankOf('ms', slug) },
  ] : [];

  // Patch & adjustment history for this champion from W.patches
  const patchHist = [];
  for (const p of (W?.patches ?? []).slice().reverse()) {
    for (const n of p.notes ?? []) {
      if (n.id === slug) {
        if (Array.isArray(n.changes) && n.changes.length) {
          patchHist.push({ patchId: p.id, dir: n.dir, kind: n.kind, reason: n.reason, changes: n.changes });
        } else {
          patchHist.push({ patchId: p.id, dir: n.dir, text: n.text.replace(/^[^:]+:\s*/, '') });
        }
      }
    }
  }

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
      ab.self_ms_buff ? `<span class="pill">+${Math.round(ab.self_ms_buff.pct * 100)}% MS (${ab.self_ms_buff.duration_s}s)</span>` : '',
      ab.rust_stacks ? `<span class="pill">+${ab.rust_stacks} Rust</span>` : '',
      ab.rust_thorns ? `<span class="pill">Rust Thorns (${ab.rust_thorns.duration_s}s)</span>` : '',
      ab.rust_shatter ? `<span class="pill cs-ult-pill">Rust Shatter (${ab.rust_shatter.min_stacks} stacks)</span>` : '',
      ab.rust_rupture ? `<span class="pill cs-ult-pill">Rupture +${Math.round(ab.rust_rupture.bonus_mult * 100)}% & ${Math.round((ab.rust_rupture.shield_break_frac ?? 0) * 100)}% Shield Break</span>` : '',
      ab.chain ? `<span class="pill cs-ult-pill">Chains ×${ab.chain.bounces + 1} (${ab.chain.range}t)</span>` : '',
    ].filter(Boolean).join('');

    const formulas = [
      ab.damage && ab.damage !== 'none' ? fmtFormula(ab.damage, st, ui.level, `Damage (L${ui.level})`) : '',
      ab.rust_shatter?.bonus_dmg ? fmtFormula(ab.rust_shatter.bonus_dmg, st, ui.level, `Rust Shatter Bonus (L${ui.level})`) : '',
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
      <p class="cs-ab-desc">${esc(abilityDesc(slug, ui.slot, ab, st, ui.level))}</p>
      ${formulas ? `<div class="cs-formulas">${formulas}</div>` : ''}
      ${notes.length ? `<ul class="cs-notes">${notes.map(n => `<li>${esc(n)}</li>`).join('')}</ul>` : ''}
    </div>`;
  };

  const kitStrip = `<div class="cs-kit-strip">
    <div class="cs-ssec-h" style="margin-bottom:5px"><span>Full Kit Overview</span><span>Click to preview</span></div>
    <div class="cs-kit-grid">
      ${[
        ['P', kit?.passive?.name === 'none' ? 'No Passive' : (kit?.passive?.name ?? 'Passive'), 'Innate'],
        ['Q', kit?.Q?.name ?? 'Q', `${shapeLabel(kit?.Q)} · ${kit?.Q?.CD_s}s`],
        ['W', kit?.W?.name ?? 'W', `${shapeLabel(kit?.W)} · ${kit?.W?.CD_s}s`],
        ['R', kit?.R?.name ?? 'R', `${shapeLabel(kit?.R)} · ${kit?.R?.CD_s}s`],
      ].map(([k, nm, sub]) => `<button type="button" class="cs-kit-chip ${ui.slot === k ? 'on' : ''} ${k === 'R' ? 'ult' : ''}" data-slot="${k}">
        <span class="cs-kkey">${k}</span>
        <span class="cs-ktxt"><b>${esc(nm)}</b><span class="dim">${esc(sub)}</span></span>
      </button>`).join('')}
    </div>
  </div>`;

  el.innerHTML = `<div class="pad cs-wrap">
    <aside class="card cs-roster">
      <div class="ch">
        <h3>Champions</h3>
        <span class="meta">${filtered.length} / ${CHAMP_IDS.length}</span>
      </div>
      <div class="cs-filters">
        <input type="search" id="cs-search" class="cs-search" placeholder="Search champion or class..." value="${esc(ui.q)}" />
        <div class="cs-role-bar">
          ${[['', 'All'], ...ROLES.map(r => [r, roleLabel(r).slice(0, 3)])].map(([v, l]) =>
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
              <div class="dim small">${esc(roleLabel(x.roles[0]))} · ${esc(x.cls)}</div>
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
              <span class="pill">${esc(c.roles.map(roleLabel).join(' / '))}</span>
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
            <canvas id="cs-preview" width="640" height="245"></canvas>
            <button type="button" class="btn btn-ghost btn-xs cs-replay" id="cs-replay" title="Replay ability animation">↻ Replay</button>
          </div>
          ${renderAbilityDetails()}
          ${kitStrip}
        </div>

        <div class="card cs-stats">
          <div class="ch">
            <h3>Stats &amp; Identity</h3>
            <div class="cs-stepper" role="group" aria-label="Champion level">
              ${[1, 2, 3, 4, 5, 6, 7].map(lv =>
                `<button type="button" class="cs-stp ${ui.level === lv ? 'on' : ''} ${lv === 5 ? 'ult' : ''}" data-lvl="${lv}" title="Level ${lv}${lv === 5 ? ' (Ultimate Unlock)' : ''}">${lv}</button>`
              ).join('')}
            </div>
          </div>

          <div class="cs-radar-row">
            ${renderRadarSvg(idScores, prof.primary)}
            <div class="cs-kpis">
              <div class="cs-kpi">
                <div class="cs-kpi-l">Auto DPS (L${ui.level})</div>
                <div class="cs-kpi-v">${autoDps} <span class="cs-kpi-s">phys/s</span></div>
              </div>
              <div class="cs-kpi">
                <div class="cs-kpi-l">Effective HP</div>
                <div class="cs-kpi-v">${effHp.toLocaleString()} <span class="cs-kpi-s">avg</span></div>
              </div>
              <div class="cs-kpi">
                <div class="cs-kpi-l">Skill Scaling</div>
                <div class="cs-kpi-v gold">×${skillScale(ui.level).toFixed(2)} <span class="cs-kpi-s">${ui.level >= 5 ? 'R unlocked' : 'pre-R'}</span></div>
              </div>
            </div>
          </div>

          <div class="cs-ssec">
            <div class="cs-ssec-h"><span>Offense</span><span>${esc(c.cls)} Growth</span></div>
            <div class="cs-sgrid">
              ${offenseTiles.map(t => `<div class="cs-stile">
                <div class="cs-st-top"><span class="cs-st-name">${t.name}</span><span class="cs-st-rank ${rankCls(t.rank)}">#${t.rank}/30</span></div>
                <div class="cs-st-mid"><span class="cs-st-val">${t.val}</span><span class="cs-st-g">${t.g}</span></div>
                <div class="cs-sbar"><i style="width:${Math.min(100, Math.max(4, t.pct))}%;background:${t.col}"></i></div>
              </div>`).join('')}
            </div>
          </div>

          <div class="cs-ssec">
            <div class="cs-ssec-h"><span>Defense &amp; Tempo</span><span>${isMelee ? 'Melee' : 'Ranged'} ${esc(roleLabel(c.roles[0]))}</span></div>
            <div class="cs-sgrid">
              ${defenseTiles.map(t => `<div class="cs-stile">
                <div class="cs-st-top"><span class="cs-st-name">${t.name}</span><span class="cs-st-rank ${rankCls(t.rank)}">#${t.rank}/30</span></div>
                <div class="cs-st-mid"><span class="cs-st-val">${t.val}</span><span class="cs-st-g">${t.g}</span></div>
                <div class="cs-sbar"><i style="width:${Math.min(100, Math.max(4, t.pct))}%;background:${t.col}"></i></div>
              </div>`).join('')}
            </div>
          </div>

          <div class="cs-ssec cs-patch-sec">
            <div class="cs-ssec-h"><span>Patch &amp; Adjustment History</span><span>${patch ? `Patch ${esc(patch.id)}` : 'Live'}</span></div>
            ${patchHist.length
              ? `<div class="cs-phist">${patchHist.slice(0, 4).map(h => h.changes
                ? `<div class="cs-prow" style="flex-direction:column;align-items:flex-start;gap:3px">
                    <div class="row" style="gap:6px;align-items:center"><span class="cs-pver">v${esc(h.patchId)}</span><span class="small ${h.kind === 'adjust' ? 'dim' : h.dir > 0 ? 'good' : 'bad'}">${h.kind === 'adjust' ? '⇄ Adjust' : h.dir > 0 ? '▲ Buff' : '▼ Nerf'}</span></div>
                    ${h.changes.map(ch => `<div class="small ${ch.dir > 0 ? 'good' : 'bad'}" style="padding-left:6px">${ch.dir > 0 ? '▲' : '▼'} ${esc(ch.text)}</div>`).join('')}
                  </div>`
                : `<div class="cs-prow">
                    <span class="cs-pver">v${esc(h.patchId)}</span>
                    <span class="${h.dir > 0 ? 'good' : 'bad'}">${h.dir > 0 ? '▲' : '▼'} ${esc(h.text)}</span>
                  </div>`).join('')}</div>`
              : `<div class="dim small">No patch adjustments recorded for ${esc(c.name)} in this save.</div>`}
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

  on(el, '.cs-ab-tab, .cs-kit-chip', 'click', btn => {
    ui.slot = btn.dataset.slot;
    championsView(el, [ui.champ]);
  });

  on(el, '.cs-stp', 'click', btn => {
    ui.level = +btn.dataset.lvl;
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
