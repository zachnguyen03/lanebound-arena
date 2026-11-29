import {
  championsForSlot,
  championSlot,
  draftPreview,
  selectStarters,
  setHumanPicks,
  type CareerSession,
} from "@lanebound/career";
import { SLOTS } from "@lanebound/match-contract";
import { useMemo, useState } from "react";
import { AppBar, Dock, HomeIndicator, Island, Note, StatusBar, Toast } from "../chrome";

const ROLE_LABEL: Record<string, string> = {
  top: "Top",
  jungle: "Jungle",
  mid: "Mid",
  adc: "ADC",
  support: "Support",
};

const FILTERS = ["All", "Top", "Jungle", "Mid", "ADC", "Support"] as const;

export function PhoneDraft({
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
  const preview = draftPreview(session);
  const starters = selectStarters(session.players, session.player_club_id);
  const lockedSeries = session.open_games.length > 0;
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("All");
  const [working, setWorking] = useState<(string | null)[]>(() => {
    if (session.human_picks?.length === 5) return [...session.human_picks];
    return preview.blue.map((s) => s.champion);
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [activeSlot, setActiveSlot] = useState(() => {
    const idx = working.findIndex((c) => !c);
    return idx >= 0 ? idx : 0;
  });
  const [toast, setToast] = useState<string | null>(null);

  const theirTurn = state === "their-turn";
  const loading = state === "loading";
  const error = state === "error";
  const emptyFilter = state === "empty-filter" || (filter === "Support" && false);
  const lockedOk = state === "locked" || (!!session.human_picks && session.human_picks.length === 5);

  const pool = useMemo(() => {
    const roles =
      filter === "All"
        ? (["top", "jungle", "mid", "adc", "support"] as const)
        : ([filter.toLowerCase() === "sup" ? "support" : filter.toLowerCase()] as const);
    const roleKey = filter === "All" ? null : filter === "Support" ? "support" : filter.toLowerCase();
    const groups = (roleKey
      ? [roleKey]
      : ["top", "jungle", "mid", "adc", "support"]) as Array<"top" | "jungle" | "mid" | "adc" | "support">;
    void roles;
    return groups.map((role) => ({
      role,
      champs: championsForSlot(role).filter((id) => !preview.locked_champions.includes(id)),
    }));
  }, [filter, preview.locked_champions]);

  const selectedMeta = selected
    ? { id: selected, slot: championSlot(selected), name: selected.replace(/(^|-)(\w)/g, (_, __, c) => c.toUpperCase()) }
    : null;

  function lockIn() {
    if (!selected || theirTurn || lockedSeries) return;
    const slot = activeSlot;
    const next = [...working];
    next[slot] = selected;
    setWorking(next);
    setToast(`Locked ${selectedMeta?.name ?? selected}`);
    const filled = next.every(Boolean);
    if (filled) {
      onSession(setHumanPicks(session, next as string[]));
    }
    const nextEmpty = next.findIndex((c) => !c);
    if (nextEmpty >= 0) setActiveSlot(nextEmpty);
    setSelected(null);
  }

  if (loading) {
    return (
      <div className="phone-screen" data-screen="02c-draft-loading" data-state="loading">
        <StatusBar />
        <Island />
        <AppBar title="Draft · Game 1" subtitle="Syncing picks…" onBack={onBack} />
        <div className="empty" style={{ top: 320 }}>
          <div className="spin" />
          <p className="dim">Loading draft</p>
        </div>
        <HomeIndicator />
      </div>
    );
  }

  if (error) {
    return (
      <div className="phone-screen" data-screen="02d-draft-error" data-state="error">
        <StatusBar />
        <Island />
        <AppBar title="Draft · Game 1" subtitle="Lost sync" onBack={onBack} />
        <div style={{ position: "absolute", left: 16, right: 16, top: 120 }}>
          <Note kind="bad">Draft sync failed. Reconnect or let the AI coach finish the pick.</Note>
        </div>
        <Dock>
          <button type="button" className="btn pri" onClick={onBack}>
            Reconnect
          </button>
        </Dock>
        <HomeIndicator />
      </div>
    );
  }

  const club = session.clubs.find((c) => c.id === session.player_club_id);

  return (
    <div
      className="phone-screen"
      data-screen={lockedOk ? "02f-draft-locked" : theirTurn ? "02b-draft-their-turn" : "02-draft-your-pick"}
      data-state={state ?? (lockedOk ? "locked" : "pick")}
    >
      <StatusBar />
      <Island />
      <AppBar
        title={`Draft · Game ${preview.game_index}`}
        subtitle={`Regular season · Day ${preview.fixture_id ? "4" : "—"} · Bo3`}
        onBack={onBack}
      />
      <div className={`turn ${theirTurn ? "red" : "blue"}`} style={{ top: 99 }}>
        <b className={theirTurn ? "red" : "blue"}>
          {lockedOk
            ? "Draft locked"
            : theirTurn
              ? "Their pick"
              : `Your pick · ${Math.min(working.filter(Boolean).length + 1, 5)} of 5`}
        </b>
        <span className="clk">0:24</span>
      </div>
      <div className="side" style={{ top: 139 }}>
        <span className="lab blue">{club?.tag ?? "JNR"}</span>
        {SLOTS.map((slot, i) => (
          <button
            key={slot}
            type="button"
            className={`slot${activeSlot === i ? " now" : ""}`}
            onClick={() => setActiveSlot(i)}
            data-testid={`draft-slot-${slot}`}
          >
            {working[i] ? (
              <img
                src={`/mobile/portraits/${working[i]}-44.png`}
                alt={working[i]!}
                width={44}
                height={44}
                onError={(e) => {
                  e.currentTarget.src = `/champions/${working[i]}/portrait.png`;
                }}
              />
            ) : null}
          </button>
        ))}
      </div>
      <div className="side" style={{ top: 195 }}>
        <span className="lab red">OPP</span>
        {SLOTS.map((slot) => (
          <div key={slot} className="slot" />
        ))}
      </div>
      <div className="abs" style={{ top: 295, left: 16, right: 0, display: "flex", gap: 8, overflow: "hidden" }}>
        {FILTERS.map((f) => (
          <button key={f} type="button" className={`chip hit${filter === f ? " on" : ""}`} onClick={() => setFilter(f)}>
            {f === "Support" ? "Sup" : f}
          </button>
        ))}
      </div>
      <div className="pool" style={{ top: 347, bottom: selected || lockedOk ? 228 : 120 }} data-testid="phone-draft-pool">
        {emptyFilter || (filter === "Support" && state === "empty-filter") ? (
          <div className="empty">
            <p>No Support left in the pool.</p>
          </div>
        ) : (
          pool.map((group) => (
            <div className="prow" key={group.role}>
              <span className="rl">{ROLE_LABEL[group.role]}</span>
              {group.champs.map((id) => {
                const taken = working.includes(id);
                const banned = preview.locked_champions.includes(id);
                return (
                  <button
                    key={id}
                    type="button"
                    className={`tile${selected === id ? " sel" : ""}${taken || banned ? " x" : ""}${banned ? " bn" : ""}`}
                    disabled={taken || banned || theirTurn || lockedSeries}
                    onClick={() => setSelected(id)}
                    data-testid={`draft-champ-${id}`}
                  >
                    <div className="im">
                      {selected === id ? <span className="ok">✓</span> : null}
                      <img
                        src={`/mobile/portraits/${id}-64.png`}
                        alt={id}
                        width={64}
                        height={64}
                        onError={(e) => {
                          e.currentTarget.src = `/champions/${id}/portrait.png`;
                        }}
                      />
                    </div>
                    <span className="nm">{id}</span>
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
      {selected || lockedOk ? (
        <div className="sheet" style={{ height: 228, zIndex: 12, boxShadow: "0 -12px 24px rgba(0,0,0,.5)" }}>
          {selectedMeta ? (
            <div style={{ display: "flex", gap: 12, padding: "16px 16px 0" }}>
              <img
                className="px"
                src={`/mobile/cardwin/${selectedMeta.id}.png`}
                srcSet={`/mobile/cardwin/${selectedMeta.id}.png 1x, /mobile/cardwin/${selectedMeta.id}@3x.png 3x`}
                width={222}
                height={102}
                alt=""
                style={{ width: 222, height: 102, outline: "1px solid var(--c-line-2)" }}
                onError={(e) => {
                  e.currentTarget.removeAttribute("srcset");
                  e.currentTarget.src = `/champions/${selectedMeta.id}/portrait.png`;
                }}
              />
              <div>
                <b className="disp" style={{ fontSize: 20 }}>
                  {selectedMeta.name}
                </b>
                <div className="dim">
                  {ROLE_LABEL[selectedMeta.slot ?? ""] ?? "—"} · for {starters[activeSlot]?.name ?? "starter"}
                </div>
              </div>
            </div>
          ) : (
            <div style={{ padding: 16 }}>
              <b>Draft locked</b>
              <p className="dim">Five champions ready for the series.</p>
            </div>
          )}
          <Dock>
            <button
              type="button"
              className="btn pri"
              data-testid="phone-draft-lock"
              disabled={theirTurn || lockedSeries || (!selected && !lockedOk)}
              onClick={() => {
                if (lockedOk && !selected) onContinue();
                else lockIn();
              }}
            >
              {lockedOk && !selected
                ? "Continue to cards"
                : theirTurn
                  ? "Wait for your turn"
                  : `Lock in ${selectedMeta?.name ?? ""}`}
            </button>
          </Dock>
        </div>
      ) : (
        <Dock>
          <button
            type="button"
            className="btn pri"
            disabled={!working.every(Boolean)}
            onClick={() => {
              if (working.every(Boolean)) {
                onSession(setHumanPicks(session, working as string[]));
                onContinue();
              }
            }}
          >
            {working.every(Boolean) ? "Continue to cards" : "Pick five champions"}
          </button>
        </Dock>
      )}
      {toast ? (
        <div style={{ position: "absolute", left: 16, right: 16, top: 110, zIndex: 30 }}>
          <Toast kind="good" onClose={() => setToast(null)}>
            {toast}
          </Toast>
        </div>
      ) : null}
      <HomeIndicator />
    </div>
  );
}
