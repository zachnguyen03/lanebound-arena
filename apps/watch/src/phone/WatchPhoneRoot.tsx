import type { ReactNode } from "react";
import { PHONE_WATCH_W, PHONE_WATCH_H } from "@watch/lib/hud-layout-phone";
import { WatchPhoneShell } from "@watch/components/WatchPhoneShell";
import { WatchPhoneGallery } from "./WatchPhoneGallery";
import { WatchPhoneFrame } from "./PhoneShell";

function readPhoneQuery(): "gallery" | "app" | "off" {
  const q = new URLSearchParams(window.location.search);
  const phone = q.get("phone");
  if (phone === "gallery") return "gallery";
  if (phone === "1") return "app";
  return "off";
}

function useLandscapeNarrow(): boolean {
  if (typeof window === "undefined") return false;
  return window.innerWidth <= PHONE_WATCH_W + 16 && window.innerHeight <= PHONE_WATCH_H + 80;
}

export function WatchPhoneRoot({
  desktop,
}: {
  desktop: ReactNode;
}) {
  const mode = readPhoneQuery();
  if (mode === "gallery") return <WatchPhoneGallery />;
  if (mode === "app" || useLandscapeNarrow()) {
    return (
      <WatchPhoneFrame data-screen="watch-interactive">
        <WatchPhoneShell />
      </WatchPhoneFrame>
    );
  }
  return <>{desktop}</>;
}