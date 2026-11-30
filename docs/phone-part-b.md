# Part B phone layouts (mobile-v1 handoff)

## Implemented

- **Tokens & CSS:** `tokens-mobile.css` + `mobile.css` + OFL fonts under `apps/*/src/vendor/mobile/`; public copies under `apps/*/public/phone/` for iframe gallery.
- **Assets:** `/tmp/mobile-v1/assets` copied to `apps/*/public/mobile/` (cards, portraits, plates, scene, banners, toasts).
- **Career (390×844):**
  - `?phone=gallery` — state picker + iframe of handoff HTML (`apps/career/public/phone/*.html`, 24 screens).
  - `?phone=1` or viewport ≤390 — `PhoneShell` + interactive `CareerApp` with mobile tokens (paper primary, ours-bar, bad warnings).
- **Watch (844×390):**
  - `?phone=gallery` — 7 watch states via iframe.
  - `?phone=1` — `WatchPhoneShell`: Follow camera (2 pt crop), Whole map (0.5× integer scale, artScale 1), pinch snap, controls auto-hide 3 s, mobile rails/cluster positions.
- **Status row:** `RenderVfxOpts.artScale` wired; phone whole map / portrait strip use 1; Follow/desktop default 2 (Part A draw logic unchanged).

## Routes

| App | Gallery | Interactive |
|-----|---------|-------------|
| Career | `http://127.0.0.1:5174/?phone=gallery` | `?phone=1` |
| Watch | `http://127.0.0.1:5173/?phone=gallery` | `?phone=1` |

Desktop layouts unchanged unless `?phone=` or narrow viewport.

## Gaps / handoff items not fully matched

1. **Interactive Career UI** still uses desktop screen structure inside the phone frame; pixel-perfect states are the **gallery iframes** (source HTML from handoff).
2. **Live manager (04\*)** and full draft sheet UX not rebuilt as dedicated React flows — gallery covers screenshot states; match deck is phone-styled but not layout-positioned to the pt spec.
3. **Watch** interactive HUD uses scaled desktop `TopHud` compact, not the exact `cluster` mobile CSS frame; gallery PNGs remain reference for pixel QA.
4. **Wave-1 champion card windows** — only Vashti has 222×102; others still fall back to portrait placeholder in draft (handoff weak spot #1).
5. **Painted @3x portraits** are nearest-3× 1× crops (handoff weak spot #2).
6. **Fearless draft pool** still 14 champs, not 20-tile grid density.
7. **Portrait live strip** on career live (04) not wired to live sim — static in gallery; rotate-to-watch is not implemented in interactive career.
8. **Haptics** not implemented (suggested only).