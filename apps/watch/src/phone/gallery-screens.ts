export const WATCH_PHONE_SCREENS = [
  { id: "05-watch", label: "Watch · Follow 2 pt" },
  { id: "05b-watch-whole", label: "Watch · whole map" },
  { id: "05c-watch-hidden", label: "Watch · controls hidden" },
  { id: "05d-watch-loading", label: "Watch · loading" },
  { id: "05e-watch-error", label: "Watch · error" },
  { id: "05f-watch-end", label: "Watch · match end" },
  { id: "05g-watch-safe", label: "Watch · safe areas" },
] as const;

export type WatchPhoneScreenId = (typeof WATCH_PHONE_SCREENS)[number]["id"];