import {
  championsForSlot,
  draftPreview,
  selectPicks,
  selectStarters,
  setHumanPicks,
  type CareerPlayer,
  type CareerSession,
} from "@lanebound/career";
import { SLOTS, type Slot } from "@lanebound/match-contract";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppBar, Dock, HomeIndicator, Island, Note, StatusBar, Toast } from "../chrome";
import { championDisplayName, championRoleLine, playerDisplayName, roleDisplayName } from "../names";

const FILTERS = ["All", "Top", "Jungle", "Mid", "ADC", "Support"] as const;
const ROLES: Slot[] = ["top", "jungle", "mid", "adc", "support"];

/** Classic pick batches after 2 bans each: B1, R2, B2, R2, B1. */
const PICK_BATCHES: { side: "human" | "opp"; count: number }[] = [
  { side: "human", count: 1 },
  { side: "opp", count: 2 },
  { side: "human", count: 2 },
  { side: "opp", count: 2 },
  { side: "human", count: 2 },
];

type Phase =
  | { kind: "ban"; side: "human" | "opp"; done: number; total: 2 }
  | { kind: "pick"; batch: number; done: number }
  | { kind: "locked" };

function nextEmpty(slots: (string | null)[]): number {
  return slots.findIndex((c) => !c);
}

function pickOne(starter: CareerPlayer, used: readonly string[]): string {
  return selectPicks([starter], used)[0]!;
}

