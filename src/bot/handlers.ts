import { getItem, searchItems } from '../catalog.ts';
import type { Item, Slot } from '../catalog.ts';
import { renderCard } from '../card.ts';
import { tooltipText } from '../present.ts';
import { parseBonuses } from '../bonuses.ts';
import { decodeBuild, shareCodeFor } from '../share-code.ts';
import type { Build } from '../share-code.ts';
import { calculateItem } from '../stats.ts';

/** Plain reply shape; discord.js accepts it directly in interaction.reply(). */
export interface CardReply {
  content: string;
  files: { attachment: Buffer; name: string; description: string }[];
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
  const shareCode = shareCodeFor(result);
  const [title, ...details] = tooltipText(result);
  const content = [`**${title}**`, ...details, `Share code: \`${shareCode}\``].join('\n');
  const png = await renderCard(result);
  return {
    content,
    files: [{
      attachment: png,
      name: `${result.item.id}.png`,
      description: [title, ...details].join('. ').slice(0, 1024),
    }],
  };
}

export function buildReply(input: {
  item: string; quality?: number | null; upgrade?: number | null; corruption?: number | null; bonuses?: string | null;
}) {
  const item = resolveItem(input.item);
  return cardReply({
    id: item.id, quality: input.quality ?? undefined, upgrade: input.upgrade ?? 0,
    corruption: input.corruption ?? undefined, bonuses: input.bonuses ? parseBonuses(input.bonuses) : undefined,
  });
}

export function viewReply(code: string) {
  return cardReply(decodeBuild(code));
}

export function searchReply(query: string, slot?: Slot) {
  const matches = searchItems(query, slot);
  if (!matches.length) return 'No wearable items match that search.';
  const shown = matches.slice(0, 20).map(item => `\`${item.id}\` ${choiceName(item)}`);
  if (matches.length > shown.length) shown.push(`…and ${matches.length - shown.length} more. Narrow the search.`);
  return shown.join('\n');
}
