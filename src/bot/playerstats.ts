import { ButtonStyle, ComponentType, TextInputStyle } from 'discord.js';
import type { APIModalInteractionResponseCallbackData } from 'discord.js';
import { catalog, getItem } from '../catalog.ts';
import { calculateCharacter, maxNameLength, sheetPerks } from '../character.ts';
import type { CharacterInput } from '../character.ts';
import { characterCodeFor, classIdFor, decodeCharacter, parseBuffs, parseGear, parsePoints, readPaste } from '../character-code.ts';
import { sheetText } from '../character-present.ts';
import { loadoutSlots } from '../loadout.ts';
import type { LoadoutPiece, LoadoutSlot } from '../loadout.ts';
import { encodeBuild } from '../share-code.ts';
import { renderSheet } from '../sheet.ts';
import { collageReply } from './handlers.ts';
import { findPlayer, playerHeading, sheetRank, tierStore } from './tierlist.ts';

const { character } = catalog;

/** /playerstats options, as Discord gives them: null when left out. Perk ranks are keyed by perk ID. */
export interface PlayerStatsInput {
  code?: string | null; class?: string | null; level?: number | null; name?: string | null; gear?: string | null;
  points?: Partial<Record<string, number | null>>; glory?: number | null; perks?: Partial<Record<string, number | null>>;
}

const defined = <T>(record: Partial<Record<string, T | null>> = {}) =>
  Object.fromEntries(Object.entries(record).filter((entry): entry is [string, T] => entry[1] != null));

/** Turns /playerstats options into a character: from scratch, or a character code with the options given changing it. */
export function toCharacter(input: PlayerStatsInput): CharacterInput {
  // Either box takes whatever Copy gave; gear pasted in `gear` replaces the code's gear.
  const fromCode = input.code ? readPaste(input.code) : {};
  const fromGear = input.gear ? readPaste(input.gear) : {};
  const base = { ...fromGear, ...fromCode, gear: fromGear.gear ?? fromCode.gear };
  const classId = input.class ? classIdFor(input.class) : base.classId;
  const level = input.level ?? base.level;
  if (!classId || !level) {
    throw new Error('Give a `class` and `level`. Or open your Character window in Mevein before you click Copy, so the copy includes them.');
  }
  return {
    classId, level,
    name: input.name ?? base.name,
    points: { ...base.points, ...defined(input.points) },
    buffs: { glory: input.glory ?? base.buffs?.glory, perks: { ...base.buffs?.perks, ...defined(input.perks) } },
    gear: base.gear,
  };
}

// Buttons under each sheet. Like the item cards, they read the character code from the message they are attached to.
const button = (custom_id: string, label: string, disabled = false) =>
  ({ type: ComponentType.Button, style: ButtonStyle.Secondary, custom_id, label, disabled });
const sheetButtons = {
  type: ComponentType.ActionRow,
  components: [
    button('sheet:code', 'Share code'), button('sheet:gear', 'View gear'), button('sheet:edit', 'Edit build'),
    button('sheet:text', 'Stats as text'), button('sheet:tierlist', 'Submit to tier list'),
  ],
};
// A tier list player's sheet is already on the list, and isn't the poster's to submit.
const tierListSheetButtons = { ...sheetButtons, components: sheetButtons.components.filter(b => b.custom_id !== 'sheet:tierlist') };

/** The public sheet: a PNG character sheet, its character code, and the buttons. */
export async function sheetReply(input: CharacterInput) {
  const calculated = calculateCharacter(input);
  const result = { ...calculated, rank: sheetRank(calculated) };
  return {
    content: `Character code: \`${characterCodeFor(result)}\``,
    files: [{ attachment: await renderSheet(result), name: 'character-sheet.png', description: sheetText(result).replace(/[*_]/g, '').slice(0, 1024) }],
    components: [sheetButtons],
  };
}

/**
 * /playerstats tierlist: the approved build of a player on the tier list, as a public sheet (or text) under their
 * name. Throws a user-facing error when no approved build matches.
 */
export async function tierListSheetReply(player: string, format?: string | null, store = tierStore) {
  const entry = findPlayer(player, store);
  const calculated = calculateCharacter(decodeCharacter(entry.code));
  const result = { ...calculated, rank: sheetRank(calculated, store) };
  const heading = playerHeading(entry, 'build');
  const code = `Character code: \`${characterCodeFor(result)}\``;
  const allowedMentions = { parse: [] };
  if (format === 'text') return { content: `${heading}\n${sheetText(result)}\n${code}`, allowedMentions };
  return {
    content: `${heading}\n${code}`, allowedMentions, components: [tierListSheetButtons],
    files: [{ attachment: await renderSheet(result), name: 'character-sheet.png', description: sheetText(result).replace(/[*_]/g, '').slice(0, 1024) }],
  };
}

