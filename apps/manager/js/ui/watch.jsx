// Watch match view inside the manager: plays a summary's MatchConfig using pre-computed debug_pos events
// (falling back to a lazy @sim/simulate import only if events are not provided) with Watch's ReplayEngine,
// arena renderer, top HUD, kill banner and player rails (720 layout, top 572 px of the stage).
import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { loadWatchAssets } from '@watch/lib/assets';
import { HUD_720 } from '@watch/lib/hud-layout';
import { ReplayEngine } from '@watch/lib/replay';
import { CHAMP_ART, SLOTS } from '@watch/lib/types';
import { ArenaCanvas } from '@watch/components/ArenaCanvas';
import { TopHud } from '@watch/components/TopHud';
import { TeamRail } from '@watch/components/TeamRail';
import { KillBanner } from '@watch/components/KillBanner';
import { fightCentroidTerrain } from '@watch/lib/phone-camera';
import { cardView } from '../cards.js';
import { ROLE_LABEL } from '../data.js';
import { cardArt } from './cards.js';
import { DOCTRINES, SHOUTS } from '../strategy.js';
import { isPhone } from './dom.js';
import './watch.css';

export const STAGE = { w: 1280, h: 572 };
const L = HUD_720, [mx, my, mw, mh] = L.arena_map;
const fmtClk = t => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const cleanTxt = s => (s ? s.replace(/\[\[|\]\]/g, '') : '');
const SLOT_ROLE_KEY = { top: 'Top', jungle: 'Jungle', mid: 'Mid', adc: 'Carry', support: 'Support' };

function indexCardEvents(list) {
  const byCard = new Map();
  const byOwner = new Map();
  for (const e of list) {
    const ck = `${e.team}:${e.card_id}`;
    let ca = byCard.get(ck);
    if (!ca) { ca = []; byCard.set(ck, ca); }
    ca.push(e);
    if (e.owner) {
      const ok = `${ck}:${e.owner}`;
      let oa = byOwner.get(ok);
      if (!oa) { oa = []; byOwner.set(ok, oa); }
      oa.push(e);
    }
  }
  return { byCard, byOwner };
}

function eventsUpTo(index, side, spec, tick) {
  const unitId = `${side}:${spec.owner}`;
  const exact = index.byOwner.get(`${side}:${spec.id}:${unitId}`);
  const all = index.byCard.get(`${side}:${spec.id}`);
  const src = exact ?? (all ? all.filter(e => !e.owner || e.owner === unitId) : null);
  if (!src?.length) return [];
  const out = [];
  for (const e of src) {
    if (e.tick <= tick) out.push(e);
    else break;
  }
  return out;
}

// Tactic Card reveal: shown for 4 s after a card_fire (the card's art, owner side, rules text).
function CardBanner({ fires, tick, config, names }) {
  const f = fires.findLast(e => e.tick <= tick && e.tick > tick - 40);
  if (!f) return null;
  const spec = config.cards?.[f.team]?.find(c => c.id === f.card_id), v = cardView({ id: f.card_id, rarity: spec?.rarity ?? 'common', lv: spec?.lv, champ: spec?.trigger?.champ });
  if (!v) return null; // card removed since the replay was saved
  return (
    <div className={`watch-card ${f.team}`} role="status">
      <img src={cardArt(v.id, v.sky, v.art)} alt="" />
      <div><span>{names[f.team === 'blue' ? 0 : 1]} reveal</span><b>{v.name}</b><span>{cleanTxt(v.then)}</span></div>
    </div>
  );
}

