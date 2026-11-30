import type { CareerSession, Club } from "@lanebound/career";
import { AppBar, Dock, HomeIndicator, Island, Note, StatusBar, TabBar, Toast } from "../chrome";

function clubOf(session: CareerSession, id: string): Club | undefined {
  return session.clubs.find((c) => c.id === id);
}

export function PhoneHome({
  session,
  state,
  onGoPrematch,
  onTab,
}: {
  session: CareerSession | null;
  state?: string | null;
  onGoPrematch: () => void;
  onTab: (id: "home" | "squad" | "season" | "awards" | "more") => void;
}) {
  if (state === "loading" || (!session && state !== "empty" && state !== "error")) {
    return (
      <div className="phone-screen" data-screen="01c-home-loading" data-state="loading">
        <StatusBar />
        <Island />
        <div className="empty" style={{ top: 320 }}>
          <div className="spin" aria-hidden />
          <p className="dim">Loading Day 4…</p>
        </div>
        <HomeIndicator />
      </div>
    );
  }
  if (state === "empty" || !session) {
    return (
      <div className="phone-screen" data-screen="01d-home-empty" data-state="empty">
        <StatusBar />
        <Island />
        <AppBar title="Bound Circuit" subtitle="No career yet" />
        <div className="empty" style={{ top: 200 }}>
          <p>Start a career to open Day 1.</p>
          <p className="dim">Juniper Rush is recommended.</p>
        </div>
        <Dock>
          <button type="button" className="btn pri" data-testid="phone-start-career" onClick={onGoPrematch}>
            Start with Juniper
          </button>
        </Dock>
        <HomeIndicator />
      </div>
    );
  }
  if (state === "error") {
    return (
      <div className="phone-screen" data-screen="01e-home-error" data-state="error">
        <StatusBar />
        <Island />
        <AppBar title="Bound Circuit" subtitle="Save check failed" />
        <div style={{ position: "absolute", left: 16, right: 16, top: 120 }}>
          <Note kind="bad">Could not verify the Day 4 save. Load the Day 3 backup or retry.</Note>
        </div>
        <Dock>
          <button type="button" className="btn pri" onClick={onGoPrematch}>
            Load Day 3 backup
          </button>
        </Dock>
        <HomeIndicator />
      </div>
    );
  }

  const mine = session.standings.find((r) => r.club_id === session.player_club_id);
  const club = clubOf(session, session.player_club_id);
  const next = session.schedule.find((f) => !session.series.some((s) => s.fixture_id === f.id));
  const foeId = next
    ? next.team_ids[0] === session.player_club_id
      ? next.team_ids[1]
      : next.team_ids[0]
    : null;
  const foe = foeId ? clubOf(session, foeId) : null;
  const rank = mine?.finish ?? 0;
  const around = session.standings
    .filter((r) => Math.abs((r.finish ?? 0) - rank) <= 1)
    .sort((a, b) => (a.finish ?? 0) - (b.finish ?? 0))
    .slice(0, 3);

  return (
    <div className="phone-screen" data-screen="01-home" data-state={state ?? "default"}>
      <StatusBar />
      <Island />
      <header className="appbar">
        <span className="crest" style={{ width: 32, height: 32, background: "#6FC2A0", fontSize: 12 }}>
          {club?.tag ?? "—"}
        </span>
        <div className="t">
          <b>{club?.name ?? "Club"}</b>
          <span>
            Day {next?.matchday ?? 1} of 7 · Bound Circuit · Split 1
          </span>
        </div>
        <span className="ib" aria-hidden />
      </header>
      <main className="abs phone-scroll" style={{ left: 0, right: 0, top: 99, bottom: 151 }}>
        <section
          className="panel"
          style={{
            margin: "12px 16px 0",
            padding: "14px 16px 16px",
            background:
              "linear-gradient(110deg,rgba(77,163,255,.14),var(--c-panel) 45%,var(--c-panel) 55%,rgba(245,71,122,.12))",
          }}
        >
          <div className="cap">
            Next series · Day {next?.matchday ?? "—"} · {next?.format?.toUpperCase() ?? "BO3"} · you are{" "}
            {next && next.team_ids[0] === session.player_club_id ? "blue" : "red"} side
          </div>
          <div style={{ display: "flex", alignItems: "center", marginTop: 12, gap: 10 }}>
            <span className="crest" style={{ width: 48, height: 48, background: "#4DA3FF", fontSize: 16 }}>
              {club?.tag}
            </span>
            <div style={{ flex: 1 }}>
              <div className="disp" style={{ fontSize: 20, lineHeight: 1 }}>
                {club?.name}
              </div>
            </div>
            <span className="dim">vs</span>
            <div style={{ flex: 1, textAlign: "right" }}>
              <div className="disp" style={{ fontSize: 20, lineHeight: 1 }}>
                {foe?.name ?? "TBD"}
              </div>
            </div>
            <span className="crest" style={{ width: 48, height: 48, background: "#F5477A", fontSize: 16 }}>
              {foe?.tag ?? "?"}
            </span>
          </div>
        </section>
        <section className="panel" style={{ margin: "12px 16px 0", padding: "12px 0 8px" }}>
          <div style={{ display: "flex", justifyContent: "space-between", padding: "0 16px 8px" }}>
            <div>
              <b>BOUND CIRCUIT</b>
              <div className="dim" style={{ fontSize: 12 }}>
                You&apos;re {rank ? `${rank}${rank === 1 ? "st" : rank === 2 ? "nd" : rank === 3 ? "rd" : "th"}` : "—"} · top 4 make the
                playoff
              </div>
            </div>
          </div>
          <table className="t">
            <tbody>
              {around.map((row) => {
                const c = clubOf(session, row.club_id);
                const me = row.club_id === session.player_club_id;
                return (
                  <tr key={row.club_id} className={me ? "me" : undefined}>
                    <td style={{ width: 28 }}>{row.finish}</td>
                    <td>
                      {c?.tag} {c?.name}
                    </td>
                    <td style={{ textAlign: "right" }}>
                      {row.series_wins}-{row.series_losses}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      </main>
      {state === "success" ? (
        <div style={{ position: "absolute", left: 16, right: 16, top: 110, zIndex: 20 }}>
          <Toast kind="good">Day saved</Toast>
        </div>
      ) : null}
      <Dock>
        <button type="button" className="btn pri" data-testid="phone-go-prematch" onClick={onGoPrematch}>
          Go to pre-match · Day {next?.matchday ?? 1}
        </button>
      </Dock>
      <TabBar active="home" onChange={onTab} />
      <HomeIndicator />
    </div>
  );
}
