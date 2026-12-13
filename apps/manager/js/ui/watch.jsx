// Watch match view inside the manager: re-simulates a summary's MatchConfig with unit positions and plays it with
// Watch's ReplayEngine, arena renderer, top HUD, kill banner and player rails (720 layout, top 572 px of the stage).
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { simulate } from '@sim/simulate';
import { loadWatchAssets } from '@watch/lib/assets';
import { HUD_720 } from '@watch/lib/hud-layout';
import { ReplayEngine } from '@watch/lib/replay';
import { CHAMP_ART, SLOTS } from '@watch/lib/types';
import { ArenaCanvas } from '@watch/components/ArenaCanvas';
import { TopHud } from '@watch/components/TopHud';
import { TeamRail } from '@watch/components/TeamRail';
import { KillBanner } from '@watch/components/KillBanner';
import { cardView } from '../cards.js';
import { cardArt } from './cards.js';
import { DOCTRINES, SHOUTS } from '../strategy.js';
import './watch.css';

export const STAGE = { w: 1280, h: 572 };
let assetsP = null;
const L = HUD_720, [mx, my, mw, mh] = L.arena_map;

// Tactic Card reveal: shown for 4 s after a card_fire (the card's art, owner side, rules text).
function CardBanner({ fires, tick, config, names }) {
  const f = fires.findLast(e => e.tick <= tick && e.tick > tick - 40);
  if (!f) return null;
  const spec = config.cards?.[f.team]?.find(c => c.id === f.card_id), v = cardView({ id: f.card_id, rarity: spec?.rarity ?? 'common', champ: spec?.trigger?.champ });
  if (!v) return null; // card removed since the replay was saved
  return (
    <div className={`watch-card ${f.team}`} role="status">
      <img src={cardArt(v.id, v.sky, v.art)} alt="" />
      <div><span>{names[f.team === 'blue' ? 0 : 1]} reveal</span><b>{v.name}</b><span>{v.then.replace(/\[\[|\]\]/g, '')}</span></div>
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

function Stage({ assets, engine, tick, next, subTick, names, tags, players, fires, stratEvents, config }) {
  const [focusedId, setFocusedId] = useState(null);
  const [showNames, setShowNames] = useState(true);
  const state = engine.stateAt(tick);
  const toggleFocus = id => setFocusedId(prev => (prev === id ? null : id));
  const playerNames = {};
  SLOTS.forEach((slot, i) => {
    if (players.blue?.[i]) playerNames[`blue:${slot}`] = players.blue[i];
    if (players.red?.[i]) playerNames[`red:${slot}`] = players.red[i];
  });
  return (
    <div className="watch-stage relative bg-field" style={{ width: STAGE.w, height: STAGE.h }}>
      <div className="absolute inset-x-0 top-0 z-40" style={{ height: L.top_bar[3] }}>
        <div className="absolute inset-x-0" style={{ top: 7 }}><TopHud state={state} compact tags={tags} /></div>
        <span className="watch-name blue">{names[0]}</span><span className="watch-name red">{names[1]}</span>
        <button
          type="button"
          onClick={() => setShowNames(v => !v)}
          className="absolute right-3 top-2.5 z-50 rounded border border-line-2 bg-panel/90 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-dim hover:border-gold hover:text-paper"
          style={{ right: 170 }}
          title="Toggle on-arena player nameplates"
        >
          {showNames ? 'Names: ON' : 'Names: OFF'}
        </button>
      </div>
      <TeamRail side="blue" state={state} layout={L} portraits={assets?.portraits} names={players.blue} focusedId={focusedId} onFocus={toggleFocus} />
      <TeamRail side="red" state={state} layout={L} portraits={assets?.portraits} names={players.red} focusedId={focusedId} onFocus={toggleFocus} />
      <div className="absolute overflow-hidden border border-line bg-field" style={{ left: mx, top: my, width: mw, height: mh }}>
        {assets ? <ArenaCanvas assets={assets} state={state} mode="720" vfx subTick={subTick} next={next} playerNames={playerNames} showNames={showNames} focusedId={focusedId} /> : <div className="p-4 text-dim">Loading arena…</div>}
        <KillBanner events={engine.events} currentTick={tick} state={state} portraits={assets?.portraits} />
      </div>
      <CardBanner fires={fires} tick={tick} config={config} names={names} />
      <StrategyBanner stratEvents={stratEvents} tick={tick} names={names} />
    </div>
  );
}

// Mounts the view in el. opts: { names: [blue, red], tags: [blue, red], speed, paused, startT, scale, onTick(t), onEnd() }.
// Returns a controller: setSpeed(n) (0 pauses), seek(t), toEnd(), currentTick(), updateConfig(cfg), destroy(). t is in seconds.
export function mountMatch(el, config, opts = {}) {
  let curConfig = config;
  const build = cfg => {
    const evs = simulate({ ...cfg, debug_pos: true }).events;
    return {
      events: evs,
      fires: evs.filter(e => e.type === 'card_fire'),
      stratEvents: evs.filter(e => e.type === 'strategy_shout' || e.type === 'strategy_shift'),
      engine: new ReplayEngine(evs, new Set([...CHAMP_ART, ...cfg.blue.picks, ...cfg.red.picks])),
    };
  };
  let sim = build(curConfig);
  const root = createRoot(el), players = { blue: curConfig.blue.players.map(p => p.name), red: curConfig.red.players.map(p => p.name) };
  let assets = null, tick = Math.min(sim.engine.maxTick, Math.round((opts.startT ?? 0) * 10)), speed = opts.paused ? 0 : (opts.speed ?? 1), acc = 0, last = null, raf = 0, ended = false;
  if (opts.scale && opts.scale !== 1) Object.assign(el.style, { width: `${STAGE.w * opts.scale}px`, height: `${STAGE.h * opts.scale}px`, overflow: 'hidden' });
  const subTick = () => (acc * speed) / 100;
  const draw = () => {
    const playing = speed > 0 && tick < sim.engine.maxTick;
    root.render(<div style={opts.scale ? { transform: `scale(${opts.scale})`, transformOrigin: 'top left' } : undefined}>
      <Stage assets={assets} engine={sim.engine} tick={tick} next={playing ? sim.engine.stateAt(tick + 1) : null} subTick={playing ? subTick : undefined} names={opts.names ?? ['Blue', 'Red']} tags={opts.tags && { blue: opts.tags[0], red: opts.tags[1] }} players={players} fires={sim.fires} stratEvents={sim.stratEvents} config={curConfig} />
    </div>);
    opts.onTick?.(tick / 10);
    if (tick >= sim.engine.maxTick && !ended) { ended = true; opts.onEnd?.(); }
  };
  const loop = ts => {
    if (!el.isConnected) return api.destroy();
    if (speed > 0 && tick < sim.engine.maxTick) {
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
    updateConfig(nextCfg) {
      curConfig = nextCfg;
      sim = build(curConfig);
      tick = Math.min(tick, sim.engine.maxTick);
      if (tick < sim.engine.maxTick) ended = false;
      draw();
    },
    destroy() { cancelAnimationFrame(raf); setTimeout(() => root.unmount()); },
  };
  (assetsP ??= loadWatchAssets()).then(a => { assets = a; if (el.isConnected) draw(); }).catch(e => console.warn('Arena art failed to load', e));
  draw();
  raf = requestAnimationFrame(loop);
  return api;
}
