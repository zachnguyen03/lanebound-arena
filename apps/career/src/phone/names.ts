import { CHAMPION_SLOT } from "@lanebound/career";
import type { CareerPlayer } from "@lanebound/career";

/** Title-case champion ids for player-facing copy (vashti → Vashti). */
export function championDisplayName(id: string): string {
  return id
    .split("-")
    .map((part) => (part ? part.charAt(0).toUpperCase() + part.slice(1) : part))
    .join(" ");
}

const ROLE_LABEL: Record<string, string> = {
  top: "Top",
  jungle: "Jungle",
  mid: "Mid",
  adc: "ADC",
  support: "Support",
};

export function roleDisplayName(slot: string): string {
  return ROLE_LABEL[slot] ?? slot;
}

export function championRoleLine(id: string): string {
  const slot = CHAMPION_SLOT[id];
  return slot ? roleDisplayName(slot) : "—";
}

/**
 * World dump uses stand-in codes like P6461. Phone UI never shows those —
 * map each starter to a stable given name by club + slot order.
 */
const GIVEN = [
  "Fennick",
  "Odalie",
  "Wrenn",
  "Castor",
  "Lumi",
  "Rasko",
  "Nyx",
  "Hel",
  "Bram",
  "Sable",
  "Quill",
  "Vesper",
  "Tor",
  "Mae",
  "Isk",
  "Rowan",
] as const;

export function playerDisplayName(player: Pick<CareerPlayer, "id" | "name" | "primary_slot">, indexHint = 0): string {
  if (!/^P\d+$/i.test(player.name)) return player.name;
  let h = 0;
  for (let i = 0; i < player.id.length; i++) h = (h * 31 + player.id.charCodeAt(i)) >>> 0;
  return GIVEN[(h + indexHint) % GIVEN.length]!;
}

export function playerRoleLine(player: CareerPlayer, indexHint = 0): string {
  return `${playerDisplayName(player, indexHint)} · ${roleDisplayName(player.primary_slot)}`;
}
