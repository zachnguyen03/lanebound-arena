import {
  ARENA_CARDS,
  arenaCard,
  loadoutReport,
  setLoadout,
  type CareerSession,
} from "@lanebound/career";
import { useState } from "react";
import { AppBar, Dock, HomeIndicator, Island, Note, StatusBar, Toast } from "../chrome";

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
  const [picked, setPicked] = useState(() => session.loadout.map((s) => s.id));
  const [detail, setDetail] = useState<string | null>(state === "detail" ? picked[0] ?? "clear-speed" : null);
  const [toast, setToast] = useState<string | null>(null);
  const report = loadoutReport(picked);
  const loading = state === "loading";
  const error = state === "error";
  const revealed = state === "revealed";
  const empty = state === "empty" || picked.length === 0;
  const forceInvalid = state === "invalid";
  const forceFull = state === "full";
  const over = forceInvalid || (picked.length === 3 && !report.ok);

  function toggle(id: string) {
    if (locked) return;
    const on = picked.includes(id);
    if (on) {
      const next = picked.filter((x) => x !== id);
      setPicked(next);
      setToast(null);
      return;
    }
    if (picked.length >= 3) {
      setToast("Loadout full. Remove a card to add this one.");
      return;
    }
    const next = [...picked, id];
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
        onSession(setLoadout(session, next));
      } catch (e) {
        setToast(e instanceof Error ? e.message : "Could not save loadout");
      }
    }
  }

  function lockAndGo() {
    if (over || picked.length !== 3) return;
    try {
      onSession(setLoadout(session, picked));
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
        <AppBar title="Tactic Cards" subtitle="Loading collection…" onBack={onBack} />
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
        <AppBar title="Tactic Cards" subtitle="Collection error" onBack={onBack} />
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

  const pool = ARENA_CARDS.filter((c) => c.rarity !== "Signature");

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
      <AppBar title="Tactic Cards" subtitle="3 cards · 6 point budget" onBack={onBack} />
      <div className="pips" style={{ top: 110, left: 16, right: 16 }} data-testid="phone-card-budget">
        <span className={over ? "bad" : ""}>
          {forceInvalid ? 8 : report.cost} / 6
        </span>
        <span>
          {picked.length} / 3 cards
        </span>
      </div>
      <div className="tray" style={{ top: 191 }} data-testid="phone-card-tray">
        {[0, 1, 2].map((i) => {
          const id = picked[i];
          const card = id ? arenaCard(id) : null;
          return (
            <button
              key={i}
              type="button"
              className="tray-slot"
              onClick={() => id && setDetail(id)}
              onContextMenu={(e) => {
                e.preventDefault();
                if (id) setDetail(id);
              }}
            >
              {card ? (
                <img
                  src={`/cards/arena/small/${card.id}.png`}
                  alt={card.name}
                  width={120}
                  height={168}
                  onError={(e) => {
                    e.currentTarget.style.visibility = "hidden";
                  }}
                />
              ) : (
                <span className="dim">Empty</span>
              )}
            </button>
          );
        })}
      </div>
      {revealed ? (
        <div style={{ position: "absolute", left: 16, right: 16, top: 400 }}>
          <Note kind="good">Both loadouts revealed. Cards locked for this series.</Note>
        </div>
      ) : null}
      {over ? (
        <div style={{ position: "absolute", left: 16, right: 16, top: 400, zIndex: 5 }}>
          <Note kind="bad">Over budget. Remove a card or swap for a cheaper one.</Note>
        </div>
      ) : null}
      <div className="abs phone-scroll" style={{ left: 0, right: 0, top: 423, bottom: 118 }}>
        {empty && state === "empty" ? (
          <div className="empty">
            <p>No cards in the tray yet.</p>
          </div>
        ) : (
          pool.map((card) => {
            const on = picked.includes(card.id);
            return (
              <div className="crow" key={card.id} data-testid={`phone-card-row-${card.id}`}>
                <img
                  src={`/cards/arena/small/${card.id}.png`}
                  alt=""
                  width={108}
                  height={64}
                  style={{ objectFit: "cover", width: 108, height: 64 }}
                />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <b>{card.name}</b>
                  <div className="dim" style={{ fontSize: 12 }}>
                    {card.rarity} · {card.cost ?? "?"} pts
                  </div>
                </div>
                <button
                  type="button"
                  className={`chip hit${on ? " on" : ""}`}
                  disabled={locked}
                  onClick={() => toggle(card.id)}
                  data-testid={`phone-card-toggle-${card.id}`}
                >
                  {on ? "In" : "Add"}
                </button>
              </div>
            );
          })
        )}
      </div>
      <Dock>
        <button
          type="button"
          className="btn pri"
          data-testid="phone-cards-lock"
          disabled={over || picked.length !== 3 || locked}
          onClick={lockAndGo}
        >
          {locked ? "Locked for series" : "Lock loadout"}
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
                  <img src={`/cards/arena/small/${card.id}.png`} alt={card.name} width={240} height={336} />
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