// Persistent Top-HUD indicator of both teams' selected cards:
// gray = not triggered yet, full color + glow = triggered, crimson X = gamble failed; hover shows full card info.
function TeamCardsHud({ side, specs, firesIdx, failsIdx, tick, players }) {
  if (!specs?.length) return null;
  return (
    <div className={`watch-cards ${side}`} aria-label={`${side} selected cards`}>
      {specs.map((spec, idx) => {
        const v = cardView({ id: spec.id, rarity: spec.rarity ?? 'common', lv: spec.lv, champ: spec.trigger?.champ });
        if (!v) return null;
        const cardFires = eventsUpTo(firesIdx, side, spec, tick);
        const cardFails = eventsUpTo(failsIdx, side, spec, tick);
        const fired = cardFires.length > 0;
        const failed = !fired && cardFails.length > 0;
        const justFired = fired && tick - cardFires[cardFires.length - 1].tick < 15;
        const slotIdx = SLOTS.indexOf(spec.owner);
        const holderName = slotIdx >= 0 ? players?.[slotIdx] : null;
        const roleName = ROLE_LABEL?.[SLOT_ROLE_KEY[spec.owner]] ?? SLOT_ROLE_KEY[spec.owner] ?? spec.owner;
        const rarityText = v.rarity === 'signature' ? `Signature Lv${v.lv ?? 1}` : v.R?.label ?? v.rarity;
        const statusText = fired
          ? cardFires.length > 1
            ? `Triggered ×${cardFires.length} · last ${fmtClk(cardFires[cardFires.length - 1].t)}`
            : `Triggered at ${fmtClk(cardFires[0].t)}`
          : failed
            ? `Failed at ${fmtClk(cardFails[0].t)}`
            : 'Not triggered yet';
        const stateCls = fired ? 'triggered' : failed ? 'failed' : 'pending';
        return (
          <div
            key={`${spec.id}:${spec.owner}:${idx}`}
            className={`watch-card-chip ${side} ${stateCls}${v.rarity === 'signature' ? ' sig' : ''}${justFired ? ' pulse' : ''}`}
            tabIndex={0}
            data-testid={`hud-card-${side}-${spec.id}`}
            data-state={stateCls}
          >
            <img src={cardArt(v.id, v.sky, v.art)} alt={v.name} />
            {fired && cardFires.length > 1 ? <span className="chip-badge">{cardFires.length}</span> : null}
            {failed ? <span className="chip-badge fail">✕</span> : null}
            <div className={`watch-card-tip ${side}`} role="tooltip">
              <div className="tip-head">
                <img src={cardArt(v.id, v.sky, v.art)} alt="" />
                <div className="tip-title">
                  <div className="tip-name">{v.name}</div>
                  <div className="tip-meta">
                    <span className={`tip-rar ${v.rarity}`}>{rarityText}</span>
                    {v.gamble ? <span className="tip-gamble">Gamble</span> : null}
                    {holderName ? <span>{holderName} · {roleName}</span> : <span>{roleName}</span>}
                  </div>
                </div>
              </div>
              <div className={`tip-status ${stateCls}`}>{statusText}</div>
              <div className="tip-row"><b>When</b> {cleanTxt(v.when)}</div>
              <div className="tip-row"><b>Then</b> {cleanTxt(v.then)}</div>
              {v.fail ? <div className="tip-row tip-fail"><b>Risk</b> {cleanTxt(v.fail)}</div> : null}
            </div>
          </div>
        );
      })}
    </div>
  );
}

// Coach Strategy Call / Pivot banner: shown for 3.5 s after a strategy_shout or strategy_shift.
function StrategyBanner({ stratEvents, tick, names }) {
  const f = stratEvents.findLast(e => e.tick <= tick && e.tick > tick - 35);
  if (!f) return null;
  const sideName = names[f.team === 'blue' ? 0 : 1];
  if (f.type === 'strategy_shout') {
    const sh = SHOUTS[f.shout];
    if (!sh) return null;
    return (
      <div className={`watch-strat ${f.team} shout`} role="status">
        <span>{sideName} · Coach Shout ({sh.dur}s)</span>
        <b>{sh.name}</b>
        <span>{sh.effect}</span>
      </div>
    );
  }
  const doc = DOCTRINES[f.doctrine];
  const srcLabel = f.source === 'live_pivot' ? 'Live pivot' : f.source === 'ai_adapt' ? 'Coach adaptation' : 'Auto-rule';
  return (
    <div className={`watch-strat ${f.team}`} role="status">
      <span>{sideName} · {srcLabel}</span>
      <b>{doc ? doc.name : f.doctrine}</b>
      <span>{f.label ? f.label : (doc?.buffs ?? '')}</span>
    </div>
  );
}