function banOne(starters: readonly CareerPlayer[], used: readonly string[]): string {
  const usedSet = new Set(used);
  const ranked: { id: string; mastery: number }[] = [];
  for (const p of starters) {
    for (const [id, m] of Object.entries(p.mastery)) {
      if (!usedSet.has(id)) ranked.push({ id, mastery: m });
    }
  }
  ranked.sort((a, b) => a.mastery - b.mastery || (a.id < b.id ? -1 : 1));
  const choice = ranked[0]?.id ?? Object.keys(starters[0]?.mastery ?? {}).find((id) => !usedSet.has(id));
  if (!choice) throw new Error("no ban left");
  return choice;
}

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
  const fixture = session.schedule.find((f) => f.id === session.open_fixture_id) ??
    session.schedule.find((f) => !session.series.some((s) => s.fixture_id === f.id));
  const oppClubId = fixture
    ? fixture.team_ids[0] === session.player_club_id
      ? fixture.team_ids[1]
      : fixture.team_ids[0]
    : null;
  const oppStarters = oppClubId ? selectStarters(session.players, oppClubId) : starters;
  const club = session.clubs.find((c) => c.id === session.player_club_id);
  const oppClub = oppClubId ? session.clubs.find((c) => c.id === oppClubId) : null;
  const lockedSeries = session.open_games.length > 0;
  const fearless = preview.locked_champions;

  const loading = state === "loading";
  const error = state === "error";
  const forceTheir = state === "their-turn";
  const forceLocked = state === "locked" || (!!session.human_picks && session.human_picks.length === 5);
  const forceEmpty = state === "empty-filter";

  const [filter, setFilter] = useState<(typeof FILTERS)[number]>(forceEmpty ? "Support" : "All");
  const [humanPicks, setHumanPicksLocal] = useState<(string | null)[]>(() =>
    session.human_picks?.length === 5 ? [...session.human_picks] : [null, null, null, null, null],
  );
  const [oppPicks, setOppPicks] = useState<(string | null)[]>([null, null, null, null, null]);
  const [humanBans, setHumanBans] = useState<(string | null)[]>([null, null]);
  const [oppBans, setOppBans] = useState<(string | null)[]>([null, null]);
  const [phase, setPhase] = useState<Phase>(() => {
    if (forceLocked || (session.human_picks && session.human_picks.length === 5)) return { kind: "locked" };
    if (forceTheir) return { kind: "pick", batch: 1, done: 0 };
    return { kind: "ban", side: "human", done: 0, total: 2 };
  });
  const [selected, setSelected] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [clock, setClock] = useState(24);
  const oppBusy = useRef(false);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 1800);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Proof states: seed a mid-draft or locked board so ?state= matches 02b/02f.
  useEffect(() => {
    if (forceLocked && !humanPicks.every(Boolean)) {
      try {
        const picks = selectPicks(starters, fearless);
        setHumanPicksLocal(picks);
        const opp = selectPicks(oppStarters, [...fearless, ...picks]);
        setOppPicks(opp);
        setHumanBans([picks[0] ? fearless[0] ?? "brannoch" : "brannoch", "tolle"]);
        setOppBans(["helvar", "mirren"]);
        setPhase({ kind: "locked" });
      } catch {
        /* ignore */
      }
    } else if (forceTheir && humanPicks.every((p) => !p)) {
      try {
        const first = pickOne(starters[0]!, fearless);
        setHumanPicksLocal([first, null, null, null, null]);
        setHumanBans(["brannoch", "tolle"]);
        setOppBans(["helvar", "mirren"]);
        const o0 = pickOne(oppStarters[0]!, [...fearless, first, "brannoch", "tolle", "helvar", "mirren"]);
        const o1 = pickOne(oppStarters[1]!, [...fearless, first, o0, "brannoch", "tolle", "helvar", "mirren"]);
        setOppPicks([o0, o1, null, null, null]);
        setPhase({ kind: "pick", batch: 1, done: 0 });
      } catch {
        /* ignore */
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forceLocked, forceTheir]);

  const usedAll = useMemo(() => {
    const ids = [
      ...humanPicks.filter(Boolean),
      ...oppPicks.filter(Boolean),
      ...humanBans.filter(Boolean),
      ...oppBans.filter(Boolean),
      ...fearless,
    ] as string[];
    return new Set(ids);
  }, [humanPicks, oppPicks, humanBans, oppBans, fearless]);

  const theirTurn =
    forceTheir ||
    (phase.kind === "ban" && phase.side === "opp") ||
    (phase.kind === "pick" && PICK_BATCHES[phase.batch]?.side === "opp");
  const lockedOk = forceLocked || phase.kind === "locked";

  const pool = useMemo(() => {
    const roleKey =
      filter === "All" ? null : filter === "Support" ? "support" : (filter.toLowerCase() as Slot);
    const groups = (roleKey ? [roleKey] : ROLES) as Slot[];
    return groups.map((role) => ({
      role,
      champs: championsForSlot(role),
    }));
  }, [filter]);

  const filteredEmpty =
    forceEmpty ||
    (filter !== "All" &&
      pool.every((g) => g.champs.every((id) => usedAll.has(id) || fearless.includes(id))));

  useEffect(() => {
    if (loading || error || lockedOk || lockedSeries) return;
    const id = window.setInterval(() => setClock((c) => Math.max(0, c - 1)), 1000);
    return () => window.clearInterval(id);
  }, [loading, error, lockedOk, lockedSeries]);

  /** Opponent ban / pick automation using selectPicks / mastery. */
  useEffect(() => {
    if (loading || error || lockedOk || lockedSeries || forceTheir) return;
    if (!theirTurn || oppBusy.current) return;
    oppBusy.current = true;
    const t = window.setTimeout(() => {
      try {
        if (phase.kind === "ban" && phase.side === "opp") {
          const used = [
            ...humanBans.filter(Boolean),
            ...oppBans.filter(Boolean),
            ...fearless,
          ] as string[];
          const ban = banOne(oppStarters, used);
          const next = [...oppBans];
          const slot = next.findIndex((b) => !b);
          if (slot >= 0) next[slot] = ban;
          setOppBans(next);
          const done = phase.done + 1;
          if (done >= 2) {
            setPhase({ kind: "pick", batch: 0, done: 0 });
            setClock(24);
          } else {
            setPhase({ kind: "ban", side: "opp", done, total: 2 });
          }
          setToast(`${oppClub?.name ?? "Opponent"} banned ${championDisplayName(ban)}`);
        } else if (phase.kind === "pick") {
          const batch = PICK_BATCHES[phase.batch];
          if (batch?.side === "opp") {
            const used = [
              ...humanPicks.filter(Boolean),
              ...oppPicks.filter(Boolean),
              ...humanBans.filter(Boolean),
              ...oppBans.filter(Boolean),
              ...fearless,
            ] as string[];
            const slot = nextEmpty(oppPicks);
            if (slot >= 0) {
              const champ = pickOne(oppStarters[slot]!, used);
              const next = [...oppPicks];
              next[slot] = champ;
              setOppPicks(next);
              const done = phase.done + 1;
              if (done >= batch.count) {
                const nextBatch = phase.batch + 1;
                if (nextBatch >= PICK_BATCHES.length) {
                  finalize(humanPicks);
                } else {
                  setPhase({ kind: "pick", batch: nextBatch, done: 0 });
                  setClock(24);
                }
              } else {
                setPhase({ kind: "pick", batch: phase.batch, done });
              }
              setToast(`${oppClub?.tag ?? "OPP"} locked ${championDisplayName(champ)}`);
            }
          }
        }
      } finally {
        oppBusy.current = false;
      }
    }, 650);
    return () => {
      window.clearTimeout(t);
      oppBusy.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional phase-driven AI step
  }, [phase, theirTurn, loading, error, lockedOk]);

  function finalize(picks: (string | null)[]) {
    if (!picks.every(Boolean)) return;
    try {
      onSession(setHumanPicks(session, picks as string[]));
      setPhase({ kind: "locked" });
      setSelected(null);
      setToast("Draft locked");
    } catch (e) {
      setToast(e instanceof Error ? e.message : "Could not lock draft");
    }
  }

  function lockIn() {
    if (!selected || theirTurn || lockedSeries || lockedOk) return;
    if (phase.kind === "ban" && phase.side === "human") {
      const next = [...humanBans];
      const slot = next.findIndex((b) => !b);
      if (slot < 0) return;
      next[slot] = selected;
      setHumanBans(next);
      setToast(`Banned ${championDisplayName(selected)}`);
      setSelected(null);
      const done = phase.done + 1;
      if (done >= 2) {
        setPhase({ kind: "ban", side: "opp", done: 0, total: 2 });
        setClock(17);
      } else {
        setPhase({ kind: "ban", side: "human", done, total: 2 });
      }
      return;
    }
    if (phase.kind === "pick") {
      const batch = PICK_BATCHES[phase.batch];
      if (!batch || batch.side !== "human") return;
      const slot = nextEmpty(humanPicks);
      if (slot < 0) return;
      const next = [...humanPicks];
      next[slot] = selected;
      setHumanPicksLocal(next);
      setToast(`Locked ${championDisplayName(selected)}`);
      setSelected(null);
      const done = phase.done + 1;
      if (done >= batch.count) {
        const nextBatch = phase.batch + 1;
        if (nextBatch >= PICK_BATCHES.length) {
          finalize(next);
        } else {
          setPhase({ kind: "pick", batch: nextBatch, done: 0 });
          setClock(24);
        }
      } else {
        setPhase({ kind: "pick", batch: phase.batch, done });
      }
    }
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

  const turnLabel = (() => {
    if (lockedOk) return { text: "Draft locked", cls: "good", right: "Tactics next" };
    if (phase.kind === "ban" && phase.side === "human") {
      return { text: `Your ban · ${phase.done + 1} of ${phase.total}`, cls: "blue", right: clockFmt(clock) };
    }
    if (phase.kind === "ban" && phase.side === "opp") {
      return { text: `${oppClub?.name ?? "Opponent"} banning…`, cls: "red", right: clockFmt(clock) };
    }
    if (theirTurn) {
      return { text: `${oppClub?.name ?? "Opponent"} picking…`, cls: "red", right: clockFmt(clock) };
    }
    if (phase.kind === "pick") {
      const batch = PICK_BATCHES[phase.batch]!;
      const n = Math.min(phase.done + 1, batch.count);
      return { text: `Your pick · ${n} of ${batch.count}`, cls: "blue", right: clockFmt(clock) };
    }
    return { text: "Draft", cls: "blue", right: clockFmt(clock) };
  })();

  const activeHumanSlot = phase.kind === "pick" && !theirTurn ? nextEmpty(humanPicks) : -1;
  const activeOppSlot = phase.kind === "pick" && theirTurn ? nextEmpty(oppPicks) : -1;
  const sheetOpen = !!selected || lockedOk || theirTurn;

  return (
    <div
      className="phone-screen"
      data-screen={lockedOk ? "02f-draft-locked" : theirTurn ? "02b-draft-their-turn" : "02-draft-your-pick"}
      data-state={state ?? (lockedOk ? "locked" : theirTurn ? "their-turn" : "pick")}
    >
      <StatusBar />
      <Island />
      <AppBar
        title={`Draft · Game ${preview.game_index}`}
        subtitle={`Regular season · Day ${preview.fixture_id ? session.series.length + 1 : 1} · Bo3 · series ${seriesScore(session)}`}
        onBack={onBack}
      />
      <div className={`turn ${turnLabel.cls}`} style={{ top: 99 }}>
        <b className={turnLabel.cls}>{turnLabel.text}</b>
        <span className={lockedOk ? "dim" : "clk"}>{turnLabel.right}</span>
      </div>
      <div className="side" style={{ top: 139 }}>
        <span className="lab blue">{club?.tag ?? "JNR"}</span>
        {SLOTS.map((slot, i) => (
          <div key={slot} className={`slot${activeHumanSlot === i ? " now" : ""}`} data-testid={`draft-slot-${slot}`}>
            {humanPicks[i] ? (
              <img
                src={`/mobile/portraits/${humanPicks[i]}-44.png`}
                alt={championDisplayName(humanPicks[i]!)}
                width={44}
                height={44}
                onError={(e) => {
                  e.currentTarget.src = `/champions/${humanPicks[i]}/portrait.png`;
                }}
              />
            ) : null}
          </div>
        ))}
        <span style={{ width: 6 }} />
        {[0, 1].map((i) => (
          <div key={i} className="ban">
            {humanBans[i] ? (
              <img src={`/mobile/portraits/${humanBans[i]}-24.png`} alt="" width={24} height={24} />
            ) : null}
          </div>
        ))}
      </div>
      <div className="side" style={{ top: 195 }}>
        <span className="lab red">{oppClub?.tag ?? "OPP"}</span>
        {SLOTS.map((slot, i) => (
          <div key={slot} className={`slot${activeOppSlot === i ? " now" : ""}`}>
            {oppPicks[i] ? (
              <img
                src={`/mobile/portraits/${oppPicks[i]}-44.png`}
                alt={championDisplayName(oppPicks[i]!)}
                width={44}
                height={44}
                onError={(e) => {
                  e.currentTarget.src = `/champions/${oppPicks[i]}/portrait.png`;
                }}
              />
            ) : null}
          </div>
        ))}
        <span style={{ width: 6 }} />
        {[0, 1].map((i) => (
          <div key={i} className="ban">
            {oppBans[i] ? (
              <img src={`/mobile/portraits/${oppBans[i]}-24.png`} alt="" width={24} height={24} />
            ) : null}
          </div>
        ))}
      </div>
      <div
        className="abs"
        style={{
          top: 251,
          left: 16,
          right: 16,
          height: 40,
          display: "flex",
          alignItems: "center",
          gap: 8,
          fontSize: 12,
          lineHeight: "14px",
          borderTop: "1px solid var(--c-line)",
          borderBottom: "1px solid var(--c-line)",
        }}
      >
        <span className="cap">Their cards</span>
        <span style={{ flex: 1, minWidth: 0 }}>Contest Fury · Last Orders · Clear Speed</span>
        <span aria-hidden>›</span>
      </div>
      <div className="abs" style={{ top: 295, left: 16, right: 0, display: "flex", gap: 8, overflow: "hidden" }}>
        {FILTERS.map((f) => (
          <button
            key={f}
            type="button"
            className={`chip hit${filter === f ? " on" : ""}`}
            onClick={() => setFilter(f)}
          >
            {f === "Support" ? "Supp" : f}
          </button>
        ))}
      </div>
      <div
        className="pool"
        style={{ top: 347, bottom: sheetOpen ? 228 : 120 }}
        data-testid="phone-draft-pool"
      >
        {filteredEmpty ? (
          <div className="empty" data-screen-state="empty-filter">
            <p>No Support left in the pool.</p>
          </div>
        ) : (
          pool.map((group) => (
            <div className="prow" key={group.role}>
              <span className="rl">{roleDisplayName(group.role)}</span>
              {group.champs.map((id) => {
                const takenHuman = humanPicks.includes(id);
                const takenOpp = oppPicks.includes(id);
                const banned =
                  humanBans.includes(id) || oppBans.includes(id) || fearless.includes(id);
                const taken = takenHuman || takenOpp || banned;
                const tag = takenHuman
                  ? club?.tag ?? "JNR"
                  : takenOpp
                    ? oppClub?.tag ?? "OPP"
                    : fearless.includes(id)
                      ? "G1"
                      : null;
                return (
                  <button
                    key={id}
                    type="button"
                    className={`tile${selected === id ? " sel" : ""}${taken ? " x" : ""}${banned ? " bn" : ""}`}
                    disabled={taken || theirTurn || lockedSeries || lockedOk}
                    onClick={() => setSelected(id)}
                    data-testid={`draft-champ-${id}`}
                  >
                    <div className="im">
                      {tag ? (
                        <span className={`tg ${takenHuman ? "b" : takenOpp ? "r" : "n"}`}>{tag}</span>
                      ) : null}
                      {selected === id ? <span className="ok">✓</span> : null}
                      <img
                        src={`/mobile/portraits/${id}-64.png`}
                        alt={championDisplayName(id)}
                        width={64}
                        height={64}
                        onError={(e) => {
                          e.currentTarget.src = `/champions/${id}/portrait.png`;
                        }}
                      />
                    </div>
                    <span className="nm">{championDisplayName(id)}</span>
                  </button>
                );
              })}
            </div>
          ))
        )}
      </div>
      {sheetOpen ? (
        <div className="sheet" style={{ height: 228, zIndex: 12, boxShadow: "0 -12px 24px rgba(0,0,0,.5)" }}>
          {selected ? (
            <div style={{ display: "flex", gap: 12, padding: "12px 16px 0" }}>
              <img
                className="px"
                src={`/mobile/cardwin/${selected}.png`}
                srcSet={`/mobile/cardwin/${selected}.png 1x, /mobile/cardwin/${selected}@3x.png 3x`}
                width={222}
                height={102}
                alt=""
                style={{ width: 222, height: 102, outline: "1px solid var(--c-line-2)" }}
                onError={(e) => {
                  e.currentTarget.removeAttribute("srcset");
                  e.currentTarget.src = `/champions/${selected}/portrait.png`;
                }}
              />
              <div style={{ minWidth: 0 }}>
                <div className="disp" style={{ fontSize: 22, lineHeight: 1 }}>
                  {championDisplayName(selected)}
                </div>
                <div className="dim" style={{ fontSize: 12, marginTop: 4 }}>
                  {championRoleLine(selected)}
                </div>
                <div className="cap" style={{ marginTop: 8 }}>
                  For{" "}
                  {playerDisplayName(
                    starters[Math.max(0, nextEmpty(humanPicks) === -1 ? 0 : nextEmpty(humanPicks))]!,
                    Math.max(0, nextEmpty(humanPicks)),
                  )}
                </div>
              </div>
            </div>
          ) : theirTurn ? (
            <div style={{ padding: 16, display: "flex", gap: 10, alignItems: "center" }}>
              <div className="spin" />
              <div>
                <b>{oppClub?.name ?? "Opponent"} are picking.</b>
                <p className="dim">You can browse. Lock stays disabled until your turn.</p>
              </div>
            </div>
          ) : (
            <div style={{ padding: 16 }}>
              <b className="good">Draft locked</b>
              <p className="dim">Five champions ready for the series.</p>
            </div>
          )}
          <Dock>
            <button
              type="button"
              className={`btn pri${theirTurn && !lockedOk ? " off" : ""}`}
              data-testid="phone-draft-lock"
              disabled={theirTurn || lockedSeries || (!selected && !lockedOk)}
              onClick={() => {
                if (lockedOk && !selected) onContinue();
                else lockIn();
              }}
            >
              {lockedOk && !selected
                ? "Tactics · Start match"
                : theirTurn
                  ? "Wait for your turn"
                  : phase.kind === "ban"
                    ? `Ban ${selected ? championDisplayName(selected) : ""}`
                    : `Lock in ${selected ? championDisplayName(selected) : ""}`}
            </button>
          </Dock>
        </div>
      ) : (
        <Dock>
          <button type="button" className="btn pri off" disabled>
            {phase.kind === "ban" ? "Select a ban" : "Select a champion"}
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

function clockFmt(s: number): string {
  return `0:${String(s).padStart(2, "0")}`;
}

function seriesScore(session: CareerSession): string {
  if (!session.open_fixture_id && session.open_games.length === 0) return "0–0";
  const blue = session.open_games.filter((g) => g.winner === "blue").length;
  const red = session.open_games.filter((g) => g.winner === "red").length;
  return `${blue}–${red}`;
}
