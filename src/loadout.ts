import { getItem } from './catalog.ts';
import type { Slot } from './catalog.ts';
import { decodeBuild } from './share-code.ts';
import type { Build } from './share-code.ts';

/** Gear slots in the order a version 1 export lists them; see docs/loadout-format.md. */
export const loadoutSlots = ['weapon', 'helmet', 'armor', 'boots', 'ring', 'necklace', 'cape'] as const satisfies readonly Slot[];
export type LoadoutSlot = typeof loadoutSlots[number];
export interface LoadoutPiece { slot: LoadoutSlot; code: string; build: Build }

// Discord's modal text box holds up to 4,000 characters; a full set of gear exports in under 1,500.
export const maxLoadoutLength = 4000;
const slotNames: Record<LoadoutSlot, string> = {
  weapon: 'Weapon', helmet: 'Helmet', armor: 'Armor', boots: 'Boots', ring: 'Ring', necklace: 'Necklace', cape: 'Cape',
};

/**
 * Reads a mevein-loadout export, as copied by Mevein Toolkit's gear export, and validates every item.
 * Returns the pieces in slot order. Throws a user-facing error for anything invalid.
 */
export function parseLoadout(text: string): LoadoutPiece[] {
  if (text.length > maxLoadoutLength) throw new Error(`That export is too long: it can be at most ${maxLoadoutLength.toLocaleString('en-US')} characters.`);
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error('That isn\'t a gear export. In Mevein, open your inventory, click Copy, and paste the result here.');
  }
  const loadout = value as { format?: unknown; version?: unknown; equipment?: unknown };
  if (!loadout || typeof loadout !== 'object' || loadout.format !== 'mevein-loadout') {
    throw new Error('That isn\'t a gear export. In Mevein, open your inventory, click Copy, and paste the result here.');
  }
  if (loadout.version !== 1) {
    throw new Error(`This export is format version ${String(loadout.version)}, and the bot reads version 1. Update Mevein Toolkit and the bot to matching versions.`);
  }
  if (!Array.isArray(loadout.equipment) || !loadout.equipment.length) throw new Error('That export holds no gear.');
  if (loadout.equipment.length > loadoutSlots.length) throw new Error(`That export lists ${loadout.equipment.length} items; there are only ${loadoutSlots.length} gear slots.`);

  const pieces = new Map<LoadoutSlot, LoadoutPiece>();
  for (const entry of loadout.equipment as { slot?: unknown; code?: unknown }[]) {
    const slot = entry?.slot as LoadoutSlot;
    if (!loadoutSlots.includes(slot)) {
      throw new Error(`"${String(entry?.slot)}" isn't a gear slot. Exports list ${loadoutSlots.join(', ')}.`);
    }
    if (pieces.has(slot)) throw new Error(`The ${slotNames[slot]} slot appears twice.`);
    if (typeof entry.code !== 'string') throw new Error(`The ${slotNames[slot]} slot has no share code.`);
    let build: Build;
    try {
      build = decodeBuild(entry.code);
    } catch (error) {
      throw new Error(`${slotNames[slot]}: ${error instanceof Error ? error.message : 'invalid share code.'}`);
    }
    const item = getItem(build.id);
    if (item.slot !== slot) throw new Error(`${slotNames[slot]}: ${item.name} isn't worn in that slot.`);
    pieces.set(slot, { slot, code: entry.code.trim(), build });
  }
  return loadoutSlots.flatMap(slot => pieces.get(slot) ?? []);
}

export const loadoutSlotName = (slot: LoadoutSlot) => slotNames[slot];
