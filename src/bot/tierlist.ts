import type { APIActionRowComponent, APIStringSelectComponent } from 'discord.js';
import { parseLoadout } from '../loadout.ts';
import { collageReply } from './handlers.ts';
import { ButtonStyle, ComponentType, escapeMarkdown } from 'discord.js';
import { catalog } from '../catalog.ts';
import { buildScores, combatStats } from '../build-score.ts';
import { calculateCharacter } from '../character.ts';
import { decodeCharacter } from '../character-code.ts';
import { sheetTitle } from '../character-present.ts';
import { renderSheet } from '../sheet.ts';
import { listName, previousApproved, rankClass, rankOf, TierStore } from '../tierlist.ts';
import type { Ranked, TierEntry } from '../tierlist.ts';

/**
 * Tier list settings, from the environment:
 * TIERLIST_FILE, where entries are kept (default storage/tierlist.json);
 * TIERLIST_REVIEWER_IDS, the Discord user IDs, comma-separated, who can approve, reject and remove entries;
 *   each gets new submissions by DM;
 * TIERLIST_REVIEW_CHANNEL_ID, optional: a channel to post submissions to as well as the DMs.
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

/**
 * When a ranked build was approved, and how its score in the chosen list moved from the approved build it replaced.
 * Both scores use today's weights, so the change reflects the gear and points, not a later change to the formula.
 * Records with no approval date or a missing previous build say so rather than guessing.
 */
