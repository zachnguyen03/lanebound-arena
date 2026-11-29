import type { ReactNode } from "react";
import { PHONE_WATCH_H, PHONE_WATCH_W } from "@watch/lib/hud-layout-phone";

export function WatchPhoneFrame({
  label,
  children,
  "data-screen": dataScreen,
}: {
  label?: string;
  children: ReactNode;
  "data-screen"?: string;
}) {
  return (
    <div className="phone-host phone-host-land">
      {label ? <p className="phone-host-label">{label}</p> : null}
      <div
        className="phone l phone-watch"
        data-screen={dataScreen}
        style={{ width: PHONE_WATCH_W, height: PHONE_WATCH_H }}
      >
        {children}
      </div>
    </div>
  );
}