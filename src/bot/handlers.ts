import { ButtonStyle, ComponentType, TextInputStyle } from 'discord.js';
import type { APIModalInteractionResponseCallbackData } from 'discord.js';
import { abyssalVersions, catalog, getItem, searchItems } from '../catalog.ts';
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
  if (customId === 'card:command') return `/builditem code:${code}`;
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

/** The item's stats as text, for /builditem format:Text and the Stats as text button. */
export function rawReply(build: Build) {
  const result = calculateItem(build.id, build);
  const [title, ...details] = tooltipText(result);
  return [`**${title}**`, ...details, `Share code: \`${shareCodeFor(result)}\``].join('\n');
}

export interface BuildInput {
  item?: string | null; code?: string | null; quality?: number | null; upgrade?: number | null;
  corruption?: number | null; bonuses?: string | null; jewels?: string | null; abyssal?: boolean | null;
}

/** The Abyssal item a piece turns into. Throws a user-facing error when it has none, or one per class. */
export function abyssalOf(id: string) {
  const item = getItem(id);
  const versions = abyssalVersions(item);
  if (versions.length === 1) return versions[0].id;
  // Abyssal-tier wings such as Seraphic Wings still convert into Wings of the Abyss; other Abyssal pieces stay as they are.
  if (!versions.length && item.tier === 'Abyssal') return item.id;
  if (!versions.length) throw new Error(`${item.name} has no Abyssal version. Only Red-tier gear, and some wings and cloaks, become Abyssal.`);
  const names = versions.map(version => `${version.name} (${catalog.character.classes[version.characterClass ?? '']?.name ?? 'any class'})`);
  throw new Error(`${item.name} becomes a different Abyssal piece for each class. Give \`item\` with yours instead: ${names.join(', ')}.`);
}

/**
 * Turns /builditem options into a build: an item from scratch, or a share code with the options given changing it.
 * `item` with a code turns the copied item into another one, such as a dropped sword into its Abyssal version.
 */
export function toBuild(input: BuildInput): Build {
  if (!input.item && !input.code) throw new Error('Give an item name, or a share code in `code`.');
  const base: Build = input.code ? decodeBuild(input.code) : { id: resolveItem(input.item!).id, upgrade: 0 };
  if (input.item && input.abyssal) throw new Error('Give `item` or `abyssal`, not both: `abyssal` picks the item for you.');
  const id = input.item ? resolveItem(input.item).id : input.abyssal ? abyssalOf(base.id) : base.id;
  const upgrade = input.upgrade ?? base.upgrade;
  // A bonus value copied from a tooltip belongs to that item at that upgrade; for another item or upgrade, its roll decides it.
  const sameItem = id === base.id && upgrade === base.upgrade;
  const bonuses = input.bonuses ? parseBonuses(input.bonuses)
    : sameItem ? base.bonuses : base.bonuses?.map(({ stat, roll }) => ({ stat, roll }));
  return {
    ...base,
    id,
    quality: input.quality ?? base.quality,
    upgrade,
    corruption: input.corruption ?? base.corruption,
    bonuses,
    jewels: input.jewels ? parseJewels(input.jewels) : base.jewels,
  };
}

/** /builditem: a public card, or with format:Text the same stats as public text. */
export async function buildItemReply(input: BuildInput & { format?: string | null }) {
  const build = toBuild(input);
  return input.format === 'text' ? { content: rawReply(build) } : cardReply(build);
}

