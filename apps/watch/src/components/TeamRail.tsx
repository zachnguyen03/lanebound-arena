import { cn } from "@watch/lib/cn";
import type { TeamPortraits } from "@watch/lib/assets";
import type { HudLayout } from "@watch/lib/hud-layout";
import type { MatchViewState, Slot, Team, UnitId } from "@watch/lib/types";
import { SLOT_LABEL, SLOTS } from "@watch/lib/types";

interface Props {
  side: Team;
  state: MatchViewState;
  layout: HudLayout;
  portraits?: Record<string, TeamPortraits>;
  /** Player names by slot order (career); champion name when unset. */
  names?: string[];
  /** Currently spotlighted unit on the arena (click-to-focus). */
  focusedId?: UnitId | null;
  onFocus?: (id: UnitId) => void;
}

const CC_PRIORITY = new Set([
  "timestop",
  "banish",
  "stun",
  "knockup",
  "sleep",
  "fear",
  "hex",
  "taunt",
  "silence",
  "root",
  "disarm",
]);

function capFirst(s: string): string {
  return s ? s[0]!.toUpperCase() + s.slice(1) : "";
}

export function TeamRail({ side, state, layout, portraits, names, focusedId, onFocus }: Props) {
  const rail = side === "blue" ? layout.left_rail : layout.right_rail;
  const tf = layout.team_frames;
  const [fw, fh] = tf.size;

  return (
    <div
      data-testid={`rail-only-${side}`}
      style={{
        position: "absolute",
        left: rail[0],
        top: rail[1],
        width: rail[2],
        height: rail[3],
      }}
      className="overflow-hidden"
    >
      {SLOTS.map((slot: Slot, i) => {
        const u = state.units[`${side}:${slot}`]!;
        const fill = side === "blue" ? "bg-team-blue" : "bg-team-red";
        const frac = u.alive ? Math.max(0, Math.min(1, u.hp / u.maxHp)) : 0;
        const y = tf.y0 - rail[1] + i * (fh + tf.gap);
        const compact = fw <= 112;
        const pack = portraits?.[u.champ];
        const compactArt =
          pack?.compact &&
          pack.compact.naturalWidth === 24 &&
          pack.compact.naturalHeight === 24
            ? pack.compact
            : undefined;
        const portrait = compact ? compactArt : pack?.[side];
        const portraitPx = compact ? 24 : 64;
        const isFocused = focusedId === u.id;

        // Live Ultimate readiness & remaining cooldown
        const rUnlocked = u.level >= 5;
        const rCdRem =
          rUnlocked && u.rReadyAt != null && u.rReadyAt > state.t
            ? Math.ceil(u.rReadyAt - state.t)
            : 0;
        const rReady = rUnlocked && rCdRem === 0;

        // Live Respawn timer
        const respawnRem =
          !u.alive && u.respawnAt != null && u.respawnAt > state.t
            ? Math.ceil(u.respawnAt - state.t)
            : 0;

        // Live Shield & hard CC status on this unit
        const liveStatuses = state.effects.statuses.filter(
          (s) => s.targetId === u.id && s.startedAt <= state.t && s.endsAt > state.t,
        );
        const hasShield = u.alive && liveStatuses.some((s) => s.kind === "shield");
        const activeCc = u.alive
          ? liveStatuses.find((s) => CC_PRIORITY.has(s.kind))?.kind ?? null
          : null;

        const playerName =
          names?.[SLOTS.indexOf(slot)] ??
          (u.champ === "unknown" ? SLOT_LABEL[slot] : u.champ);
        const champLabel = u.champ !== "unknown" ? capFirst(u.champ) : SLOT_LABEL[slot];

        return (
          <div
            key={slot}
            data-testid={`frame-${u.id}`}
            role={onFocus ? "button" : undefined}
            tabIndex={onFocus ? 0 : undefined}
            onClick={onFocus ? () => onFocus(u.id) : undefined}
            onKeyDown={
              onFocus
                ? (e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onFocus(u.id);
                    }
                  }
                : undefined
            }
            style={{
              position: "absolute",
              left: 0,
              top: y,
              width: fw,
              height: fh,
            }}
            className={cn(
              "box-border flex flex-col justify-between border border-line bg-panel-2 p-1.5 transition-colors",
              side === "blue"
                ? "border-l-2 border-l-team-blue"
                : "border-r-2 border-r-team-red",
              onFocus && "cursor-pointer hover:bg-panel",
              isFocused && "border-gold bg-panel ring-1 ring-gold",
              !u.alive && "opacity-75",
            )}
            title={
              onFocus
                ? `Click to spotlight ${playerName} (${champLabel}) on the arena`
                : `${playerName} (${champLabel})`
            }
          >
            {/* Top row: portrait + player name + level + champ + KDA */}
            <div className="flex items-start gap-1.5">
              <div
                className={cn(
                  "relative flex shrink-0 items-center justify-center overflow-hidden border font-bold",
                  rReady && u.alive ? "border-gold" : "border-line-2",
                  portrait
                    ? ""
                    : compact
                      ? "h-7 w-7 text-[8px]"
                      : "h-10 w-10 text-[9px]",
                  u.alive ? "bg-field" : "bg-line text-faint",
                )}
                style={
                  portrait
                    ? { width: portraitPx + 2, height: portraitPx + 2 }
                    : undefined
                }
                title={
                  u.fallback ? `Missing body art (${u.champ})` : champLabel
                }
              >
                {portrait ? (
                  <img
                    src={portrait.src}
                    alt=""
                    width={portraitPx}
                    height={portraitPx}
                    data-testid={`portrait-${u.id}`}
                    className={cn(
                      "pixelated shrink-0",
                      !u.alive && "grayscale opacity-45",
                    )}
                    style={{
                      width: portraitPx,
                      height: portraitPx,
                      imageRendering: "pixelated",
                    }}
                  />
                ) : (
                  u.champ.slice(0, 3).toUpperCase()
                )}
                {!u.alive && respawnRem > 0 ? (
                  <span className="absolute inset-0 flex items-center justify-center bg-field/70 font-numeric text-[10px] font-bold text-team-red">
                    {respawnRem}
                  </span>
                ) : null}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-baseline justify-between gap-1">
                  <div
                    className={cn(
                      "truncate font-condensed font-semibold uppercase",
                      compact ? "text-[11px] leading-3.5" : "text-sm",
                    )}
                  >
                    {playerName}
                  </div>
                  <span
                    className={cn(
                      "shrink-0 font-numeric text-[9px] font-bold",
                      rUnlocked ? "text-gold" : "text-dim",
                    )}
                  >
                    L{u.level}
                  </span>
                </div>
                <div className="flex items-baseline justify-between gap-1 leading-3">
                  <span className="truncate text-[9px] text-dim">
                    {u.convergenceCrown ? "⚡ " : u.ascendedMvp ? "⭐ " : u.monarch ? "👑 " : ""}
                    {u.claimTransferred ? (
                      <span className="mr-1 font-bold text-[#facc15]" title="Rival's Claim (stolen)">
                        🃏
                      </span>
                    ) : null}
                    {champLabel}
                    {(u.snowballStacks ?? 0) > 0 ? (
                      <span className="ml-1 font-numeric font-bold text-[#ff9b26]">
                        🔥{u.snowballStacks}
                      </span>
                    ) : null}
                  </span>
                  <span
                    data-testid={`kda-${u.id}`}
                    className={cn(
                      "shrink-0 tabular-nums text-paper",
                      compact ? "text-[9.5px]" : "text-xs",
                    )}
                    title="Kills / Deaths / Assists"
                  >
                    {u.kda.k}
                    <span className="text-faint">/</span>
                    {u.kda.d}
                    <span className="text-faint">/</span>
                    {u.kda.a}
                  </span>
                </div>
              </div>
            </div>

            {/* Middle: HP bar + shield shimmer */}
            <div>
              <div
                className={cn(
                  "relative w-full overflow-hidden bg-field",
                  compact ? "h-1.5" : "h-2",
                  hasShield && "ring-1 ring-[#67e8f9]/80",
                )}
              >
                <div
                  className={cn("h-full transition-[width] duration-75", fill)}
                  style={{ width: `${frac * 100}%` }}
                />
                {hasShield ? (
                  <div
                    className="absolute inset-y-0 right-0 bg-[#cffafe]/85"
                    style={{ width: "22%" }}
                  />
                ) : null}
              </div>

              {/* Bottom status strip: HP/Respawn + Live CC or R Ultimate Pill */}
              <div className="mt-1 flex items-center justify-between gap-1">
                <span
                  className={cn(
                    "truncate text-[9px] tabular-nums",
                    u.alive ? "text-dim" : "font-semibold text-team-red",
                  )}
                >
                  {u.alive
                    ? `${Math.round(u.hp)}/${Math.round(u.maxHp)}`
                    : respawnRem > 0
                      ? `DEAD ${respawnRem}s`
                      : "DEAD"}
                </span>

                {activeCc ? (
                  <span className="shrink-0 rounded bg-[#b45309]/90 px-1 py-[1px] font-condensed text-[8.5px] font-bold uppercase tracking-wider text-[#fef3c7]">
                    {activeCc.slice(0, 6)}
                  </span>
                ) : rReady ? (
                  <span
                    className="shrink-0 rounded border border-gold/70 bg-gold/20 px-1 py-[1px] font-condensed text-[8.5px] font-bold tracking-wider text-gold"
                    title="Ultimate ready"
                  >
                    R UP
                  </span>
                ) : rUnlocked ? (
                  <span
                    className="shrink-0 rounded border border-line-2 bg-field px-1 py-[1px] font-numeric text-[8.5px] text-dim"
                    title={`Ultimate cooldown: ${rCdRem}s`}
                  >
                    R {rCdRem}s
                  </span>
                ) : (
                  <span
                    className="shrink-0 text-[8.5px] text-faint"
                    title="Ultimate unlocks at Level 5"
                  >
                    R L5
                  </span>
                )}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
