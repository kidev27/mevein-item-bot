import { catalog } from './catalog.ts';
import { calculateCharacter, sheetPerks } from './character.ts';
import type { CharacterInput, CharacterResult } from './character.ts';
import { decodeBuild, shareCodeFor } from './share-code.ts';
import { parseLoadout, undoDiscordEmoji } from './loadout.ts';
import type { Build } from './share-code.ts';

const { character } = catalog;
const prefix = 'mvc1';

/**
 * Encodes a character as `mvc1:warrior:l99:str40:sta20:glory3:perk-hp5`, followed by each worn item's `mv1` share code,
 * separated by spaces. `name-` holds the character name, URL-encoded.
 */
export function characterCodeFor(result: CharacterResult) {
  const parts = [prefix, result.class.id, `l${result.level}`];
  for (const stat of character.attributes) if (result.points[stat]) parts.push(`${stat}${result.points[stat]}`);
  if (result.glory) parts.push(`glory${result.glory}`);
  for (const id of sheetPerks) if (result.perks[id]) parts.push(`perk-${id}${result.perks[id]}`);
  if (result.name) parts.push(`name-${encodeURIComponent(result.name)}`);
  return [parts.join(':'), ...result.gear.map(shareCodeFor)].join(' ');
}

const invalid = () => new Error('That is not a valid character code.');

/** Parses and validates a character code. Throws a user-facing error for anything invalid. */
export function decodeCharacter(code: string): CharacterInput {
  const [head, ...items] = undoDiscordEmoji(code).trim().split(/\s+/);
  const [version, classId, ...rest] = head.split(':');
  if (version?.toLowerCase() !== prefix || !classId) throw invalid();
  const input: CharacterInput = { classId: classId.toLowerCase(), level: 0, points: {}, buffs: { perks: {} }, gear: items.map(decodeBuild) };
  for (const part of rest) {
    const name = part.match(/^name-(.+)$/);
    if (name) {
      try { input.name = decodeURIComponent(name[1]); } catch { throw invalid(); }
      continue;
    }
    const match = part.toLowerCase().match(/^(perk-)?([a-z]+)(\d+)$/);
    if (!match) throw invalid();
    const [, perk, key, number] = match;
    if (perk) input.buffs!.perks![key] = Number(number);
    else if (key === 'l') input.level = Number(number);
    else if (key === 'glory') input.buffs!.glory = Number(number);
    else if (character.attributes.includes(key)) input.points![key] = Number(number);
    else throw invalid();
  }
  calculateCharacter(input); // validates every field
  return input;
}

const attributeNames = new Map(character.attributes.map(stat => [stat, stat]));
const perkNames = new Map(sheetPerks.map(id => [character.guildPerks[id].name.toLowerCase(), id]));

/** Reads attribute points written as "STR 40, STA 20" (blank for none). */
export function parsePoints(text: string) {
  const points: Record<string, number> = {};
  for (const part of text.split(/[,;\n]/).map(entry => entry.trim()).filter(Boolean)) {
    const match = part.match(/^([a-z]+)\s*:?\s*(\d+)$/i);
    const stat = match && attributeNames.get(match[1].toLowerCase());
    if (!stat) throw new Error(`Couldn't read "${part}". Write points like "STR 40, STA 20".`);
    points[stat] = Number(match[2]);
  }
  return points;
}

/** Reads buffs written as "Glory 3, Vitality 5, Lucky 2" (blank for none). */
export function parseBuffs(text: string) {
  const buffs = { glory: 0, perks: {} as Record<string, number> };
  for (const part of text.split(/[,;\n]/).map(entry => entry.trim()).filter(Boolean)) {
    const match = part.match(/^([a-z]+)\s*:?\s*(\d+)$/i);
    const key = match?.[1].toLowerCase();
    if (key === 'glory') buffs.glory = Number(match![2]);
    else if (key && perkNames.has(key)) buffs.perks[perkNames.get(key)!] = Number(match![2]);
    else throw new Error(`Couldn't read "${part}". Write buffs like "Glory 3, ${sheetPerks.map(id => `${character.guildPerks[id].name} 5`).join(', ')}".`);
  }
  return buffs;
}

/** Reads gear as Mevein Toolkit copies it, or as item share codes separated by spaces (blank for none). */
export function parseGear(text: string): Build[] {
  return text.trim() ? parseLoadout(text).map(piece => piece.build) : [];
}

/** Reads a paste: a character code (Mevein Toolkit copies one when it could read the Character window), or gear alone. */
export function readPaste(text: string): Partial<CharacterInput> {
  text = text.trim().replace(/^\/playerstats\s+code:\s*/i, '');
  return /^\s*mvc1:/i.test(undoDiscordEmoji(text)) ? decodeCharacter(text) : { gear: parseGear(text) };
}

/** Reads a class by ID or in-game name, such as "ninja" or "Archer". */
export function classIdFor(text: string) {
  const key = text.trim().toLowerCase();
  const found = Object.entries(character.classes).find(([id, cls]) => id === key || cls.name.toLowerCase() === key);
  if (!found) throw new Error(`Unknown class "${text}". Pick one of: ${Object.values(character.classes).map(cls => cls.name).join(', ')}.`);
  return found[0];
}
