import { getItem } from './catalog.ts';
import type { Slot } from './catalog.ts';
import { decodeBuild } from './share-code.ts';
import type { Build } from './share-code.ts';

/** Slots in the order an export lists them; version 2 adds the mount and pet. See docs/loadout-format.md. */
export const loadoutSlots = ['weapon', 'helmet', 'armor', 'boots', 'ring', 'necklace', 'cape', 'mount', 'pet'] as const satisfies readonly Slot[];
export type LoadoutSlot = typeof loadoutSlots[number];
const slotsByVersion: Record<number, readonly LoadoutSlot[]> = { 1: loadoutSlots.slice(0, 7), 2: loadoutSlots };
export interface LoadoutPiece { slot: LoadoutSlot; code: string; build: Build }

// Discord's modal text box holds up to 4,000 characters; a full set of gear exports in under 1,500.
export const maxLoadoutLength = 4000;
/** The most items /viewgear shows in one image when items may share a slot. */
export const maxViewItems = 25;
const slotNames: Record<LoadoutSlot, string> = {
  weapon: 'Weapon', helmet: 'Helmet', armor: 'Armor', boots: 'Boots', ring: 'Ring', necklace: 'Necklace', cape: 'Cape',
  mount: 'Mount', pet: 'Pet',
};

/**
 * Undoes Discord's emoji shortcodes in a pasted code. Discord turns the Archer's class ID, `:ninja:`, into 🥷 as the
 * text is sent, so `mvc1:ninja:l85` arrives as `mvc1🥷l85`.
 */
export const undoDiscordEmoji = (text: string) => text.replace(/\u{1F977}\uFE0F?/gu, ':ninja:');

const notAnExport = () =>
  new Error('That isn\'t a gear export. In Mevein, open your inventory, click Copy, and paste the result here.');

/**
 * Reads gear as Mevein Toolkit copies it: item share codes separated by spaces, after a character code's first part
 * when the copy includes the character. Also reads the older JSON export. Returns the pieces in slot order.
 * With `repeats` (for /viewgear), items may share a slot, up to maxViewItems, and keep their pasted order within it.
 * Throws a user-facing error for anything invalid.
 */
export function parseLoadout(text: string, { repeats = false } = {}): LoadoutPiece[] {
  if (text.length > maxLoadoutLength) throw new Error(`That export is too long: it can be at most ${maxLoadoutLength.toLocaleString('en-US')} characters.`);
  const trimmed = undoDiscordEmoji(text).trim();
  if (trimmed.startsWith('{')) return parseJsonLoadout(trimmed);
  const codes = trimmed.split(/\s+/);
  // A character code starts with its class, level and points; only the item codes after it are gear.
  if (/^mvc1:/i.test(codes[0])) codes.shift();
  if (!codes.length || !codes[0]) throw new Error('That export holds no gear.');
  if (!codes.every(code => /^mv1:/i.test(code))) throw notAnExport();
  if (repeats && codes.length > maxViewItems) throw new Error(`That's ${codes.length} items; one image shows up to ${maxViewItems}.`);
  const pieces: LoadoutPiece[] = [];
  for (const code of codes) {
    const build = decodeBuild(code);
    const item = getItem(build.id);
    const slot = item.slot as LoadoutSlot;
    if (!loadoutSlots.includes(slot)) throw new Error(`${item.name} isn't worn in an equipment slot.`);
    if (!repeats && pieces.some(piece => piece.slot === slot)) throw new Error(`Two items are in the ${slotNames[slot]} slot.`);
    pieces.push({ slot, code, build });
  }
  return loadoutSlots.flatMap(slot => pieces.filter(piece => piece.slot === slot));
}

/** Reads the JSON export of Mevein Toolkit 0.4 and 0.5, kept so older copies still work. */
function parseJsonLoadout(text: string): LoadoutPiece[] {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw notAnExport();
  }
  const loadout = value as { format?: unknown; version?: unknown; equipment?: unknown };
  if (!loadout || typeof loadout !== 'object' || loadout.format !== 'mevein-loadout') {
    throw notAnExport();
  }
  const slots = slotsByVersion[loadout.version as number];
  if (!slots) {
    throw new Error(`This export is format version ${String(loadout.version)}, and the bot reads versions ${Object.keys(slotsByVersion).join(' and ')}. Update Mevein Toolkit and the bot to matching versions.`);
  }
  if (!Array.isArray(loadout.equipment) || !loadout.equipment.length) throw new Error('That export holds no gear.');
  if (loadout.equipment.length > slots.length) throw new Error(`That export lists ${loadout.equipment.length} items; there are only ${slots.length} slots.`);

  const pieces = new Map<LoadoutSlot, LoadoutPiece>();
  for (const entry of loadout.equipment as { slot?: unknown; code?: unknown }[]) {
    const slot = entry?.slot as LoadoutSlot;
    if (!slots.includes(slot)) {
      throw new Error(`"${String(entry?.slot)}" isn't a slot in this export version. It lists ${slots.join(', ')}.`);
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
