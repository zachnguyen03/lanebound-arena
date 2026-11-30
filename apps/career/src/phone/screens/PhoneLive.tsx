import {
  arenaCard,
  draftPreview,
  latestMap,
  playNextMap,
  selectStarters,
  setPreset,
  type CareerSession,
} from "@lanebound/career";
import { SANDBOX_CONSTANTS } from "@sim/cadence";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppBar, Dock, HomeIndicator, Island, Note, StatusBar } from "../chrome";
import { championDisplayName, playerDisplayName } from "../names";

type LivePhase = "loading" | "playing" | "queued" | "error" | "end";

const SCORE_TO_WIN = SANDBOX_CONSTANTS.SCORE_TO_WIN ?? 28;

/** Map fake first-to-10 scores onto the shared three-points target for display. */
function toPoints(score: number): number {
  return Math.round((score / 10) * SCORE_TO_WIN);
}

export function PhoneLive({
  session,
  state,
  onSession,
  onBack,
  onHome,
}: {
  session: CareerSession;
  state?: string | null;
  onSession: (s: CareerSession) => void;
  onBack: () => void;
  onHome: () => void;
}) {
  const forced = state as LivePhase | "default" | null | undefined;
  const [phase, setPhase] = useState<LivePhase>(() => {
    if (forced === "loading" || forced === "error" || forced === "queued" || forced === "end") return forced;
    if (latestMap(session) && forced !== "playing") return "end";
    return "loading";
  });
  const [clock, setClock] = useState(134);
  const [ourScore, setOurScore] = useState(0);
  const [theirScore, setTheirScore] = useState(0);
  const [tactic, setTactic] = useState(session.human_preset);
  const [queuedTactic, setQueuedTactic] = useState<typeof tactic | null>(null);
  const [teamTab, setTeamTab] = useState<"us" | "them">("us");
  const [speed, setSpeed] = useState(2);
  const started = useRef(false);
  const finishing = useRef(false);
  const preview = draftPreview(session);
  const club = session.clubs.find((c) => c.id === session.player_club_id);
  const starters = selectStarters(session.players, session.player_club_id);
  const last = latestMap(session);
  const fixture =
    session.schedule.find((f) => f.id === session.open_fixture_id) ??
    session.schedule.find((f) => !session.series.some((s) => s.fixture_id === f.id));
  const oppId = fixture
    ? fixture.team_ids[0] === session.player_club_id
      ? fixture.team_ids[1]
      : fixture.team_ids[0]
    : null;
  const opp = oppId ? session.clubs.find((c) => c.id === oppId) : null;

  const finishMap = useCallback(() => {
    if (finishing.current) return;
    finishing.current = true;
    try {
      const next = playNextMap(session);
      onSession(next);
      const map = latestMap(next);
      if (map) {
        setOurScore(toPoints(map.score_blue));
        setTheirScore(toPoints(map.score_red));
      } else {
        setOurScore(SCORE_TO_WIN);
        setTheirScore(Math.round(SCORE_TO_WIN * 0.68));
      }
      setPhase("end");
    } catch {
      setPhase("error");
      finishing.current = false;
    }
  }, [onSession, session]);

  useEffect(() => {
    if (forced === "loading" || forced === "error" || forced === "end" || forced === "queued") return;
    if (started.current) return;
    started.current = true;
    setPhase("loading");
    const t = window.setTimeout(() => {
      setPhase("playing");
      let tick = 0;
      const iv = window.setInterval(() => {
        tick += 1;
        setClock((c) => Math.max(0, c - speed));
        setOurScore((s) => Math.min(SCORE_TO_WIN - 1, s + (tick % 3 === 0 ? 1 : 0)));
        setTheirScore((s) => Math.min(SCORE_TO_WIN - 1, s + (tick % 4 === 0 ? 1 : 0)));
        if (tick >= 10) {
          window.clearInterval(iv);
          finishMap();
        }
      }, 400);
    }, 500);
    return () => window.clearTimeout(t);
  }, [finishMap, forced, speed]);

  function queueTactic(id: typeof tactic) {
    if (phase !== "playing" && phase !== "queued") return;
    setQueuedTactic(id);
    setPhase("queued");
  }

  function applyQueued() {
    if (!queuedTactic) return;
    try {
      onSession(setPreset(session, queuedTactic));
      setTactic(queuedTactic);
      setQueuedTactic(null);
      setPhase("playing");
    } catch {
      setTactic(queuedTactic);
      setQueuedTactic(null);
      setPhase("playing");
    }
  }

  if (phase === "loading" || forced === "loading") {
    return (
      <div className="phone-screen" data-screen="04c-live-loading" data-state="loading">
        <StatusBar />
        <Island />
        <div className="empty" style={{ top: 300 }}>
          <div className="spin" />
          <p className="dim">Starting map…</p>
        </div>
        <HomeIndicator />
      </div>
    );
  }

  if (phase === "error" || forced === "error") {
    return (
      <div className="phone-screen" data-screen="04d-live-error" data-state="error">
        <StatusBar />
        <Island />
        <AppBar title="Live" subtitle="Sim stalled" onBack={onBack} />
        <div style={{ position: "absolute", left: 16, right: 16, top: 120 }}>
          <Note kind="bad">Sim stalled at 2:14. Restart from here or skip the map.</Note>
        </div>
        <Dock>
          <button type="button" className="btn pri" onClick={() => setPhase("loading")}>
            Restart from 2:14
          </button>
          <button
            type="button"
            className="btn sec"
            onClick={() => {
              try {
                onSession(playNextMap(session));
                setPhase("end");
              } catch {
                setPhase("error");
              }
            }}
          >
            Skip
          </button>
        </Dock>
        <HomeIndicator />
      </div>
    );
  }

  if (phase === "end" || forced === "end") {
    const humanBlue = fixture ? fixture.team_ids[0] === session.player_club_id : true;
    const won = last
      ? humanBlue
        ? last.winner === "blue"
        : last.winner === "red"
      : ourScore >= theirScore;
    const us = last ? toPoints(humanBlue ? last.score_blue : last.score_red) : ourScore || SCORE_TO_WIN;
    const them = last ? toPoints(humanBlue ? last.score_red : last.score_blue) : theirScore || Math.round(SCORE_TO_WIN * 0.68);
    const leadUs = session.open_games.filter((g) => g.winner === (humanBlue ? "blue" : "red")).length;
    const leadThem = session.open_games.filter((g) => g.winner === (humanBlue ? "red" : "blue")).length;
    return (
      <div className="phone-screen" data-screen="04e-live-end" data-state="end">
        <StatusBar />
        <Island />
        <div className="clu end-clu" style={{ left: 8, top: "calc(env(safe-area-inset-top, 47px))", width: 374, height: 72 }}>
          <span className="tag blue">{club?.tag ?? "JNR"}</span>
          <span className="sc b">{us}</span>
          <div className="well">
            <span className="clk" style={{ fontSize: 16 }}>
              {won ? `${club?.tag ?? "JNR"} WINS` : `${opp?.tag ?? "OPP"} WINS`}
            </span>
            <span className="tgt">FIRST TO {SCORE_TO_WIN}</span>
            <span className="dim" style={{ fontSize: 11 }}>
              GAME {session.open_games.length || 1} · BO3 · {leadUs}–{leadThem}
            </span>
          </div>
          <span className="sc r">{them}</span>
          <span className="tag red">{opp?.tag ?? "OPP"}</span>
        </div>
        <div
          className="vp"
          style={{
            left: 0,
            top: 125,
            width: 390,
            height: 200,
            background: "#06080C",
            backgroundImage: "url(/mobile/scene-fight-1x.png)",
            backgroundSize: "auto 200px",
            backgroundPosition: "center",
            imageRendering: "pixelated",
          }}
        />
        <div className="abs" style={{ left: 16, right: 16, top: 340, display: "flex", gap: 8 }}>
          {session.loadout.map((slot) => {
            const card = arenaCard(slot.id);
            return (
              <div key={slot.id} className="cchip" style={{ flex: 1, maxWidth: "none" }}>
                <img src={`/cards/arena/small/${slot.id}.png`} alt="" width={32} height={32} />
                <div>
                  <div>{card?.name ?? championDisplayName(slot.id)}</div>
                  <div className="good" style={{ fontSize: 12 }}>
                    Fired
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <div className="panel" style={{ position: "absolute", left: 16, right: 16, top: 420, padding: 12 }}>
          <div className="cap">
            GAME {session.open_games.length || 1} · {(club?.name ?? "Juniper Rush").toUpperCase()} LEAD {leadUs}–{leadThem}
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 8 }}>
            <span>Takedowns</span>
            <span className="mono">
              {last ? `${Math.round(last.score_blue * 1.7)} – ${Math.round(last.score_red * 1.2)}` : "17 – 12"}
            </span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
            <span>Zone ticks</span>
            <span className="mono">9 – 6</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", marginTop: 4 }}>
            <span>Player of the game</span>
            <span>
              {starters[0] ? playerDisplayName(starters[0], 0) : "—"} ·{" "}
              {preview.blue[0] ? championDisplayName(preview.blue[0].champion) : "—"}
            </span>
          </div>
        </div>
        <Dock>
          <button type="button" className="btn pri" data-testid="phone-live-home" onClick={onHome}>
            Recap
          </button>
          <button type="button" className="btn sec" onClick={onHome}>
            Lineup for Game 2
          </button>
        </Dock>
        <HomeIndicator />
      </div>
    );
  }

  const mm = String(Math.floor(clock / 60));
  const ss = String(clock % 60).padStart(2, "0");
  const rows = preview.blue.length
    ? preview.blue
    : starters.map((p, i) => ({
        player_id: p.id,
        name: p.name,
        slot: p.primary_slot,
        champion: session.human_picks?.[i] ?? "vashti",
      }));

  return (
    <div
      className="phone-screen"
      data-screen={phase === "queued" || forced === "queued" ? "04b-live-queued" : "04-live"}
      data-state={phase}
    >
      <StatusBar />
      <Island />
      <div
        className="clu"
        style={{
          left: 8,
          top: "max(53px, calc(env(safe-area-inset-top, 47px) + 6px))",
          width: 374,
          height: 64,
        }}
        data-testid="phone-live-cluster"
      >
        <div className="id">
          <span className="tag blue">{club?.tag ?? "JNR"}</span>
          <span className="tac blue">{tacticLabel(tactic)} 0</span>
        </div>
        <span className="sc b">{ourScore}</span>
        <div className="well">
          <span className="clk">
            {mm}:{ss}
          </span>
          <span className="tgt">TO {SCORE_TO_WIN}</span>
        </div>
        <span className="sc r">{theirScore}</span>
        <div className="id" style={{ alignItems: "flex-end" }}>
          <span className="tag red">{opp?.tag ?? "OPP"}</span>
          <span className="tac red">HUNT +1</span>
        </div>
      </div>
      <div
        className="vp"
        data-testid="phone-live-map"
        style={{
          left: 0,
          top: 125,
          width: 390,
          height: 256,
          background: "#06080C",
          backgroundImage: "url(/mobile/scene-fight-1x.png)",
          backgroundSize: "auto 256px",
          backgroundPosition: "center",
          imageRendering: "pixelated",
        }}
      />
      <div className="abs" style={{ left: 16, right: 16, top: 385, display: "flex", gap: 8 }}>
        {session.loadout.map((slot, i) => {
          const card = arenaCard(slot.id);
          const fired = i === 0;
          return (
            <div
              key={slot.id}
              className={`cchip${fired ? " fired" : ""}`}
              data-testid={`phone-live-card-${slot.id}`}
              style={{ flex: 1, maxWidth: "none" }}
            >
              <img src={`/cards/arena/small/${slot.id}.png`} alt="" width={32} height={32} />
              <div>
                <div style={{ lineHeight: 1.15 }}>{card?.name ?? "Card"}</div>
                <div className={fired ? "good" : "dim"} style={{ fontSize: 12 }}>
                  {fired ? "Fired · 38 s" : "Waiting"}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      <div className="seg team-tabs" style={{ left: 16, right: 16, top: 443 }} data-testid="phone-live-teams">
        <button type="button" className={teamTab === "us" ? "on" : ""} onClick={() => setTeamTab("us")}>
          {club?.name ?? "Juniper Rush"}
        </button>
        <button type="button" className={teamTab === "them" ? "on" : ""} onClick={() => setTeamTab("them")}>
          {opp?.name ?? "Opponent"}
        </button>
      </div>
      <div className="abs" style={{ left: 16, right: 16, top: 493, bottom: 150, overflow: "auto" }}>
        {(teamTab === "us" ? rows : rows).map((slot, i) => {
          const player = starters.find((s) => s.id === slot.player_id) ?? starters[i];
          return (
            <div className="urow" key={slot.player_id}>
              <img
                src={`/mobile/portraits/${slot.champion}-44.png`}
                alt=""
                width={44}
                height={44}
                onError={(e) => {
                  e.currentTarget.src = `/champions/${slot.champion}/portrait.png`;
                }}
              />
              <div style={{ flex: 1, minWidth: 0 }}>
                <b>
                  {player ? playerDisplayName(player, i) : "Starter"} · {championDisplayName(slot.champion)}
                </b>
                <div className="hp" />
              </div>
              <span className="lv">L{4 + (i % 3)}</span>
              <span className="ult">R READY</span>
            </div>
          );
        })}
      </div>
      {(phase === "queued" || forced === "queued") && queuedTactic ? (
        <div style={{ position: "absolute", left: 16, right: 16, top: 560, zIndex: 6 }}>
          <Note kind="info">
            {tacticLabel(queuedTactic)} queued — starts at next reset.{" "}
            <button type="button" className="btn ghost" onClick={applyQueued}>
              Apply now (lab)
            </button>
          </Note>
        </div>
      ) : null}
      <div className="live-dock" data-testid="phone-live-dock">
        <div className="dim" style={{ fontSize: 12, marginBottom: 6 }}>
          Plan · changes apply at the next reset
        </div>
        <div className="seg" style={{ position: "relative", left: 0, right: 0 }} data-testid="phone-live-tactics">
          {(
            [
              ["hold", "Hold the Pit"],
              ["hunt", "Hunt"],
              ["starve", "Starve"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={`${tactic === id ? "on" : ""}${queuedTactic === id ? " q" : ""}`}
              onClick={() => queueTactic(id)}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="live-controls">
          <div className="seg speed">
            <button type="button" aria-label="Pause">
              ❚❚
            </button>
            {[1, 2, 4].map((n) => (
              <button key={n} type="button" className={speed === n ? "on" : ""} onClick={() => setSpeed(n)}>
                {n}x
              </button>
            ))}
          </div>
          <button type="button" className="btn pri skip" data-testid="phone-live-skip-end" onClick={finishMap}>
            Skip to end
          </button>
        </div>
      </div>
      <HomeIndicator />
    </div>
  );
}

function tacticLabel(id: string): string {
  if (id === "hold") return "HOLD";
  if (id === "hunt") return "HUNT";
  if (id === "starve") return "STARVE";
  return id.toUpperCase();
}
