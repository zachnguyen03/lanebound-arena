import {
  parseSession,
  sessionJson,
  startCareer,
  type CareerSession,
} from "@lanebound/career";
import { useCallback, useEffect, useState } from "react";
import { readSave, writeSave } from "../save";
import { PhoneCards } from "./screens/PhoneCards";
import { PhoneDraft } from "./screens/PhoneDraft";
import { PhoneHome } from "./screens/PhoneHome";
import { PhoneLive } from "./screens/PhoneLive";
import { AppBar, Dock, HomeIndicator, Island, StatusBar } from "./chrome";

export type PhoneScreen = "home" | "draft" | "cards" | "live" | "menu";

function readRoute(): { screen: PhoneScreen; state: string | null } {
  const q = new URLSearchParams(window.location.search);
  const screen = (q.get("screen") as PhoneScreen | null) ?? "home";
  const allowed: PhoneScreen[] = ["home", "draft", "cards", "live", "menu"];
  return {
    screen: allowed.includes(screen) ? screen : "home",
    state: q.get("state"),
  };
}

function pushRoute(screen: PhoneScreen, state?: string | null) {
  const q = new URLSearchParams(window.location.search);
  q.set("phone", "1");
  q.set("screen", screen);
  if (state) q.set("state", state);
  else q.delete("state");
  const url = `${window.location.pathname}?${q.toString()}`;
  history.pushState({ app: "career-phone", screen, state: state ?? null }, "", url);
}

/**
 * Real phone career manager (390×844). Screens are driven by CareerSession
 * plus optional `?screen=` / `?state=` for loading/empty/error/… proofs.
 */
export function PhoneCareerApp() {
  const [{ screen, state }, setRoute] = useState(readRoute);
  const [session, setSession] = useState<CareerSession | null>(null);
  const [ready, setReady] = useState(false);
  const [bootError, setBootError] = useState(false);

  useEffect(() => {
    readSave()
      .then((json) => {
        if (!json) return;
        try {
          setSession(parseSession(JSON.parse(json)));
        } catch {
          setBootError(true);
        }
      })
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (!session) return;
    void writeSave(sessionJson(session));
  }, [session]);

  useEffect(() => {
    const onPop = () => setRoute(readRoute());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const go = useCallback((next: PhoneScreen, st?: string | null) => {
    pushRoute(next, st);
    setRoute({ screen: next, state: st ?? null });
  }, []);

  const effectiveState =
    state ??
    (!ready ? "loading" : bootError ? "error" : !session && screen === "home" ? "empty" : null);

  if (!ready && !state) {
    return (
      <div className="phone-screen" data-screen="boot" data-state="loading">
        <StatusBar />
        <Island />
        <div className="empty" style={{ top: 320 }}>
          <div className="spin" />
        </div>
        <HomeIndicator />
      </div>
    );
  }

  if (screen === "menu" || (screen === "home" && !session && effectiveState === "empty")) {
    return (
      <PhoneHome
        session={null}
        state={effectiveState === "error" ? "error" : "empty"}
        onGoPrematch={() => {
          const next = startCareer("juniper-rush");
          setSession(next);
          go("home");
        }}
        onTab={() => go("home")}
      />
    );
  }

  if (screen === "home") {
    return (
      <PhoneHome
        session={session}
        state={effectiveState}
        onGoPrematch={() => go("draft")}
        onTab={(id) => {
          if (id === "home") go("home");
        }}
      />
    );
  }

  if (!session) {
    return (
      <div className="phone-screen" data-state="empty">
        <StatusBar />
        <Island />
        <AppBar title="Bound Circuit" subtitle="Start a career first" />
        <Dock>
          <button type="button" className="btn pri" onClick={() => go("menu")}>
            Start career
          </button>
        </Dock>
        <HomeIndicator />
      </div>
    );
  }

  if (screen === "draft") {
    return (
      <PhoneDraft
        session={session}
        state={state}
        onSession={setSession}
        onBack={() => go("home")}
        onContinue={() => go("cards")}
      />
    );
  }

  if (screen === "cards") {
    return (
      <PhoneCards
        session={session}
        state={state}
        onSession={setSession}
        onBack={() => go("draft")}
        onContinue={() => go("live")}
      />
    );
  }

  if (screen === "live") {
    return (
      <PhoneLive
        session={session}
        state={state}
        onSession={setSession}
        onBack={() => go("cards")}
        onHome={() => go("home")}
      />
    );
  }

  return (
    <PhoneHome
      session={session}
      state={null}
      onGoPrematch={() => go("draft")}
      onTab={() => go("home")}
    />
  );
}
