import {
  ARENA_CARDS,
  arenaCard,
  loadoutReport,
  selectStarters,
  setLoadout,
  type CareerSession,
} from "@lanebound/career";
import { useMemo, useState } from "react";
import { AppBar, Dock, HomeIndicator, Island, Note, StatusBar, Toast } from "../chrome";
import { playerDisplayName, playerRoleLine, roleDisplayName } from "../names";

export function PhoneCards({
  session,
  state,
  onSession,
  onBack,
  onContinue,
}: {
  session: CareerSession;
  state?: string | null;
  onSession: (s: CareerSession) => void;
  onBack: () => void;
  onContinue: () => void;
}) {
  const locked = session.open_games.length > 0;
  const starters = selectStarters(session.players, session.player_club_id);
  const [picked, setPicked] = useState<string[]>(() => session.loadout.map((s) => s.id));
  const [holders, setHolders] = useState<string[]>(() => {
    if (session.loadout.length === 3) return session.loadout.map((s) => s.holder_id);
    return starters.slice(0, 3).map((s) => s.id);
  });
  const [detail, setDetail] = useState<string | null>(state === "detail" ? picked[0] ?? ARENA_CARDS[0]?.id ?? null : null);
  const [toast, setToast] = useState<string | null>(null);
  const report = loadoutReport(picked);
  const loading = state === "loading";
  const error = state === "error";
  const revealed = state === "revealed";
  const empty = state === "empty" || picked.length === 0;
  const forceInvalid = state === "invalid";
  const forceFull = state === "full";
  const displayCost = forceInvalid ? Math.max(report.cost, 8) : report.cost;
  const over = forceInvalid || (picked.length === 3 && !report.ok);

  const foe = useMemo(() => {
    const next = session.schedule.find((f) => !session.series.some((s) => s.fixture_id === f.id));
    if (!next) return null;
    const id = next.team_ids[0] === session.player_club_id ? next.team_ids[1] : next.team_ids[0];
    return session.clubs.find((c) => c.id === id) ?? null;
  }, [session]);

  function holderForIndex(i: number): string {
    return holders[i] ?? starters[i % starters.length]!.id;
  }

  function cycleHolder(cardIndex: number) {
    if (locked) return;
    const current = holderForIndex(cardIndex);
    const idx = starters.findIndex((s) => s.id === current);
    const next = starters[(idx + 1) % starters.length]!;
    const copy = [...holders];
    while (copy.length < 3) copy.push(starters[copy.length]!.id);
    copy[cardIndex] = next.id;
    setHolders(copy);
  }

  function toggle(id: string) {
    if (locked) return;
    const on = picked.includes(id);
    if (on) {
      const next = picked.filter((x) => x !== id);
      setPicked(next);
      setHolders((h) => h.slice(0, next.length));
      setToast(null);
      return;
    }
    if (picked.length >= 3) {
      setToast(`Loadout full. Remove a card to add ${arenaCard(id)?.name ?? "this card"}.`);
      return;
    }
    const next = [...picked, id];
    const nextHolders = [...holders];
    const free = starters.find((s) => !nextHolders.includes(s.id)) ?? starters[next.length - 1]!;
    nextHolders[next.length - 1] = free.id;
    setHolders(nextHolders);
    const r = loadoutReport(next);
    if (next.length === 3 && !r.ok) {
      setPicked(next);
      setToast("Over budget — remove a card or swap for a cheaper one.");
      return;
    }
    setPicked(next);
    setToast(null);
    if (next.length === 3 && r.ok) {
      try {
        onSession(setLoadout(session, next, nextHolders.slice(0, 3)));
      } catch (e) {
        setToast(e instanceof Error ? e.message : "Could not save loadout");
      }
    }
  }

  function lockAndGo() {
    if (over || picked.length !== 3) return;
    try {
      onSession(setLoadout(session, picked, holders.slice(0, 3)));
      onContinue();
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Could not lock loadout");
    }
  }

  if (loading) {
    return (
      <div className="phone-screen" data-screen="03e-cards-loading" data-state="loading">
        <StatusBar />
        <Island />
        <AppBar title="Match Cards" subtitle="Loading collection…" onBack={onBack} />
        <div className="empty" style={{ top: 300 }}>
          <div className="spin" />
        </div>
        <HomeIndicator />
      </div>
    );
  }
  if (error) {
    return (
      <div className="phone-screen" data-screen="03f-cards-error" data-state="error">
        <StatusBar />
        <Island />
        <AppBar title="Match Cards" subtitle="Collection error" onBack={onBack} />
        <div style={{ position: "absolute", left: 16, right: 16, top: 120 }}>
          <Note kind="bad">Could not load your card collection. Retry.</Note>
        </div>
        <Dock>
          <button type="button" className="btn pri" onClick={onBack}>
            Retry
          </button>
        </Dock>
        <HomeIndicator />
      </div>
    );
  }

  const pool = ARENA_CARDS;
  const pipsFilled = Math.min(6, displayCost);
  const pipsOver = Math.max(0, displayCost - 6);

  return (
    <div
      className="phone-screen"
      data-screen={
        revealed
          ? "03g-cards-revealed"
          : detail
            ? "03h-cards-detail"
            : empty
              ? "03b-cards-empty"
              : over
                ? "03d-cards-invalid"
                : forceFull || toast?.includes("full")
                  ? "03c-cards-full"
                  : "03-cards-ready"
      }
      data-state={state ?? "ready"}
    >
      <StatusBar />
      <Island />
      <AppBar
        title="Match Cards"
        subtitle={`Pre-match · vs ${foe?.name ?? "Opponent"} · Bo3`}
        onBack={onBack}
      />
      <div className="stepper" style={{ top: 99 }}>
        <span className="done">✓ Lineup</span>
        <span className="on">2 Cards</span>
        <span>3 Draft</span>
        <span>4 Tactics</span>
      </div>
      <div style={{ position: "absolute", left: 16, right: 16, top: 140 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
          <span className="cap">Budget</span>
          <span className={`mono${over ? " bad" : ""}`} style={{ fontSize: 18 }} data-testid="phone-card-budget">
            {displayCost} / 6
          </span>
        </div>
        <div className="pips" style={{ position: "relative", marginTop: 8 }}>
          {Array.from({ length: 6 }, (_, i) => (
            <i key={i} className={i < pipsFilled ? "on" : ""} />
          ))}
          {Array.from({ length: pipsOver }, (_, i) => (
            <i key={`o${i}`} className="over" />
          ))}
        </div>
        <div className="dim" style={{ fontSize: 12, marginTop: 6 }}>
          {picked.length} of 3 cards · same cards all series
        </div>
      </div>
      <div className="tray" style={{ top: 191 }} data-testid="phone-card-tray">
        {[0, 1, 2].map((i) => {
          const id = picked[i];
          const card = id ? arenaCard(id) : null;
          const holder = starters.find((s) => s.id === holderForIndex(i));
          const bad = over && i === picked.length - 1;
          return (
            <button
              key={i}
              type="button"
              className={`tray-slot${bad ? " err" : ""}`}
              onClick={() => (id ? setDetail(id) : undefined)}
              onContextMenu={(e) => {
                e.preventDefault();
                if (id) setDetail(id);
              }}
            >
              {card ? (
                <>
                  <img
                    className="px tray-art"
                    src={`/cards/arena/window/${card.id}.png`}
                    alt={card.name}
                    width={108}
                    height={64}
                    onError={(e) => {
                      e.currentTarget.src = `/cards/arena/small/${card.id}.png`;
                    }}
                  />
                  <div className="tray-meta">
                    <b>{card.name}</b>
                    <span className="cap">{card.rarity}</span>
                    <button
                      type="button"
                      className="holder-chip hit"
                      onClick={(e) => {
                        e.stopPropagation();
                        cycleHolder(i);
                      }}
                      data-testid={`phone-card-holder-${i}`}
                    >
                      {holder ? playerRoleLine(holder, i) : "Assign"}
                    </button>
                  </div>
                </>
              ) : (
                <span className="dim">Empty</span>
              )}
            </button>
          );
        })}
      </div>
      {revealed ? (
        <div style={{ position: "absolute", left: 16, right: 16, top: 400, zIndex: 5 }}>
          <Note kind="good">Both loadouts revealed. Cards locked for this series.</Note>
        </div>
      ) : null}
      {over ? (
        <div style={{ position: "absolute", left: 16, right: 16, top: 390, zIndex: 5 }}>
          <Note kind="bad">
            <b>{displayCost} points is over the 6-point budget.</b>
            <span className="dim"> Swap an Epic for a 1-point card, or drop one.</span>
          </Note>
        </div>
      ) : null}
      <div className="abs phone-scroll" style={{ left: 0, right: 0, top: 423, bottom: 118 }}>
        <div style={{ display: "flex", justifyContent: "space-between", padding: "0 16px 8px" }}>
          <b className="cap">Starters&apos; cards · {pool.length}</b>
          <span className="dim">By holder ▾</span>
        </div>
        {empty && state === "empty" ? (
          <div className="empty">
            <p>No cards in the tray yet.</p>
          </div>
        ) : (
          pool.map((card) => {
            const on = picked.includes(card.id);
            const holderIdx = picked.indexOf(card.id);
            const holder = holderIdx >= 0 ? starters.find((s) => s.id === holderForIndex(holderIdx)) : null;
            return (
              <div
                className={`crow${on ? " in" : ""}${over && on && holderIdx === picked.length - 1 ? " err" : ""}`}
                key={card.id}
                data-testid={`phone-card-row-${card.id}`}
              >
                <div className={`w ${card.rarity.toLowerCase()}`}>
                  <img
                    src={`/cards/arena/window/${card.id}.png`}
                    alt=""
                    width={108}
                    height={64}
                    onError={(e) => {
                      e.currentTarget.src = `/cards/arena/small/${card.id}.png`;
                    }}
                  />
                </div>
                <div className="grow">
                  <b>{card.name}</b>
                  <small>
                    <b>{card.cost} pt</b> · {card.rarity.toUpperCase()}
                    {holder ? ` · ${playerDisplayName(holder, holderIdx)} · ${roleDisplayName(holder.primary_slot)}` : ""}
                  </small>
                </div>
                <button
                  type="button"
                  className={`act${on ? " on" : ""}`}
                  disabled={locked}
                  onClick={() => toggle(card.id)}
                  data-testid={`phone-card-toggle-${card.id}`}
                  aria-label={on ? "Remove" : "Add"}
                >
                  {on ? "✓" : "+"}
                </button>
              </div>
            );
          })
        )}
      </div>
      <Dock>
        <button
          type="button"
          className={`btn pri${over || picked.length !== 3 ? " off" : ""}`}
          data-testid="phone-cards-lock"
          disabled={over || picked.length !== 3 || locked}
          onClick={lockAndGo}
        >
          {locked ? "Locked for series" : over ? "Fix the budget to lock" : "Lock cards"}
        </button>
      </Dock>
      {toast || forceFull ? (
        <div style={{ position: "absolute", left: 16, right: 16, top: 110, zIndex: 30 }}>
          <Toast kind="info" onClose={() => setToast(null)}>
            {toast ?? "Loadout full. Remove a card to add Dead Heat."}
          </Toast>
        </div>
      ) : null}
      {detail ? (
        <div className="scrim" onClick={() => setDetail(null)} role="presentation">
          <div className="sheet" style={{ height: 520 }} onClick={(e) => e.stopPropagation()} role="dialog">
            {(() => {
              const card = arenaCard(detail);
              if (!card) return null;
              return (
                <div style={{ padding: 16 }}>
                  <img
                    className="px"
                    src={`/cards/arena/face/${card.id}.png`}
                    alt={card.name}
                    width={240}
                    height={336}
                    onError={(e) => {
                      e.currentTarget.src = `/cards/arena/small/${card.id}.png`;
                    }}
                  />
                  <h2 className="disp">{card.name}</h2>
                  <p className="dim">
                    {card.rarity} · {card.cost} pts
                  </p>
                  <button type="button" className="btn sec" onClick={() => setDetail(null)}>
                    Close
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      ) : null}
      <HomeIndicator />
    </div>
  );
}