/** /playerstats: a public sheet, or with format:Text the same stats as public text. */
export async function playerStatsReply(input: PlayerStatsInput & { format?: string | null }) {
  const character = toCharacter(input);
  if (input.format !== 'text') return sheetReply(character);
  const calculated = calculateCharacter(character);
  const result = { ...calculated, rank: sheetRank(calculated) };
  return { content: `${sheetText(result)}\nCharacter code: \`${characterCodeFor(result)}\`` };
}

/** Reads the character code from a sheet message. */
export function codeFromSheet(messageContent: string) {
  const code = messageContent.match(/`(mvc1:[^`]+)`/)?.[1];
  if (!code) throw new Error('This sheet has no character code to read.');
  return code;
}

/** The private reply to the Share code, View gear and Stats as text buttons. */
export async function sheetButtonReply(customId: string, messageContent: string) {
  const code = codeFromSheet(messageContent);
  // The code alone, without formatting, so long-press → Copy Text copies exactly the code.
  if (customId === 'sheet:code') return { content: code };
  const input = decodeCharacter(code);
  if (customId === 'sheet:text') {
    const result = calculateCharacter(input);
    return { content: sheetText({ ...result, rank: sheetRank(result) }) };
  }
  if (customId === 'sheet:gear') {
    const pieces: LoadoutPiece[] = (input.gear ?? []).flatMap(build => {
      const slot = getItem(build.id).slot as LoadoutSlot;
      return loadoutSlots.includes(slot) ? [{ slot, code: encodeBuild(build), build }] : [];
    });
    if (!pieces.length) return { content: 'This build has no gear.' };
    return collageReply(pieces);
  }
  throw new Error('Unknown button.');
}

const editId = 'sheet:edit';
const field = (custom_id: string, label: string, value: string, style = TextInputStyle.Short, extra = {}) => ({
  type: ComponentType.ActionRow as const,
  components: [{ type: ComponentType.TextInput as const, custom_id, label, style, value: value || undefined, required: false, ...extra }],
});
const perkExample = sheetPerks.map(id => `${character.guildPerks[id].name} 5`).join(', ');

/** The Edit build box, filled in with the sheet's current build. */
export function editModal(messageContent: string): APIModalInteractionResponseCallbackData {
  const result = calculateCharacter(decodeCharacter(codeFromSheet(messageContent)));
  const points = character.attributes.filter(stat => result.points[stat]).map(stat => `${stat.toUpperCase()} ${result.points[stat]}`).join(', ');
  const buffs = [result.glory ? `Glory ${result.glory}` : '',
    ...Object.entries(result.perks).map(([id, rank]) => `${character.guildPerks[id].name} ${rank}`)].filter(Boolean).join(', ');
  const gear = characterCodeFor(result).split(' ').slice(1).join(' ');
  return {
    custom_id: editId,
    title: 'Edit build',
    components: [
      field('class', 'Class and level', `${result.class.name} ${result.level}`, TextInputStyle.Short, { required: true, placeholder: 'Dark Sigil 99' }),
      field('name', 'Character name', result.name ?? '', TextInputStyle.Short, { max_length: maxNameLength }),
      field('points', 'Attribute points', points, TextInputStyle.Short, { placeholder: 'STR 40, STA 20, INT 150' }),
      field('buffs', 'Buffs', buffs, TextInputStyle.Short, { placeholder: `Glory 3, ${perkExample}` }),
      field('gear', 'Gear: item share codes or a Toolkit export', gear, TextInputStyle.Paragraph, { max_length: 4000 }),
    ],
  };
}

/** Reads a submitted Edit build box into a character. Throws a user-facing error for anything invalid. */
export function characterFromEdit(values: Record<string, string>): CharacterInput {
  const match = values.class.trim().match(/^(.*?)\s*(?:level|lv\.?)?\s*(\d+)$/i);
  if (!match) throw new Error('Write the class and level like "Dark Sigil 99".');
  const buffs = parseBuffs(values.buffs ?? '');
  const input = {
    classId: classIdFor(match[1]), level: Number(match[2]), name: values.name || undefined,
    points: parsePoints(values.points ?? ''), buffs, gear: parseGear(values.gear ?? ''),
  };
  calculateCharacter(input); // validates every field
  return input;
}

export const editModalId = editId;
