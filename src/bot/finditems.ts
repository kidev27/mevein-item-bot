import { createHash } from 'node:crypto';
import { ButtonStyle, ComponentType } from 'discord.js';
import type { APIActionRowComponent, APIButtonComponent, APIStringSelectComponent } from 'discord.js';
import { catalog } from '../catalog.ts';
import { statFor } from '../input.ts';
import { gameValue, itemTitle } from '../present.ts';
import type { ItemResult } from '../present.ts';
import { decodeBuild, shareCodeFor } from '../share-code.ts';
import { approvedBuilds } from '../tierlist.ts';
import type { TierStore } from '../tierlist.ts';
import { cardReply } from './handlers.ts';

interface Filters {
  item?: string | null;
  slot?: string | null;
  quality?: number | null;
  upgrade?: number | null;
  bonuses?: string | null;
}

function thresholds(text: string) {
  if (!text.trim()) return [];
  return text.split(',').map(part => {
    const match = part.trim().match(/^([a-z ]+?)(?:\s+\+?(\d+(?:\.\d+)?)(%)?)?$/i);
    if (!match) throw new Error('Use bonus names with optional minimums, like DEX 30, Critical Chance 5%.');
    const id = statFor(match[1]);
    if (match[3] && !catalog.rules.percentStats.includes(id)) throw new Error(`Use a flat value for ${match[1]}.`);
    return { id, min: Number(match[2] ?? 0) };
  });
}

function matches(item: ItemResult, filters: Filters, required: ReturnType<typeof thresholds>) {
  const query = filters.item?.trim().toLowerCase();
  if (query && ![item.item.name, item.item.id, item.item.weapon].some(value => value?.toLowerCase().includes(query))) return false;
  if (filters.slot && item.item.slot !== filters.slot) return false;
  if (filters.quality != null && (item.quality == null || item.quality < filters.quality)) return false;
  if (item.upgrade < (filters.upgrade ?? 0)) return false;
  return required.every(({ id, min }) => item.bonuses.some(line =>
    line.id === id && Number(gameValue(line).replace(/[,%]/g, '')) >= min));
}

// Keep the original share code for rendering. The select menu needs a short, stable value
// so changes to the ranking between clicks cannot open a different item.
export function findItems(store: TierStore, filters: Filters) {
  const required = thresholds(filters.bonuses ?? '');
  const items = new Map<string, ItemResult>();
  for (const { result } of approvedBuilds(store.entries('approved'))) {
    for (const item of result.gear) {
      if (!matches(item, filters, required)) continue;
      const key = createHash('sha256').update(shareCodeFor(item)).digest('hex');
      items.set(key, item);
    }
  }
  return items;
}

export async function findItemCard(store: TierStore, key: string) {
  const item = findItems(store, {}).get(key);
  if (!item) throw new Error('This item is no longer on the tier list. Run /finditems again.');
  return cardReply(decodeBuild(shareCodeFor(item)));
}

// Only filters are cached. Re-read approved builds on every page, including after updates.
const searches = new Map<string, Filters>();
const pageSize = 8;

export function findPage(store: TierStore, searchId: string, requestedPage: number, input?: Filters) {
  const filters = input ?? searches.get(searchId);
  if (!filters) throw new Error('This search expired. Run /finditems again.');
  const items = [...findItems(store, filters)];
  const components: APIActionRowComponent<APIButtonComponent | APIStringSelectComponent>[] = [];
  if (!items.length) return { content: 'No gear from approved tier list builds matches this search.', components };
  const pages = Math.ceil(items.length / pageSize);
  const page = Math.min(requestedPage, pages - 1);
  const start = page * pageSize;
  const visible = items.slice(start, start + pageSize);
  const lines = [`**Approved tier list gear** · ${items.length} results · Page ${page + 1}/${pages}`];
  const options = visible.map(([value, item], index) => {
    const quality = item.quality == null ? '' : ` · ${item.quality}%`;
    const title = `${start + index + 1}. ${itemTitle(item)}${quality}`;
    const bonuses = item.bonuses.map(line => `${line.id.toUpperCase()} ${gameValue(line)}`).join(', ');
    lines.push(`**${title}**${bonuses ? ' · ' + bonuses : ''}`.slice(0, 225));
    return { label: title.slice(0, 100), value, description: bonuses.slice(0, 100) || 'No bonuses' };
  });
  components.push({ type: ComponentType.ActionRow, components: [{
    type: ComponentType.StringSelect, custom_id: 'find:card', placeholder: 'Open an item card', options,
  }] });
  if (pages > 1) {
    searches.set(searchId, filters);
    if (searches.size > 500) searches.delete(searches.keys().next().value!);
    components.push({ type: ComponentType.ActionRow, components: [-1, 1].map(delta => ({
      type: ComponentType.Button, style: ButtonStyle.Secondary, label: delta < 0 ? 'Previous' : 'Next',
      custom_id: `find:${searchId}:${page + delta}`, disabled: page + delta < 0 || page + delta >= pages,
    })) });
  }
  return { content: lines.join('\n'), components };
}