function Stage({ assets, engine, state, tick, next, subTick, names, tags, players, playerNames, fires, firesIdx, failsIdx, stratEvents, config }) {
  const [focusedId, setFocusedId] = useState(null);
  const [showNames, setShowNames] = useState(true);
  const toggleFocus = id => setFocusedId(prev => (prev === id ? null : id));
  return (
    <div className="watch-stage relative bg-field" style={{ width: STAGE.w, height: STAGE.h }}>
      <div className="absolute inset-x-0 top-0 z-40" style={{ height: L.top_bar[3] }}>
        <div className="absolute inset-x-0" style={{ top: 7 }}><TopHud state={state} compact tags={tags} /></div>
        <span className="watch-name blue">{names[0]}</span><span className="watch-name red">{names[1]}</span>
        <TeamCardsHud side="blue" specs={config.cards?.blue} firesIdx={firesIdx} failsIdx={failsIdx} tick={tick} players={players.blue} />
        <TeamCardsHud side="red" specs={config.cards?.red} firesIdx={firesIdx} failsIdx={failsIdx} tick={tick} players={players.red} />
      </div>
      <TeamRail side="blue" state={state} layout={L} portraits={assets?.portraits} names={players.blue} focusedId={focusedId} onFocus={toggleFocus} />
      <TeamRail side="red" state={state} layout={L} portraits={assets?.portraits} names={players.red} focusedId={focusedId} onFocus={toggleFocus} />
      <div className="absolute overflow-hidden border border-line bg-field" style={{ left: mx, top: my, width: mw, height: mh }}>
        {assets ? <ArenaCanvas assets={assets} state={state} mode="720" vfx subTick={subTick} next={next} playerNames={playerNames} showNames={showNames} focusedId={focusedId} /> : <div className="p-4 text-dim">Loading arena…</div>}
        <KillBanner events={engine.events} currentTick={tick} state={state} portraits={assets?.portraits} />
        <button
          type="button"
          onClick={() => setShowNames(v => !v)}
          className="absolute bottom-2 right-2 z-30 rounded border border-line-2 bg-panel/85 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-dim hover:border-gold hover:text-paper"
          title="Toggle on-arena player nameplates"
        >
          {showNames ? 'Names: ON' : 'Names: OFF'}
        </button>
      </div>
      <CardBanner fires={fires} tick={tick} config={config} names={names} />
      <StrategyBanner stratEvents={stratEvents} tick={tick} names={names} />
    </div>
  );
}

// Compact always-visible 2x5 KDA strip for portrait phones + expandable full scoreboard overlay.
function PhoneKdaStrip({ state, players, focusedId, onFocus }) {
  const renderRow = side => (
    <div className={`phone-kda-row ${side}`}>
      {SLOTS.map((slot, i) => {
        const id = `${side}:${slot}`;
        const u = state.units[id];
        if (!u) return null;
        const name = players?.[side]?.[i] ?? (u.champ !== 'unknown' ? u.champ : slot);
        const dead = !u.alive;
        const respawnRem = dead && u.respawnAt != null && u.respawnAt > state.t ? Math.ceil(u.respawnAt - state.t) : 0;
        const focused = focusedId === id;
        return (
          <button
            key={id}
            type="button"
            className={`phone-kda-cell${dead ? ' dead' : ''}${focused ? ' focused' : ''}`}
            onClick={() => onFocus?.(id)}
            title={`${name} (${u.champ}) · ${u.kda.k}/${u.kda.d}/${u.kda.a}`}
          >
            <span className="phone-kda-name">{name}</span>
            <span className="phone-kda-nums">
              <b>{u.kda.k}</b><i>/</i>{u.kda.d}<i>/</i>{u.kda.a}
              {dead && respawnRem > 0 ? <em className="phone-kda-dead"> {respawnRem}s</em> : null}
            </span>
          </button>
        );
      })}
    </div>
  );
  return (
    <div className="phone-kda-strip" aria-label="Live player KDA">
      {renderRow('blue')}
      {renderRow('red')}
    </div>
  );
}

