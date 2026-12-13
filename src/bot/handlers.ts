import { ButtonStyle, ComponentType, TextInputStyle } from 'discord.js';
import type { APIModalInteractionResponseCallbackData } from 'discord.js';
import { getItem, searchItems } from '../catalog.ts';
import type { Item, Slot } from '../catalog.ts';
import { renderCard } from '../card.ts';
import { renderCollage } from '../collage.ts';
import { loadoutSlotName, maxLoadoutLength } from '../loadout.ts';
import type { LoadoutPiece } from '../loadout.ts';
import { itemTitle, tooltipText } from '../present.ts';
import { parseBonuses, parseJewels } from '../input.ts';
import { decodeBuild, shareCodeFor } from '../share-code.ts';
import type { Build } from '../share-code.ts';
import { calculateItem } from '../stats.ts';
import { commands } from './commands.ts';

/** Plain reply shape; discord.js accepts it directly in interaction.reply(). */
export interface CardReply {
  content: string;
  files: { attachment: Buffer; name: string; description: string }[];
  components: typeof cardButtons[];
}

// Buttons under each card. Discord caps a button ID at 100 characters and share codes can be longer,
// so the buttons carry no code: handleCardButton reads it from the message they are attached to.
const button = (custom_id: string, label: string) => ({ type: ComponentType.Button, style: ButtonStyle.Secondary, custom_id, label });
const cardButtons = {
  type: ComponentType.ActionRow,
  components: [button('card:code', 'Share code'), button('card:command', 'Command'), button('card:raw', 'Stats as text')],
};

/** The private reply to a card button, from the card message's text. */
export function cardButtonReply(customId: string, messageContent: string) {
  const code = messageContent.match(/`(mv1:[^`]+)`/)?.[1];
  if (!code) throw new Error('This card has no share code to read.');
  // The code alone, without formatting, so long-press → Copy Text copies exactly the code.
  if (customId === 'card:code') return code;
  // A slash command anyone can paste into Discord to post this same card.
  if (customId === 'card:command') return `/item view code:${code}`;
  if (customId === 'card:raw') return rawReply(decodeBuild(code));
  throw new Error('Unknown button.');
}

const maxChoices = 25;

function choiceName(item: Item) {
  const details = [item.tier, item.weapon?.replace('_', ' ') ?? item.slot,
    item.requiredLevel ? `Lv ${item.requiredLevel}` : undefined].filter(Boolean).join(' · ');
  return `${item.name} (${details})`.slice(0, 100);
}

/** Item suggestions for the slash-command autocomplete. */
export function autocompleteItems(query: string, slot?: Slot) {
  return searchItems(query, slot).slice(0, maxChoices)
    .map(item => ({ name: choiceName(item), value: item.id }));
}

/** Accepts an ID chosen from autocomplete, or a typed name that matches exactly one item. */
export function resolveItem(input: string) {
  try {
    return getItem(input);
  } catch {
    const matches = searchItems(input);
    const exact = matches.filter(item => item.name.toLowerCase() === input.trim().toLowerCase());
    if (exact.length === 1) return exact[0];
    if (matches.length === 1) return matches[0];
    throw new Error(matches.length
      ? `"${input}" matches ${matches.length} items. Pick one from the suggestions.`
      : `No wearable item matches "${input}".`);
  }
}

export async function cardReply(build: Build): Promise<CardReply> {
  const result = calculateItem(build.id, build);
  const [title, ...details] = tooltipText(result);
  const png = await renderCard(result);
  return {
    content: `Share code: \`${shareCodeFor(result)}\``,
    files: [{
      attachment: png,
      name: `${result.item.id}.png`,
      description: [title, ...details].join('. ').slice(0, 1024),
    }],
    components: [cardButtons],
  };
}

/** The item's stats as text, for /item raw. */
export function rawReply(build: Build) {
  const result = calculateItem(build.id, build);
  const [title, ...details] = tooltipText(result);
  return [`**${title}**`, ...details, `Share code: \`${shareCodeFor(result)}\``].join('\n');
}

export interface BuildInput {
  item: string; quality?: number | null; upgrade?: number | null; corruption?: number | null;
  bonuses?: string | null; jewels?: string | null;
}

/** Turns /item build and /item raw options into a build. */
export function toBuild(input: BuildInput): Build {
  return {
    id: resolveItem(input.item).id, quality: input.quality ?? undefined, upgrade: input.upgrade ?? 0,
    corruption: input.corruption ?? undefined, bonuses: input.bonuses ? parseBonuses(input.bonuses) : undefined,
    jewels: input.jewels ? parseJewels(input.jewels) : undefined,
  };
}

export function buildReply(input: BuildInput) {
  return cardReply(toBuild(input));
}

export function viewReply(code: string) {
  return cardReply(decodeBuild(code));
}

/** Generated from the command definitions, so it stays current as commands change. */
export function helpReply() {
  const [item] = commands;
  return item.options!.map(sub => {
    const options = 'options' in sub ? sub.options ?? [] : [];
    const usage = options.map(option => option.required ? option.name : `[${option.name}]`).join(' ');
    return `**/item ${sub.name}** ${usage}\n${sub.description}`;
  }).join('\n\n');
}

export function searchReply(query: string, slot?: Slot) {
  const matches = searchItems(query, slot);
  if (!matches.length) return 'No wearable items match that search.';
  const shown = matches.slice(0, 20).map(item => `\`${item.id}\` ${choiceName(item)}`);
  if (matches.length > shown.length) shown.push(`…and ${matches.length - shown.length} more. Narrow the search.`);
  return shown.join('\n');
}

/** The paste box /item import opens. Discord allows up to 4,000 characters in one text box. */
export const importModal: APIModalInteractionResponseCallbackData = {
  custom_id: 'item:import',
  title: 'Import equipped gear',
  components: [{
    type: ComponentType.ActionRow,
    components: [{
      type: ComponentType.TextInput, custom_id: 'loadout', style: TextInputStyle.Paragraph, required: true,
      label: 'Gear export from Mevein Toolkit', max_length: maxLoadoutLength,
      placeholder: 'In Mevein, open your inventory, click Copy, and paste here.',
    }],
  }],
};

const maxMessage = 2000;

/** The public reply to an import: one collage image, and each item's share code so any card can be posted alone. */
export async function collageReply(pieces: LoadoutPiece[]) {
  const titles = pieces.map(piece => `${loadoutSlotName(piece.slot)}: ${itemTitle(calculateItem(piece.build.id, piece.build))}`);
  const withCodes = ['**Equipped gear**', ...pieces.map((piece, index) => `${titles[index]} · \`${piece.code}\``)].join('\n');
  return {
    // Discord caps a message at 2,000 characters; long bonus lists fall back to names only.
    content: withCodes.length <= maxMessage ? withCodes : ['**Equipped gear**', ...titles].join('\n'),
    files: [{ attachment: await renderCollage(pieces), name: 'equipped-gear.png', description: titles.join('. ').slice(0, 1024) }],
  };
}
