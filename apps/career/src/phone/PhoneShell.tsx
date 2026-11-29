import type { ReactNode } from "react";
import { PHONE_H, PHONE_W } from "./detect";

interface Props {
  orientation?: "portrait" | "landscape";
  label?: string;
  children: ReactNode;
  className?: string;
  "data-screen"?: string;
}

/**
 * Logical phone frame (1 CSS px = 1 pt). Desktop layouts stay outside `.phone-host`.
 */
export function PhoneShell({
  orientation = "portrait",
  label,
  children,
  className = "",
  "data-screen": dataScreen,
}: Props) {
  const landscape = orientation === "landscape";
  return (
    <div className={`phone-host ${landscape ? "phone-host-land" : ""}`}>
      {label ? <p className="phone-host-label">{label}</p> : null}
      <div
        className={`phone ${landscape ? "l" : "p"} ${className}`.trim()}
        data-screen={dataScreen}
        data-orientation={orientation}
        style={
          landscape
            ? { width: PHONE_H, height: PHONE_W }
            : { width: PHONE_W, height: PHONE_H }
        }
      >
        {children}
      </div>
    </div>
  );
}