function PhoneKdaOverlay({ state, players, tags, focusedId, onFocus, onClose }) {
  const renderTeam = side => (
    <div className={`phone-kda-col ${side}`}>
      <div className="phone-kda-col-head">{side === 'blue' ? (tags?.blue ?? 'BLU') : (tags?.red ?? 'RED')}</div>
      {SLOTS.map((slot, i) => {
        const id = `${side}:${slot}`;
        const u = state.units[id];
        if (!u) return null;
        const name = players?.[side]?.[i] ?? u.champ;
        const champ = u.champ !== 'unknown' ? u.champ[0].toUpperCase() + u.champ.slice(1) : slot;
        const dead = !u.alive;
        const respawnRem = dead && u.respawnAt != null && u.respawnAt > state.t ? Math.ceil(u.respawnAt - state.t) : 0;
        const rUnlocked = u.level >= 5;
        const rCdRem = rUnlocked && u.rReadyAt != null && u.rReadyAt > state.t ? Math.ceil(u.rReadyAt - state.t) : 0;
        return (
          <button
            key={id}
            type="button"
            className={`phone-kda-ov-row${dead ? ' dead' : ''}${focusedId === id ? ' focused' : ''}`}
            onClick={() => onFocus?.(id)}
          >
            <div className="phone-kda-ov-id">
              <b>{name}</b>
              <span>{champ} · L{u.level}{dead ? (respawnRem ? ` · ${respawnRem}s` : ' · DEAD') : rUnlocked && rCdRem === 0 ? ' · R' : ''}</span>
            </div>
            <span className="phone-kda-ov-num">
              <b>{u.kda.k}</b><i>/</i>{u.kda.d}<i>/</i>{u.kda.a}
            </span>
          </button>
        );
      })}
    </div>
  );
  return (
    <div className="phone-kda-overlay" role="dialog" aria-label="Live KDA scoreboard">
      <div className="phone-kda-ov-grid">
        {renderTeam('blue')}
        {renderTeam('red')}
      </div>
      <button type="button" className="phone-kda-close" onClick={onClose}>Close KDA</button>
    </div>
  );
}

