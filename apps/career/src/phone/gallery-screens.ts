/** Career manager phone mock states (handoff §6). Filenames match `site/*.html`. */

export const CAREER_PHONE_SCREENS = [
  { id: "01-home", label: "Home · default" },
  { id: "01b-home-success", label: "Home · Day saved" },
  { id: "01c-home-loading", label: "Home · loading" },
  { id: "01d-home-empty", label: "Home · empty" },
  { id: "01e-home-error", label: "Home · error" },
  { id: "02-draft-your-pick", label: "Draft · your pick" },
  { id: "02b-draft-their-turn", label: "Draft · their turn" },
  { id: "02c-draft-loading", label: "Draft · loading" },
  { id: "02d-draft-error", label: "Draft · error" },
  { id: "02e-draft-empty-filter", label: "Draft · empty filter" },
  { id: "02f-draft-locked", label: "Draft · locked" },
  { id: "03-cards-ready", label: "Cards · ready" },
  { id: "03b-cards-empty", label: "Cards · empty" },
  { id: "03c-cards-full", label: "Cards · full" },
  { id: "03d-cards-invalid", label: "Cards · invalid" },
  { id: "03e-cards-loading", label: "Cards · loading" },
  { id: "03f-cards-error", label: "Cards · error" },
  { id: "03g-cards-revealed", label: "Cards · revealed" },
  { id: "03h-cards-detail", label: "Cards · detail" },
  { id: "04-live", label: "Live · default" },
  { id: "04b-live-queued", label: "Live · queued" },
  { id: "04c-live-loading", label: "Live · loading" },
  { id: "04d-live-error", label: "Live · error" },
  { id: "04e-live-end", label: "Live · end" },
] as const;

export type CareerPhoneScreenId = (typeof CAREER_PHONE_SCREENS)[number]["id"];

export function defaultCareerScreen(): CareerPhoneScreenId {
  return "01-home";
}