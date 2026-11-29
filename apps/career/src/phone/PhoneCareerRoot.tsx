import { useEffect, useState } from "react";
import { CareerApp } from "../CareerApp";
import { PhoneCareerApp } from "./PhoneCareerApp";
import { PHONE_W, readPhoneQuery } from "./detect";
import { CareerPhoneGallery } from "./PhoneGallery";
import { PhoneShell } from "./PhoneShell";

function useViewportWidth(): number {
  const [w, setW] = useState(
    () => (typeof window !== "undefined" ? window.innerWidth : 1024),
  );
  useEffect(() => {
    const onResize = () => setW(window.innerWidth);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);
  return w;
}

/**
 * `?phone=1` → real PhoneCareerApp (session-driven).
 * `?phone=gallery` → design-reference iframes (labelled, not the shipped app).
 * Desktop (≥393) → CareerApp unchanged.
 */
export function PhoneCareerRoot() {
  const query = readPhoneQuery();
  const width = useViewportWidth();

  if (query.mode === "gallery") {
    return <CareerPhoneGallery />;
  }

  const showPhone =
    query.mode === "app" || (query.mode === "off" && width <= PHONE_W + 2);

  if (showPhone) {
    return (
      <PhoneShell className="phone-app" data-screen="career-interactive">
        <div className="career-phone-inner">
          <PhoneCareerApp />
        </div>
      </PhoneShell>
    );
  }

  return <CareerApp />;
}