import { draftPreview, latestMap, playNextMap, setPreset, type CareerSession } from "@lanebound/career";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppBar, Dock, HomeIndicator, Island, Note, StatusBar } from "../chrome";

type LivePhase = "loading" | "playing" | "queued" | "error" | "end";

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
  const [clock, setClock] = useState(0);
  const [tactic, setTactic] = useState(session.human_preset);
  const [queuedTactic, setQueuedTactic] = useState<typeof tactic | null>(null);
  const started = useRef(false);
  const finishing = useRef(false);
  const preview = draftPreview(session);
  const club = session.clubs.find((c) => c.id === session.player_club_id);
  const last = latestMap(session);

  const finishMap = useCallback(() => {
    if (finishing.current) return;
    finishing.current = true;
    try {
      const next = playNextMap(session);
      onSession(next);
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
        setClock(tick);
        if (tick >= 8) {
          window.clearInterval(iv);
          finishMap();
        }
      }, 400);
    }, 500);
    return () => window.clearTimeout(t);
  }, [finishMap, forced]);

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
      /* series may already be locked after first map */
      setTactic(queuedTactic);
      setQueuedTactic(null);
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
    const fixture = session.schedule.find((f) => f.id === session.open_fixture_id) ??
      session.series[session.series.length - 1];
    const humanBlue =
      fixture && "team_ids" in fixture
        ? fixture.team_ids[0] === session.player_club_id
        : true;
    const won = last ? (humanBlue ? last.winner === "blue" : last.winner === "red") : false;
    return (
      <div className="phone-screen" data-screen="04e-live-end" data-state="end">
        <StatusBar />
        <Island />
        <AppBar title="Map complete" subtitle={won ? "Victory" : "Defeat"} onBack={onHome} />
        <div style={{ position: "absolute", left: 16, right: 16, top: 140 }}>
          <h2 className="disp">{won ? "You took the map" : "Map lost"}</h2>
          <p className="dim">
            {last ? `Score ${last.score_blue}–${last.score_red}` : "Result saved."}
          </p>
        </div>
        <Dock>
          <button type="button" className="btn pri" data-testid="phone-live-home" onClick={onHome}>
            Back to home
          </button>
        </Dock>
        <HomeIndicator />
      </div>
    );
  }

  const mm = String(Math.floor(clock / 10)).padStart(1, "0");
  const ss = String((clock * 6) % 60).padStart(2, "0");

  return (
    <div
      className="phone-screen"
      data-screen={phase === "queued" || forced === "queued" ? "04b-live-queued" : "04-live"}
      data-state={phase}
    >
      <StatusBar />
      <Island />
      <div className="clu" style={{ left: 8, top: 53, width: 374, height: 64 }} data-testid="phone-live-cluster">
        <span className="tag blue">{club?.tag ?? "JNR"}</span>
        <span className="sc b">0</span>
        <div className="well">
          <span className="clk">
            {mm}:{ss}
          </span>
          <span className="tgt">FIRST TO 10</span>
        </div>
        <span className="sc r">0</span>
        <span className="tag red">OPP</span>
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
        {session.loadout.map((slot) => (
          <div key={slot.id} className="cchip" data-testid={`phone-live-card-${slot.id}`}>
            <img src={`/cards/arena/small/${slot.id}.png`} alt="" width={32} height={32} />
            <span>{slot.id}</span>
          </div>
        ))}
      </div>
      <div className="seg" style={{ left: 16, right: 16, top: 443 }} data-testid="phone-live-tactics">
        {(
          [
            ["hold", "Hold"],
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
      {(phase === "queued" || forced === "queued") && queuedTactic ? (
        <div style={{ position: "absolute", left: 16, right: 16, top: 500 }}>
          <Note kind="info">
            {queuedTactic} queued — starts at next reset.{" "}
            <button type="button" className="btn ghost" onClick={applyQueued}>
              Apply now (lab)
            </button>
          </Note>
        </div>
      ) : null}
      <div className="abs" style={{ left: 16, right: 16, top: 493, bottom: 150, overflow: "auto" }}>
        {(preview.blue.length ? preview.blue : []).map((slot) => (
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
            <div style={{ flex: 1 }}>
              <b>{slot.name}</b>
              <div className="dim">{slot.champion}</div>
            </div>
            <span className="lv">L1</span>
          </div>
        ))}
      </div>
      <Dock>
        <button type="button" className="btn pri" data-testid="phone-live-skip-end" onClick={finishMap}>
          Skip to end
        </button>
      </Dock>
      <HomeIndicator />
    </div>
  );
}
