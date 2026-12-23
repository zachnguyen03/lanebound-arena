import type { ReactElement } from "react";
import { isFrameUnitVisible, isFrameWardVisible } from "@sim/moba/index";
import type { MobaFrame } from "@sim/moba/index";
import { CAMERA_DESIGN, CAMERA_DESIGN_H, CAMERA_PX, CAMERA_PY, type CameraView } from "./cameraRig";
import { minimapCampIconKey, mobaArtUrl } from "./moba-assets";

const PX = CAMERA_PX;
const PY = CAMERA_PY;

/**
 * Compact broadcast minimap for the 16:9 camera mode: shows structures, living champions
 * and the exact viewport rectangle so viewers always know where the director is looking.
 */
export function Minimap({ frame, camera, fog = "off" }: { frame: MobaFrame | null; camera: CameraView | null; fog?: "off" | "blue" | "red" }): ReactElement {
  const viewW = camera ? CAMERA_DESIGN / camera.zoom : 0;
  const viewH = camera ? CAMERA_DESIGN_H / camera.zoom : 0;
  return (
    <div className="minimap" role="img" aria-label="Tactical minimap showing champions and camera viewport">
      <svg className="minimap-svg" viewBox={`0 0 ${CAMERA_DESIGN} ${CAMERA_DESIGN_H}`} aria-hidden="true">
        <image
          href={mobaArtUrl("minimap/terrain-512.png")}
          x={0}
          y={0}
          width={CAMERA_DESIGN}
          height={CAMERA_DESIGN_H}
          className="minimap-terrain"
          preserveAspectRatio="none"
        />
        <rect x={0} y={0} width={CAMERA_DESIGN} height={CAMERA_DESIGN_H} className="minimap-shade" />
        {frame
          ? frame.structures.map((s) => {
              const cx = s.x * PX;
              const cy = s.y * PY;
              if (s.kind === "nexus") {
                const size = 48;
                return (
                  <g key={s.id}>
                    {s.alive && s.exposed ? (
                      <circle cx={cx} cy={cy} r={30} className="mm-nexus-exposed-ring" />
                    ) : null}
                    <image
                      href={mobaArtUrl(`hud/icon-nexus-${s.team}.png`)}
                      x={cx - size / 2}
                      y={cy - size / 2}
                      width={size}
                      height={size}
                      className={s.alive ? undefined : "mm-icon-dead"}
                    />
                  </g>
                );
              }
              if (s.kind === "inhibitor") {
                const size = 34;
                return (
                  <image
                    key={s.id}
                    href={mobaArtUrl(`hud/icon-inhibitor-${s.team}.png`)}
                    x={cx - size / 2}
                    y={cy - size / 2}
                    width={size}
                    height={size}
                    className={s.alive ? undefined : "mm-icon-dead"}
                  />
                );
              }
              const size = 34;
              return (
                <image
                  key={s.id}
                  href={mobaArtUrl(`hud/icon-tower-${s.team}.png`)}
                  x={cx - size / 2}
                  y={cy - size / 2}
                  width={size}
                  height={size}
                  className={s.alive ? undefined : "mm-icon-dead"}
                />
              );
            })
          : null}
        {frame
          ? (frame.camps ?? []).map((c) => {
              const cx = c.x * PX;
              const cy = c.y * PY;
              if (c.kind === "objective") {
                const size = 52;
                const cls = c.alive
                  ? c.archetype === "leviathan"
                    ? "mm-objective leviathan"
                    : "mm-objective serpent"
                  : "mm-objective dead";
                return (
                  <g key={c.id} className={cls}>
                    {c.alive ? <circle cx={cx} cy={cy} r={24} className="mm-objective-pulse" /> : null}
                    <image
                      href={mobaArtUrl(minimapCampIconKey(c))}
                      x={cx - size / 2}
                      y={cy - size / 2}
                      width={size}
                      height={size}
                      className={c.alive ? undefined : "mm-objective-dead"}
                    />
                  </g>
                );
              }
              if (!c.alive) return null;
              const size = c.archetype === "buff" ? 34 : 28;
              return (
                <image
                  key={c.id}
                  href={mobaArtUrl(minimapCampIconKey(c))}
                  x={cx - size / 2}
                  y={cy - size / 2}
                  width={size}
                  height={size}
                />
              );
            })
          : null}
        {frame
          ? (frame.wards ?? [])
              .filter((w) => fog === "off" || isFrameWardVisible(frame, fog, w))
              .map((w) => {
                const cx = w.x * PX;
                const cy = w.y * PY;
                const size = w.kind === "control" ? 24 : 20;
                return (
                  <g key={w.id}>
                    <circle
                      cx={cx}
                      cy={cy}
                      r={w.kind === "control" ? 13 : 11}
                      className={`mm-ward-ring ${w.team} ${w.kind}`}
                    />
                    <image
                      href={mobaArtUrl(`hud/icon-ward-${w.kind}.png`)}
                      x={cx - size / 2}
                      y={cy - size / 2}
                      width={size}
                      height={size}
                    />
                  </g>
                );
              })
          : null}
        {frame
          ? frame.champions
              .filter((c) => c.alive && (fog === "off" || isFrameUnitVisible(frame, fog, c.team, c.x, c.y)))
              .map((c) => {
                const cx = c.x * PX;
                const cy = c.y * PY;
                const low = c.maxHp > 0 && c.hp / c.maxHp <= 0.3;
                return (
                  <g key={c.id} className={`mm-champ-group ${c.team}`}>
                    {c.recall ? <circle cx={cx} cy={cy} r={19} className="mm-recall" /> : null}
                    {/* Blue is round and red a diamond: the shape says the side too. */}
                    {c.team === "blue" ? (
                      <circle cx={cx} cy={cy} r={11} className={`mm-champ blue ${low ? "low" : ""}`} />
                    ) : (
                      <path d={`M${cx} ${cy - 14}l14 14-14 14-14-14z`} className={`mm-champ red ${low ? "low" : ""}`} />
                    )}
                  </g>
                );
              })
          : null}
        {camera ? (
          <rect
            x={camera.x - viewW / 2}
            y={camera.y - viewH / 2}
            width={viewW}
            height={viewH}
            rx={26}
            className="mm-cam"
          />
        ) : null}
      </svg>
    </div>
  );
}
