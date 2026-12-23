import type { ReactElement } from "react";
import { ITEMS } from "@sim/moba/index";

/** One stroke glyph and colour per item of ITEMS. */
export const ITEM_GLYPHS: Record<string, { d: string; color: string }> = {
  edge: { d: "M5 19 19 5M15 5h4v4M5 14l5 5", color: "#ff9b63" },
  swift: { d: "M7 4v9l9 3v3H4V4zM16 6l4-2M16 10l4-2", color: "#7fe0b0" },
  piercer: { d: "M12 3l4 11h-8zM6 14h12M12 14v7", color: "#ff7a6b" },
  focus: { d: "M12 3l6 7-6 11L6 10zM6 10h12", color: "#9db4ff" },
  codex: { d: "M4 5h7l1 1 1-1h7v14h-7l-1 1-1-1H4zM12 6v13", color: "#79c7ff" },
  cosmic: { d: "M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z", color: "#d6a8ff" },
  titan: { d: "M3 9h18v6H3zM9 7h6v10H9z", color: "#e0bd74" },
  aegis: { d: "M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z", color: "#b7c9d1" },
  plate: { d: "M6 4l3 2h6l3-2 2 5-2 1v10H6V10L4 9z", color: "#c8b49a" },
  bulwark: { d: "M5 4h14v12l-7 5-7-5zM12 4v17M5 10h14", color: "#8fd6d2" },
};

/** `slots` boxes, the bought items first. */
export function Items({ ids, slots = 6 }: { ids: readonly string[]; slots?: number }): ReactElement {
  return (
    <>
      {Array.from({ length: Math.max(slots, ids.length) }, (_, i) => {
        const id = ids[i];
        const glyph = id ? ITEM_GLYPHS[id] : undefined;
        if (!id) return <span key={i} className="item empty" />;
        const name = ITEMS[id]?.name ?? id;
        return (
          <span key={i} className="item" role="img" aria-label={name} tabIndex={0} data-name={name}>
            {glyph ? (
              <svg viewBox="0 0 24 24" fill="none" stroke={glyph.color} strokeWidth="2.2" aria-hidden="true">
                <path d={glyph.d} />
              </svg>
            ) : null}
          </span>
        );
      })}
    </>
  );
}
