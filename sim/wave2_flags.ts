/**
 * Wave-2 edge-case flags (integration brief §7). Defaults follow owner rulings,
 * not the brief's older narrowest-reading defaults.
 */
export type DisplacementCenterline = "caster_facing" | "caster_right";
export type YarrowWardCheck = "cast_start" | "release";

const WAVE2_FLAG_DEFAULTS = {
  ostra_seawall_includes_self: false,
  displacement_centerline: "caster_facing" as DisplacementCenterline,
  fenwick_reed_ring_snap_if_ally_dead: true,
  yarrow_harvest_moon_ward_check: "cast_start" as YarrowWardCheck,
  fenwick_lit_on_self_damage: true,
};

export const WAVE2_FLAGS = { ...WAVE2_FLAG_DEFAULTS };

export function setWave2Flags(partial: Partial<typeof WAVE2_FLAGS>): void {
  Object.assign(WAVE2_FLAGS, partial);
}

export function resetWave2Flags(): void {
  Object.assign(WAVE2_FLAGS, WAVE2_FLAG_DEFAULTS);
}