export function approvalLines(ranked: Ranked, list: string, store = tierStore) {
  const approvedAt = Date.parse(ranked.entry.reviewedAt ?? '');
  const seconds = Math.floor(approvedAt / 1000);
  const lines = [Number.isFinite(approvedAt) ? `Approved <t:${seconds}:D> (<t:${seconds}:R>)` : 'Approval date not recorded'];
  const label = `${listName(list)} score`;
  const current = Math.round(ranked.score);
  const previous = previousApproved(store.entries(), ranked.entry);
  if (!previous.entry) {
    lines.push(previous.missing ? `${label} ${whole(current)} · previous build not recorded` : `${label} ${whole(current)} · first approval`);
    return lines;
  }
  let before: number;
  try {
    before = Math.round(buildScores(resultFor(previous.entry))[list]);
  } catch {
    lines.push(`${label} ${whole(current)} · previous build can't be scored`);
    return lines;
  }
  const change = current - before;
  lines.push(`${label} ${whole(before)} → ${whole(current)} (${change > 0 ? '+' : change < 0 ? '-' : '±'}${whole(Math.abs(change))})`);
  return lines;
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
  const content = [`${result.class.name} · ${listName(list)} · ${line(list, ranked)}`, ...approvalLines(ranked, list, store)].join('\n');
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
function reviewButtons(entry: TierEntry) {
  const action = (key: string, label: string, style = ButtonStyle.Secondary) =>
    button(`tier:${key}:${entry.id}`, label, style);
  const components = [];
  if (entry.status === 'pending' || entry.status === 'approved') {
    components.push(action('gear', 'View gear'));
    if (entry.previousId) components.push(action('previous', 'Previous build'));
    if (entry.status === 'pending') components.push(action('approve', 'Approve', ButtonStyle.Success),
      action('reject', 'Reject', ButtonStyle.Danger));
    else components.push(action('remove', 'Remove from tier list', ButtonStyle.Danger));
  }
  return components.length ? [{ type: ComponentType.ActionRow, components }] : [];
}

const resultFor = (entry: TierEntry) => calculateCharacter(decodeCharacter(entry.code));

function comparison(previous: TierEntry, entry: TierEntry) {
  const values = (build: TierEntry) => {
    const result = resultFor(build);
    return [result.gearScore, Math.round(combatStats(result).dps), result.stats.maxHp,
      result.stats.defense, Number((result.stats.itemFind * 100).toFixed(1))];
  };
  const before = values(previous);
  const after = values(entry);
  return ['Gear score', 'DPS', 'Max HP', 'Defense', 'Item Find (%)'].map((label, i) => {
    const delta = Number((after[i] - before[i]).toFixed(1));
    return `${label}  ${before[i]} → ${after[i]} (${delta > 0 ? '+' : ''}${delta})`;
  }).join('\n');
}

export function reviewedMessage(entry: TierEntry, store = tierStore) {
  const states = {
    pending: 'Waiting for review', approved: `Approved by <@${entry.reviewerId}>`,
    rejected: `Rejected by <@${entry.reviewerId}>`, removed: `Removed by <@${entry.removedBy}>`,
    superseded: 'Replaced by a newer build',
  };
  const previous = entry.previousId && store.get(entry.previousId);
  const lines = [`**Tier list ${previous ? 'update' : 'submission'}** from <@${entry.userId}> · ${states[entry.status]}`,
    `${escapeMarkdown(entry.name ?? 'Unnamed')} · ${classes[entry.classId]?.name ?? entry.classId} · \`${entry.id}\``];
  if (previous && entry.status === 'pending') {
    try {
      lines.push(`Previous rank · ${sheetRank(resultFor(previous), store) ?? 'Unranked'}`, comparison(previous, entry));
    } catch { lines.push('Previous build unavailable.'); }
  }
  const decided = entry.removedAt ?? entry.reviewedAt;
  if (decided) lines.push(`Reviewed <t:${Math.floor(Date.parse(decided) / 1000)}:R>`);
  if (entry.reason) lines.push(`Reason · ${escapeMarkdown(entry.reason)}`);
  if (entry.notes) lines.push(`Reviewer notes · ${escapeMarkdown(entry.notes)}`);
  const code = `Character code: \`${entry.code}\``;
  if (lines.join('\n').length + code.length < 2000) lines.push(code);
  return { content: lines.join('\n'), allowedMentions: noMentions, components: reviewButtons(entry) };
}

export async function reviewMessage(entry: TierEntry, store = tierStore) {
  return { ...reviewedMessage(entry, store),
    files: [{ attachment: await renderSheet(resultFor(entry)), name: 'character-sheet.png' }] };
}

export function reviewAction(customId: string, userId: string, store = tierStore, reviewerIds = tierConfig.reviewerIds,
  notes = '', reason = '') {
  if (!isReviewer(userId, reviewerIds)) throw new Error('Only tier list reviewers can do that.');
  const [, action, id] = customId.split(':');
  if (action === 'remove') return { entry: store.remove(id, userId, reason), action };
  if (action !== 'approve' && action !== 'reject') throw new Error('Unknown button.');
  return { entry: store.review(id, action === 'approve', userId, notes, reason), action };
}

export function decisionNotice(entry: TierEntry, action: string, store = tierStore) {
  const result = resultFor(entry);
  const what = `Your level ${result.level} ${result.class.name} build${result.name ? ` (${escapeMarkdown(result.name)})` : ''}`;
  if (action === 'approve') {
    const ranks = ['overall', 'dps', 'find'].map(list => rankOf(store.entries('approved'), result, list)).filter(Boolean);
    return `${what} is verified and on the tier list: ${ranks.join('\n')}. See \`/tierlist\`.`;
  }
  const decision = action === 'remove' ? 'was taken off the tier list' : 'was rejected';
  const retained = action === 'reject' && entry.previousId && store.get(entry.previousId)?.status === 'approved';
  return `${what} ${decision}. Reason · ${escapeMarkdown(entry.reason ?? '')}`
    + (retained ? '\nYour previous build remains ranked.' : '');
}

/** Tier list players for the autocomplete of /viewgear player: and /playerstats tierlist: approved, named builds whose name contains the query. */
export function playerChoices(query: string, store = tierStore) {
  const q = query.trim().toLowerCase();
  return store.entries('approved')
    .filter(entry => entry.name && entry.name.toLowerCase().includes(q))
    .sort((a, b) => a.name!.localeCompare(b.name!, 'en', { sensitivity: 'base' }))
    .slice(0, 25)
    .map(entry => ({ name: `${entry.name} · ${classes[entry.classId]?.name ?? entry.classId}`.slice(0, 100), value: entry.id }));
}

/**
 * An approved tier list build, chosen from autocomplete (its entry ID) or typed as a character name, any case.
 * Throws a user-facing error when no approved build matches.
 */
export function findPlayer(player: string, store = tierStore) {
  const approved = store.entries('approved');
  const typed = player.trim().toLowerCase();
  const entry = approved.find(e => e.id === player) ?? approved.find(e => e.name?.toLowerCase() === typed);
  if (!entry) throw new Error(`No approved tier list build is named "${player.trim()}". Pick a player from the list as you type.`);
  return entry;
}

/** "**Name** · Class · tier list …": the line above a tier list player's gear or sheet. */
export const playerHeading = (entry: TierEntry, what: string) =>
  `**${escapeMarkdown(entry.name ?? 'Unnamed')}** · ${classes[entry.classId]?.name ?? entry.classId} · tier list ${what}`;

/** /viewgear player: the gear of an approved tier list build. */
export async function playerGearReply(player: string, store = tierStore) {
  const entry = findPlayer(player, store);
  const collage = await collageReply(parseLoadout(entry.code));
  return { ...collage, content: collage.content.replace('**Equipped gear**', playerHeading(entry, 'gear')), allowedMentions: noMentions };
}
