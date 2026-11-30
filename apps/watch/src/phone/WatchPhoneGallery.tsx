import { useEffect, useMemo, useState } from "react";
import { WATCH_PHONE_SCREENS, type WatchPhoneScreenId } from "./gallery-screens";
import { WatchPhoneFrame } from "./PhoneShell";

function screenFromLocation(): WatchPhoneScreenId {
  const q = new URLSearchParams(window.location.search);
  const raw = q.get("screen") ?? q.get("state");
  const hit = WATCH_PHONE_SCREENS.find((s) => s.id === raw);
  return hit?.id ?? "05-watch";
}

export function WatchPhoneGallery() {
  const [screen, setScreen] = useState<WatchPhoneScreenId>(screenFromLocation);
  const meta = useMemo(
    () => WATCH_PHONE_SCREENS.find((s) => s.id === screen),
    [screen],
  );

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    q.set("phone", "gallery");
    q.set("screen", screen);
    window.history.replaceState(null, "", `${window.location.pathname}?${q.toString()}`);
  }, [screen]);

  return (
    <div className="phone-gallery-page" data-testid="watch-phone-gallery">
      <aside className="phone-gallery-nav">
        <h1 className="disp">Watch phone</h1>
        <p className="dim">Landscape 844×390</p>
        <ul>
          {WATCH_PHONE_SCREENS.map((s) => (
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
          Interactive watch: <a href="?phone=1">?phone=1</a>
        </p>
      </aside>
      <WatchPhoneFrame label={meta?.label} data-screen={screen}>
        <iframe
          title={meta?.label ?? screen}
          src={`/phone/${screen}.html`}
          className="phone-iframe phone-iframe-land"
          width={844}
          height={390}
        />
      </WatchPhoneFrame>
    </div>
  );
}