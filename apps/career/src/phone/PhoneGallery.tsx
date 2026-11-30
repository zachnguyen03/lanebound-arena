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
    <div className="phone-gallery-page phone-host-gallery" data-testid="career-phone-gallery">
      <aside className="phone-gallery-nav">
        <h1 className="disp">Design reference</h1>
        <p className="dim">
          Static handoff PNGs as HTML — <b>not</b> the shipped app. Use{" "}
          <a href="?phone=1">?phone=1</a> for real session-driven screens.
        </p>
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
      </aside>
      <PhoneShell label={`REF · ${meta?.label ?? screen}`} data-screen={screen} className="phone-host-gallery">
        <iframe
          title={meta?.label ?? screen}
          src={`/design-ref/phone/${screen}.html`}
          className="phone-iframe"
          width={390}
          height={844}
        />
      </PhoneShell>
    </div>
  );
}