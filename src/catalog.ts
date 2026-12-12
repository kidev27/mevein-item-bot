import { readFileSync } from 'node:fs';

export type Slot = 'weapon' | 'helmet' | 'armor' | 'boots' | 'ring' | 'necklace' | 'cape' | 'mount' | 'pet' | 'tool';
type Kind = 'equipment' | 'mount' | 'pet' | 'tool' | 'wedding_wear' | 'wedding_ring';
// Stat IDs come from the client snapshot (rules.statOrder), so new stats need no code change.
type Stat = string;

export interface Item {
  id: string;
  name: string;
  slot: Slot;
  kind: Kind;
  tier?: string;
  requiredLevel?: number;
  characterClass?: string;
  weapon?: string;
  quality: boolean;
  maxUpgrade: number;
  power: number;
  unique?: boolean;
  conversionParents?: string[];
  usesAbyssalScaling?: boolean;
  mountSpeed?: number;
  goldPickupSeconds?: number;
  itemPickupSeconds?: number;
  tool?: 'pickaxe' | 'rod';
  spouseEffect?: boolean;
  price?: number;
  premium?: boolean;
}

interface Line {
  base: number;
  min: number;
  max: number;
}

interface Catalog {
  source: { build: string; url: string; sha256: string };
  items: Item[];
  rules: {
    profiles: Partial<Record<Slot, Partial<Record<Stat, Line>>>>;
    minimumUpgradeGain: Partial<Record<Stat, number>>;
    proportionalUpgradeGain: Partial<Record<Stat, number>>;
    maxUpgrade: number;
    maxQuality: number;
    qualityCurve: number;
    rarityThresholds: { green: number; yellow: number; orange: number; red: number };
    bonusLines: Record<'common' | 'uncommon' | 'rare' | 'epic' | 'legendary', number>;
    jewelSlots: number;
    legendaryJewelSlots: number;
    corruptionWear: number;
    bonusRanges: Record<Stat, [number, number]>;
    bonusWeights: Partial<Record<Slot, number>>;
    statOrder: Stat[];
    statLabels: Record<Stat, string>;
    percentStats: Stat[];
    wholeStats: Stat[];
    sellRate: number;
    jewels: Record<string, { name: string; stat: Stat; value: number }>;
    jewelLabels: Record<Stat, string>;
    jewelStep: number;
    jewelMaxPlus: number;
    mountSpeedPerUpgrade: number;
    petPickupRange: number;
    weddingHealth: number;
    weddingHealthPerUpgrade: number;
    spouseSpeed: number;
    spouseTeleportCooldown: number;
    pickaxeHit: number[];
    normalVeinHealth: number;
    fishingChance: number[];
  };
}

const readData = (file: string) => JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), 'utf8'));

/** Copies `patch` into `target`, key by key, so an override only replaces the values it names. */
function overlay(target: Record<string, unknown>, patch: Record<string, unknown>) {
  for (const [key, value] of Object.entries(patch)) {
    if (key.startsWith('_')) continue;
    const current = target[key];
    if (value && typeof value === 'object' && !Array.isArray(value) && current && typeof current === 'object') {
      overlay(current as Record<string, unknown>, value as Record<string, unknown>);
    } else target[key] = value;
  }
}

export const catalog = readData('catalog.json') as Catalog;
// The live server retunes some values the public client doesn't carry; see data/live-tuning.json.
overlay(catalog.rules as unknown as Record<string, unknown>, readData('live-tuning.json'));
const byId = new Map(catalog.items.map(item => [item.id, item]));
const itemLabels = new Map(catalog.items.map(item => [item.id, normalize(`${item.name} ${item.id} ${item.tier ?? ""} ${item.slot}`)]));

function normalize(text: string) {
  return text.normalize('NFKC').toLowerCase().trim().replace(/[_\s]+/g, ' ');
}

export function getItem(id: string) {
  const item = byId.get(id.trim().toLowerCase());
  if (!item) throw new Error(`Unknown wearable item: ${id}`);
  return item;
}

export function searchItems(query = '', slot?: Slot) {
  const words = normalize(query).split(' ').filter(Boolean);
  return catalog.items.filter(item => (!slot || item.slot === slot)
    && words.every(word => itemLabels.get(item.id)?.includes(word)));
}

export type { Stat, Line };