// Phone view: the arena fills the host element and the camera slides sideways with the fight, with a compact live KDA strip below.
function PhoneStage({ assets, engine, state, tick, next, subTick, names, tags, players, playerNames, fires, firesIdx, failsIdx, stratEvents, config }) {
  const ref = useRef(null);
  const [size, setSize] = useState({ w: 390, h: 280 });
  const [whole, setWhole] = useState(false);
  const [showKdaOverlay, setShowKdaOverlay] = useState(false);
  const [focusedId, setFocusedId] = useState(null);
  const toggleFocus = id => setFocusedId(prev => (prev === id ? null : id));
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(ref.current);
    return () => ro.disconnect();
  }, []);
  const fit = Math.min(size.w / mw, size.h / mh);
  const s = whole ? fit : Math.max(fit, size.h / mh);
  const free = size.w - mw * s; // negative when the map is wider than the screen
  const x = free >= 0 ? free / 2 : Math.max(free, Math.min(0, size.w / 2 - fightCentroidTerrain(state).x * s));
  return (
    <div className="watch-stage phone">
      <div className="phone-hud">
        <div className="phone-score"><TopHud state={state} compact tags={tags} /></div>
        <TeamCardsHud side="blue" specs={config.cards?.blue} firesIdx={firesIdx} failsIdx={failsIdx} tick={tick} players={players.blue} />
        <TeamCardsHud side="red" specs={config.cards?.red} firesIdx={firesIdx} failsIdx={failsIdx} tick={tick} players={players.red} />
      </div>
      <div className="phone-map" ref={ref}>
        <div className="phone-cam" style={{ width: mw, height: mh, transform: `translate(${x}px, ${Math.max(0, (size.h - mh * s) / 2)}px) scale(${s})` }}>
          {assets ? <ArenaCanvas assets={assets} state={state} mode="720" vfx subTick={subTick} next={next} playerNames={playerNames} showNames focusedId={focusedId} /> : null}
        </div>
        <div className="phone-map-btns">
          <button type="button" className={`phone-zoom${showKdaOverlay ? ' on' : ''}`} onClick={() => setShowKdaOverlay(v => !v)}>KDA</button>
          {size.w < mw * (size.h / mh) ? <button type="button" className="phone-zoom" onClick={() => setWhole(v => !v)}>{whole ? 'Follow fight' : 'Whole map'}</button> : null}
        </div>
        <KillBanner events={engine.events} currentTick={tick} state={state} portraits={assets?.portraits} />
        <CardBanner fires={fires} tick={tick} config={config} names={names} />
        <StrategyBanner stratEvents={stratEvents} tick={tick} names={names} />
        {showKdaOverlay ? <PhoneKdaOverlay state={state} players={players} tags={tags} focusedId={focusedId} onFocus={toggleFocus} onClose={() => setShowKdaOverlay(false)} /> : null}
      </div>
      <PhoneKdaStrip state={state} players={players} focusedId={focusedId} onFocus={toggleFocus} />
    </div>
  );
}

// Downloads the shared arena art plus the given champions' ahead of the match; loadWatchAssets caches it for mountMatch.
// onProgress(0..1) runs after the shared art and after each champion.
export function preloadArt(slugs, onProgress) {
  const parts = [[], ...slugs.map(s => [s])];
  let n = 0;
  return Promise.all(parts.map(p => loadWatchAssets({ slugs: p }).then(() => onProgress?.(++n / parts.length))));
}

