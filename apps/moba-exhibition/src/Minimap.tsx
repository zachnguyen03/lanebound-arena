import type { ReactElement } from "react";
import { isFrameUnitVisible, isFrameWardVisible, MOBA_MAP } from "@sim/moba/index";
import type { MobaFrame } from "@sim/moba/index";
import type { CameraView } from "./cameraRig";
import terrainUrl from "./assets/sanctum-citadel-map.jpg";

const DESIGN = 960;
const PX = DESIGN / MOBA_MAP.width;
const TERRAIN_SCALE = 1.112;
const TERRAIN_SIZE = DESIGN * TERRAIN_SCALE;
const TERRAIN_OFFSET = (DESIGN - TERRAIN_SIZE) / 2;

/**
 * Compact broadcast minimap for the 16:9 camera mode: shows structures, living champions
 * and the exact viewport rectangle so viewers always know where the director is looking.
 */
export function Minimap({ frame, camera, fog = "off" }: { frame: MobaFrame | null; camera: CameraView | null; fog?: "off" | "blue" | "red" }): ReactElement {
  const viewW = camera ? DESIGN / camera.zoom : 0;
  const viewH = (viewW * 9) / 16;
  return (
    <div className="minimap" role="img" aria-label="Tactical minimap showing champions and camera viewport">
      <svg className="minimap-svg" viewBox={`0 0 ${DESIGN} ${DESIGN}`} aria-hidden="true">
        <image
          href={terrainUrl}
          x={TERRAIN_OFFSET}
          y={TERRAIN_OFFSET}
          width={TERRAIN_SIZE}
          height={TERRAIN_SIZE}
          className="minimap-terrain"
          preserveAspectRatio="none"
        />
        <rect x={0} y={0} width={DESIGN} height={DESIGN} className="minimap-shade" />
        {frame
          ? frame.structures.map((s) => {
              const cx = s.x * PX;
              const cy = s.y * PX;
              if (s.kind === "nexus") {
                return s.alive ? (
                  <rect
                    key={s.id}
                    x={cx - 13}
                    y={cy - 13}
                    width={26}
                    height={26}
                    transform={`rotate(45 ${cx} ${cy})`}
                    className={`mm-nexus ${s.team} ${s.exposed ? "exposed" : ""}`}
                  />
                ) : (
                  <rect
                    key={s.id}
                    x={cx - 11}
                    y={cy - 11}
                    width={22}
                    height={22}
                    transform={`rotate(45 ${cx} ${cy})`}
                    className="mm-dead"
                  />
                );
              }
              if (!s.alive) {
                return <circle key={s.id} cx={cx} cy={cy} r={7} className="mm-dead" />;
              }
              if (s.kind === "inhibitor") {
                return (
                  <rect
                    key={s.id}
                    x={cx - 8}
                    y={cy - 8}
                    width={16}
                    height={16}
                    transform={`rotate(45 ${cx} ${cy})`}
                    className={`mm-inhibitor ${s.team}`}
                  />
                );
              }
              return (
                <polygon
                  key={s.id}
                  points={`${cx},${cy - 13} ${cx + 10},${cy + 8} ${cx - 10},${cy + 8}`}
                  className={`mm-tower ${s.team}`}
                />
              );
            })
          : null}
        {frame
          ? (frame.camps ?? []).map((c) => {
              const cx = c.x * PX;
              const cy = c.y * PX;
              if (c.kind === "objective") {
                const cls = c.alive
                  ? c.archetype === "leviathan"
                    ? "mm-objective leviathan"
                    : "mm-objective serpent"
                  : "mm-objective dead";
                return (
                  <g key={c.id} className={cls}>
                    {c.alive ? <circle cx={cx} cy={cy} r={24} className="mm-objective-pulse" /> : null}
                    <rect
                      x={cx - 10}
                      y={cy - 10}
                      width={20}
                      height={20}
                      transform={`rotate(45 ${cx} ${cy})`}
                    />
                  </g>
                );
              }
              if (!c.alive) return null;
              const cx2 = cx;
              const cy2 = cy;
              return c.archetype === "buff" ? (
                <circle key={c.id} cx={cx2} cy={cy2} r={8.5} className={`mm-camp-buff ${c.side}`} />
              ) : (
                <circle key={c.id} cx={cx2} cy={cy2} r={5} className={`mm-camp-minor ${c.side}`} />
              );
            })
          : null}
        {frame
          ? frame.champions
              .filter((c) => c.alive && (fog === "off" || isFrameUnitVisible(frame, fog, c.team, c.x, c.y)))
              .map((c) => {
                const cx = c.x * PX;
                const cy = c.y * PX;
                const low = c.maxHp > 0 && c.hp / c.maxHp <= 0.3;
                return (
                  <g key={c.id} className={`mm-champ-group ${c.team}`}>
                    {c.recall ? <circle cx={cx} cy={cy} r={19} className="mm-recall" /> : null}
                    <circle cx={cx} cy={cy} r={11} className={`mm-champ ${c.team} ${low ? "low" : ""}`} />
                  </g>
                );
              })
          : null}
        {frame
          ? (frame.wards ?? [])
              .filter((w) => fog === "off" || isFrameWardVisible(frame, fog, w))
              .map((w) => (
                <circle
                  key={w.id}
                  cx={w.x * PX}
                  cy={w.y * PX}
                  r={w.kind === "control" ? 7 : 5}
                  className={`mm-ward ${w.team} ${w.kind}`}
                />
              ))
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
      <span className="minimap-tag">MINIMAP</span>
      <span className="minimap-live">
        <i />
        CAM
      </span>
    </div>
  );
}
