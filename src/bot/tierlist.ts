import type { APIActionRowComponent, APIStringSelectComponent } from 'discord.js';
import { parseLoadout } from '../loadout.ts';
import { collageReply } from './handlers.ts';
import { ButtonStyle, ComponentType, escapeMarkdown } from 'discord.js';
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
const line = (list: string, item: Ranked) => `**${item.tier ?? '–'}** #${item.place} ${escapeMarkdown(sheetTitle(item.result))} · Lv ${item.result.level} · `
  + `${shown[list]?.(item) ?? `score ${whole(item.score)}`}`;

type BrowseInput = { class?: string | null; list?: string | null; page?: number };
const pageSize = 10;
const noMentions = { parse: [] };
const nav = (id: string, label: string, disabled = false) =>
  ({ type: ComponentType.Button, style: ButtonStyle.Secondary, custom_id: id, label, disabled } as const);

export function tierListReply(input: BrowseInput, store = tierStore) {
  const list = input.list ?? 'overall';
  const entries = store.entries('approved');
  const groups = (input.class ? [input.class] : Object.keys(classes)).map(id => rankClass(entries, id, list));
  // Show the top five of each class before continuing with the next five from each.
  const rows: Ranked[] = [];
  for (let offset = 0; groups.some(group => group.length > offset); offset += 5) {
    for (const group of groups) rows.push(...group.slice(offset, offset + 5));
  }
  const pages = Math.max(1, Math.ceil(rows.length / pageSize));
  const page = Math.max(0, Math.min(input.page ?? 0, pages - 1));
  const visible = rows.slice(page * pageSize, (page + 1) * pageSize);
  const context = `${input.class || '*'}:${list}`;
  const lines = [`**Tier list · ${listName(list)}** · Page ${page + 1}/${pages}`];
  const components: APIActionRowComponent<ReturnType<typeof nav> | APIStringSelectComponent>[] = [];
  if (!visible.length) lines.push('No verified builds yet. Post a sheet with `/playerstats` and press **Submit to tier list**.');
  else {
    const options = visible.map((item, i) => {
      const cls = item.result.class;
      if (visible[i - 1]?.entry.classId !== cls.id) lines.push(`__${cls.name}__`);
      lines.push(line(list, item));
      return { label: `${cls.name} #${item.place} · ${sheetTitle(item.result)}`, value: item.entry.id };
    });
    components.push({ type: ComponentType.ActionRow, components: [{
      type: ComponentType.StringSelect, custom_id: `browse:select:${context}:${page}`, placeholder: 'Choose a character', options,
    }] });
  }
  const pageButton = (target: number, label: string) =>
    nav(`browse:page:${context}:${target}`, label, target < 0 || target >= pages);
  components.push({ type: ComponentType.ActionRow, components: [
    pageButton(page - 1, 'Previous'), pageButton(page, 'Refresh'), pageButton(page + 1, 'Next'),
  ] });
  return { content: lines.join('\n'), components, allowedMentions: noMentions };
}

/** Recheck the stored ID on every click. A place may now belong to someone else. */
export async function browseReply(customId: string, selection?: string, store = tierStore) {
  const [, action, cls, list, page, id] = customId.split(':');
  if (action === 'page') return tierListReply({ class: cls === '*' ? undefined : cls, list, page: Number(page) }, store);
  const entry = store.get(selection ?? id);
  const ranked = entry?.status === 'approved' && (cls === '*' || cls === entry.classId)
    ? rankClass(store.entries('approved'), entry.classId, list).find(row => row.entry.id === entry.id)
    : undefined;
  if (!ranked) return {
    content: 'That build has changed or left the tier list. Refresh to see the current rankings.',
    components: [{ type: ComponentType.ActionRow, components: [nav(`browse:page:${cls}:${list}:${page}`, 'Refresh')] }] satisfies APIActionRowComponent<ReturnType<typeof nav>>[],
  };
  const { result } = ranked;
  const suffix = `${cls}:${list}:${page}:${ranked.entry.id}`;
  const components: APIActionRowComponent<ReturnType<typeof nav>>[] = [{ type: ComponentType.ActionRow, components: [
    nav(`browse:sheet:${suffix}`, 'View character sheet'), nav(`browse:gear:${suffix}`, 'View gear'),
    nav(`browse:page:${cls}:${list}:${page}`, 'Back to rankings'),
  ] }];
  const content = `${result.class.name} · ${listName(list)} · ${line(list, ranked)}`;
  if (action === 'gear') {
    const collage = await collageReply(parseLoadout(ranked.entry.code));
    return { content, components, files: collage.files, allowedMentions: noMentions };
  }
  if (action === 'sheet') {
    const rank = [ranked.tier, `#${ranked.place} ${listName(list)}`].filter(Boolean).join(' · ');
    return { content, components, allowedMentions: noMentions,
      files: [{ attachment: await renderSheet({ ...result, rank }), name: 'character-sheet.png' }] };
  }
  return { content, components, allowedMentions: noMentions };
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