// Mounts the view in el. The clock holds at startT until the arena art has loaded (or failed), then until opts.hold
// (a promise, e.g. the intro) resolves; onReady() runs in between. opts: { names: [blue, red], tags: [blue, red], speed, paused, startT, scale, events, hold, onReady(), onTick(t), onEnd() }.
// Returns a controller: setSpeed(n) (0 pauses), seek(t), toEnd(), currentTick(), updateConfig(cfg, events), destroy(). t is in seconds.
export function mountMatch(el, config, opts = {}) {
  let curConfig = config;
  const buildFromEvents = (cfg, evs) => {
    const fires = evs.filter(e => e.type === 'card_fire');
    const fails = evs.filter(e => e.type === 'card_fail');
    return {
      events: evs,
      fires,
      fails,
      firesIdx: indexCardEvents(fires),
      failsIdx: indexCardEvents(fails),
      stratEvents: evs.filter(e => e.type === 'strategy_shout' || e.type === 'strategy_shift'),
      engine: new ReplayEngine(evs, new Set([...CHAMP_ART, ...cfg.blue.picks, ...cfg.red.picks])),
    };
  };
  let sim = buildFromEvents(curConfig, opts.events ?? []);
  const root = createRoot(el);
  const players = { blue: curConfig.blue.players.map(p => p.name), red: curConfig.red.players.map(p => p.name) };
  const playerNames = {};
  SLOTS.forEach((slot, i) => {
    if (players.blue?.[i]) playerNames[`blue:${slot}`] = players.blue[i];
    if (players.red?.[i]) playerNames[`red:${slot}`] = players.red[i];
  });
  let assets = null, loading = true, tick = Math.min(sim.engine.maxTick, Math.round((opts.startT ?? 0) * 10)), speed = opts.paused ? 0 : (opts.speed ?? 1), acc = 0, last = null, raf = 0, ended = false, destroyed = false;
  const phone = isPhone(), View = phone ? PhoneStage : Stage;
  if (phone) { opts.scale = 0; el.classList.add('phone-host'); }
  if (opts.scale && opts.scale !== 1) Object.assign(el.style, { width: `${STAGE.w * opts.scale}px`, height: `${STAGE.h * opts.scale}px`, overflow: 'hidden' });
  const subTick = () => (acc * speed) / 100;
  const draw = () => {
    if (destroyed) return;
    const playing = speed > 0 && tick < sim.engine.maxTick;
    const curState = sim.engine.stateAt(tick);
    const nextState = playing ? sim.engine.stateAt(tick + 1) : null;
    root.render(<div className={phone ? 'phone-fill' : undefined} style={opts.scale ? { transform: `scale(${opts.scale})`, transformOrigin: 'top left' } : undefined}>
      <View
        assets={assets}
        engine={sim.engine}
        state={curState}
        tick={tick}
        next={nextState}
        subTick={playing ? subTick : undefined}
        names={opts.names ?? ['Blue', 'Red']}
        tags={opts.tags && { blue: opts.tags[0], red: opts.tags[1] }}
        players={players}
        playerNames={playerNames}
        fires={sim.fires}
        firesIdx={sim.firesIdx}
        failsIdx={sim.failsIdx}
        stratEvents={sim.stratEvents}
        config={curConfig}
      />
    </div>);
    opts.onTick?.(tick / 10);
    if (tick >= sim.engine.maxTick && !ended && sim.engine.maxTick > 0) { ended = true; opts.onEnd?.(); }
  };
  const fallbackSimulate = cfg => {
    import('@sim/simulate').then(({ simulate }) => {
      if (destroyed || cfg !== curConfig) return;
      sim = buildFromEvents(cfg, simulate({ ...cfg, debug_pos: true }).events);
      tick = Math.min(sim.engine.maxTick, Math.round((opts.startT ?? 0) * 10));
      if (tick < sim.engine.maxTick) ended = false;
      draw();
    }).catch(e => console.warn('Fallback simulation failed', e));
  };
  if (!opts.events) fallbackSimulate(curConfig);
  const loop = ts => {
    if (destroyed || !el.isConnected) return api.destroy();
    if (!loading && speed > 0 && tick < sim.engine.maxTick) {
      acc += ts - (last ?? ts);
      const ms = 100 / speed; let n = 0;
      while (acc >= ms) { acc -= ms; n++; }
      if (n) { tick = Math.min(sim.engine.maxTick, tick + n); draw(); }
    }
    last = ts;
    raf = requestAnimationFrame(loop);
  };
  const api = {
    get maxT() { return sim.engine.maxTick / 10; },
    currentTick() { return tick; },
    setSpeed(s) { speed = s; acc = 0; draw(); },
    seek(t) { tick = Math.max(0, Math.min(sim.engine.maxTick, Math.round(t * 10))); acc = 0; if (tick < sim.engine.maxTick) ended = false; draw(); },
    toEnd() { api.seek(api.maxT); },
    updateConfig(nextCfg, nextEvents) {
      curConfig = nextCfg;
      if (nextEvents) {
        sim = buildFromEvents(curConfig, nextEvents);
        tick = Math.min(tick, sim.engine.maxTick);
        if (tick < sim.engine.maxTick) ended = false;
        draw();
      } else {
        fallbackSimulate(curConfig);
      }
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      cancelAnimationFrame(raf);
      setTimeout(() => root.unmount());
    },
  };
  loadWatchAssets({ slugs: [...curConfig.blue.picks, ...curConfig.red.picks] })
    .then(a => { assets = a; if (!destroyed && el.isConnected) draw(); })
    .catch(e => console.warn('Arena art failed to load', e))
    .then(() => { opts.onReady?.(); return opts.hold; })
    .then(() => { loading = false; });
  draw();
  raf = requestAnimationFrame(loop);
  return api;
}
