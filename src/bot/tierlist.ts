import { ButtonStyle, ComponentType } from 'discord.js';
import { catalog } from '../catalog.ts';
import { combatStats } from '../build-score.ts';
import { calculateCharacter } from '../character.ts';
import { decodeCharacter } from '../character-code.ts';
import { sheetTitle } from '../character-present.ts';
import { renderSheet } from '../sheet.ts';
import { listName, rankClass, rankOf, TierStore } from '../tierlist.ts';
import type { Ranked, TierEntry } from '../tierlist.ts';

/**
 * Tier list settings, from the environment:
 * TIERLIST_FILE, where entries are kept (default storage/tierlist.json);
 * TIERLIST_REVIEWER_IDS, the Discord user IDs, comma-separated, who can approve, reject and remove entries;
 *   each gets new submissions by DM;
 * TIERLIST_REVIEW_CHANNEL_ID, optional: a channel to post submissions to instead of the DMs.
 */
export const tierConfig = {
  reviewChannelId: process.env.TIERLIST_REVIEW_CHANNEL_ID?.trim() || undefined,
  reviewerIds: (process.env.TIERLIST_REVIEWER_IDS ?? '').split(',').map(id => id.trim()).filter(Boolean),
};
export const tierStore = new TierStore(process.env.TIERLIST_FILE?.trim() || 'storage/tierlist.json');

export const isReviewer = (userId: string, reviewerIds = tierConfig.reviewerIds) => reviewerIds.includes(userId);

/** The sheet's Rank for a calculated build, from the approved entries. */
export const sheetRank = (result: Parameters<typeof rankOf>[1], store = tierStore) => rankOf(store.entries('approved'), result);

const { classes } = catalog.character;

const whole = (value: number) => Math.round(value).toLocaleString('en-US');
// What each list shows beside a build: the number it ranks by, in words players know.
const shown: Record<string, (item: Ranked) => string> = {
  dps: item => `${whole(combatStats(item.result).dps)} DPS`,
  find: item => `+${(item.result.stats.itemFind * 100).toFixed(1)}% Item Find`,
};
const line = (list: string, item: Ranked) => `**${item.tier ?? '–'}** #${item.place} ${sheetTitle(item.result)} · Lv ${item.result.level} · `
  + `${shown[list]?.(item) ?? `score ${whole(item.score)}`} · <@${item.entry.userId}>`;

const maxMessage = 2000;
/** The public /tierlist reply. Mentions are shown but never ping. */
export function tierListReply(input: { class?: string | null; list?: string | null }, store = tierStore) {
  const list = input.list ?? 'overall';
  const ids = input.class ? [input.class] : Object.keys(classes);
  const perClass = input.class ? 25 : 5;
  const sections = ids.map(id => {
    const ranked = rankClass(store.entries('approved'), id, list);
    return ranked.length ? [`__${classes[id].name}__`, ...ranked.slice(0, perClass).map(item => line(list, item))].join('\n') : '';
  }).filter(Boolean);
  const title = `**Tier list · ${listName(list)}**`;
  const body = sections.length ? sections.join('\n\n')
    : 'No verified builds yet. Post a sheet with `/playerstats` and press **Submit to tier list**.';
  let content = `${title}\n${body}`;
  if (content.length > maxMessage) content = `${content.slice(0, maxMessage - 2).replace(/\n[^\n]*$/, '')}\n…`;
  return { content, allowedMentions: { parse: [] } };
}

const button = (custom_id: string, label: string, style: ButtonStyle) => ({ type: ComponentType.Button, style, custom_id, label });
const reviewButtons = (entry: TierEntry) => ({
  type: ComponentType.ActionRow,
  components: entry.status === 'pending'
    ? [button(`tier:approve:${entry.id}`, 'Approve', ButtonStyle.Success), button(`tier:reject:${entry.id}`, 'Reject', ButtonStyle.Danger)]
    : entry.status === 'approved' ? [button(`tier:remove:${entry.id}`, 'Remove from tier list', ButtonStyle.Secondary)] : [],
});

const reviewText = (entry: TierEntry, removedBy?: string) => {
  const state = removedBy ? `Removed by <@${removedBy}>` : entry.status === 'pending' ? 'Waiting for review'
    : `${entry.status === 'approved' ? 'Approved' : 'Rejected'} by <@${entry.reviewerId}>`;
  return [`**Tier list submission** \`${entry.id}\` from <@${entry.userId}> · ${state}`, `Character code: \`${entry.code}\``].join('\n');
};

/** The message posted to the review channel: the sheet, its code and the review buttons. */
export async function reviewMessage(entry: TierEntry) {
  const result = calculateCharacter(decodeCharacter(entry.code));
  const row = reviewButtons(entry);
  return {
    content: reviewText(entry), allowedMentions: { parse: [] },
    files: [{ attachment: await renderSheet(result), name: 'character-sheet.png' }],
    components: row.components.length ? [row] : [],
  };
}

/** The review message after a decision: same text with the new state, and only the buttons that still apply. */
export function reviewedMessage(entry: TierEntry, removedBy?: string) {
  const row = reviewButtons(entry);
  return { content: reviewText(entry, removedBy), allowedMentions: { parse: [] }, components: !removedBy && row.components.length ? [row] : [] };
}

/** What a review button does. Throws a user-facing error for anyone who isn't a reviewer. */
export function reviewAction(customId: string, userId: string, store = tierStore, reviewerIds = tierConfig.reviewerIds) {
  if (!isReviewer(userId, reviewerIds)) throw new Error('Only tier list reviewers can do that.');
  const [, action, id] = customId.split(':');
  if (action === 'remove') return { entry: store.remove(id), action };
  if (action !== 'approve' && action !== 'reject') throw new Error('Unknown button.');
  return { entry: store.review(id, action === 'approve', userId), action };
}

/** The message sent to the submitter after a review. */
export function decisionNotice(entry: TierEntry, action: string, store = tierStore) {
  const result = calculateCharacter(decodeCharacter(entry.code));
  const what = `Your level ${result.level} ${result.class.name} build${result.name ? ` (${result.name})` : ''}`;
  if (action === 'approve') return `${what} is verified and on the tier list: ${sheetRank(result, store) ?? 'ranked'}. See \`/tierlist\`.`;
  if (action === 'remove') return `${what} was taken off the tier list.`;
  return `${what} wasn't verified for the tier list. Ask a reviewer why, or submit it again after a change.`;
}
