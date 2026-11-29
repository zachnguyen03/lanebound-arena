/** Part B phone layouts: 390×844 portrait career manager. */

export const PHONE_W = 390;
export const PHONE_H = 844;

export type PhoneQuery =
  | { mode: "gallery"; screen?: string }
  | { mode: "app" }
  | { mode: "off" };

export function readPhoneQuery(search = window.location.search): PhoneQuery {
  const q = new URLSearchParams(search);
  const phone = q.get("phone");
  // Gallery is opt-in only. `?phone=1&screen=` drives the real app routes.
  if (phone === "gallery") {
    const screen = q.get("screen") ?? q.get("state") ?? undefined;
    return { mode: "gallery", screen };
  }
  if (phone === "1") return { mode: "app" };
  return { mode: "off" };
}

/** True when the host should render the 390×844 phone frame (interactive). */
export function usePhoneFrame(query: PhoneQuery, width: number): boolean {
  if (query.mode === "gallery") return true;
  if (query.mode === "app") return true;
  return width > 0 && width <= PHONE_W + 2;
}