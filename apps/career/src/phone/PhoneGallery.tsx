import { useEffect, useMemo, useState } from "react";
import {
  CAREER_PHONE_SCREENS,
  defaultCareerScreen,
  type CareerPhoneScreenId,
} from "./gallery-screens";
import { PhoneShell } from "./PhoneShell";

function screenFromLocation(): CareerPhoneScreenId {
  const q = new URLSearchParams(window.location.search);
  const raw = q.get("screen") ?? q.get("state");
  const hit = CAREER_PHONE_SCREENS.find((s) => s.id === raw);
  return hit?.id ?? defaultCareerScreen();
}

export function CareerPhoneGallery() {
  const [screen, setScreen] = useState<CareerPhoneScreenId>(screenFromLocation);
  const meta = useMemo(
    () => CAREER_PHONE_SCREENS.find((s) => s.id === screen),
    [screen],
  );

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    q.set("phone", "gallery");
    q.set("screen", screen);
    const next = `${window.location.pathname}?${q.toString()}`;
    window.history.replaceState(null, "", next);
  }, [screen]);

  return (
    <div className="phone-gallery-page" data-testid="career-phone-gallery">
      <aside className="phone-gallery-nav">
        <h1 className="disp">Career phone</h1>
        <p className="dim">Portrait 390×844 · states from handoff</p>
        <ul>
          {CAREER_PHONE_SCREENS.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                className={s.id === screen ? "on" : ""}
                onClick={() => setScreen(s.id)}
              >
                {s.label}
              </button>
            </li>
          ))}
        </ul>
        <p className="dim gallery-hint">
          Interactive career:{" "}
          <a href="?phone=1">?phone=1</a>
        </p>
      </aside>
      <PhoneShell label={meta?.label} data-screen={screen}>
        <iframe
          title={meta?.label ?? screen}
          src={`/phone/${screen}.html`}
          className="phone-iframe"
          width={390}
          height={844}
        />
      </PhoneShell>
    </div>
  );
}