// Details the command definitions can't hold, shown when a command is picked in /help.
const helpNotes: Record<string, string> = {
  builditem: 'Start from `item`, or load a card with `code` and change it with the other options. '
    + 'To simulate a dropped item, right-click it in Mevein and choose **Copy code** ([Mevein Toolkit](https://github.com/kidev27/mevein-toolkit)), '
    + 'paste it in `code` and set `upgrade`, and `abyssal:True` for its Abyssal version '
    + '(or `item` to pick another item): quality, corruption, bonus rolls and jewels carry over, '
    + 'and bonus values are worked out again from the rolls. Changing `upgrade` recalculates them too. '
    + 'Every card has **Share code**, **Command** and **Stats as text** buttons; each answers only you.',
  playerstats: 'In Mevein, open your Character window and inventory, choose **Copy → Copy Character** ([Mevein Toolkit](https://github.com/kidev27/mevein-toolkit)) '
    + 'and paste it in `code`: it holds your class, level, points, glory and gear. Add guild perks with their options. '
    + 'Or pick a `class` and `level` and add points, buffs and `gear` yourself. A sheet\'s **Share code** loads in `code` too; the other options change it. Every sheet has **Share code**, **View gear**, '
    + '**Edit build** and **Stats as text** buttons; each answers only you, and Edit build posts a new sheet. '
    + '**Submit to tier list** sends your build for review; see `/tierlist`. '
    + 'Add `tierlist:` to post the approved build of a player on the tier list instead (names autocomplete).',
  tierlist: 'To enter, post your sheet with `/playerstats` and press **Submit to tier list**: a character name, level 75+ and all nine slots are required. Use the same button for updates. '
    + 'A reviewer verifies each build before it shows. Builds are ranked within their class, from F to SSS, '
    + 'by Overall (damage and survival), DPS or Item Find. Choose a character to see their sheet or gear privately.',
  finditems: 'Try `/finditems item:bow bonuses:DEX 30, Critical Chance 5%`. All bonus lines must match. '
    + 'Use a stat name alone for any value. Only displayed bonus values count, excluding base stats, rolls and jewels. '
    + 'Pick a result to open its card and copy its share code.',
  bosses: 'Alive bosses come first, then the rest by spawn time. Countdowns tick in Discord and show your own time zone. '
    + 'Timers come from the game website\'s public status (mevein.com/status.json) when you run the command.',
  viewgear: 'In Mevein, open your inventory and choose **Copy → Copy Gear Only** in the square beside the tool slot '
    + '([Mevein Toolkit](https://github.com/kidev27/mevein-toolkit)). Run `/viewgear` and paste the gear codes into the box. '
    + 'To compare items, paste up to 25 item codes, several for one slot if you like (`/playerstats` keeps one per slot). '
    + 'To see a tier list player\'s gear, use `/viewgear player:` and pick them as you type.',
};

/** The private /help reply: every command, and a menu that shows one command's options. Built from the definitions. */
export function helpReply(topic?: string) {
  const command = commands.find(entry => entry.name === topic);
  const content = command
    ? [`**/${command.name}** · ${command.description}`, helpNotes[command.name] ?? '',
      ...(command.options ?? []).map(option => `\`${option.name}\`${option.required ? '' : ' (optional)'}: ${option.description}`)]
      .filter(Boolean).join('\n')
    : ['**MeveinX commands**', ...commands.map(entry => `**/${entry.name}** · ${entry.description}`),
      '', 'Pick a command below for its options.'].join('\n');
  return {
    content,
    components: [{
      type: ComponentType.ActionRow,
      components: [{
        type: ComponentType.StringSelect, custom_id: 'help:topic', placeholder: 'Pick a command for details',
        options: commands.map(entry => ({
          label: `/${entry.name}`, value: entry.name, description: entry.description.slice(0, 100), default: entry.name === topic,
        })),
      }],
    }],
  };
}

/**
 * What to tell the user when a command fails. Errors the bot throws for users are plain Errors with a written
 * message; anything else (a Discord API error, a bug) is logged and replaced, so raw API text never reaches chat.
 */
export function userMessage(error: unknown, fallback = 'Something went wrong on our side. Try again in a moment.') {
  if (error instanceof Error && error.constructor === Error) return error.message;
  console.error(error);
  return fallback;
}

/** The paste box /viewgear opens. Discord allows up to 4,000 characters in one text box. */
export const importModal: APIModalInteractionResponseCallbackData = {
  custom_id: 'viewgear:paste',
  title: 'Import equipped gear',
  components: [{
    type: ComponentType.ActionRow,
    components: [{
      type: ComponentType.TextInput, custom_id: 'loadout', style: TextInputStyle.Paragraph, required: true,
      label: 'Gear copy, or up to 25 item codes', max_length: maxLoadoutLength,
      placeholder: 'In Mevein: inventory → Copy, then paste here. Repeat a slot to compare items.',
    }],
  }],
};

const maxMessage = 2000;

/** The public reply to /viewgear: one collage image, and each item's share code so any card can be posted alone. */
export async function collageReply(pieces: LoadoutPiece[]) {
  const titles = pieces.map(piece => `${loadoutSlotName(piece.slot)}: ${itemTitle(calculateItem(piece.build.id, piece.build))}`);
  const heading = new Set(pieces.map(piece => piece.slot)).size === pieces.length ? '**Equipped gear**' : '**Gear**';
  const withCodes = [heading, ...pieces.map((piece, index) => `${titles[index]} · \`${piece.code}\``)].join('\n');
  return {
    // Discord caps a message at 2,000 characters; long bonus lists fall back to names only.
    content: withCodes.length <= maxMessage ? withCodes : [heading, ...titles].join('\n'),
    files: [{ attachment: await renderCollage(pieces), name: 'equipped-gear.png', description: titles.join('. ').slice(0, 1024) }],
  };
}
