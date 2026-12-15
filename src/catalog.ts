import { readFileSync } from 'node:fs';
import { applyLiveTune } from './live-tune.ts';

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

/** A character class's numbers, as the client lists them. Percent values are fractions (0.1 for 10%). */
export type CharacterClass = {
  name: string;
  weapon: string;
  mainStat: Stat;
  maxHp: number;
  hpPerLevel: number;
  maxMp: number;
  mpPerLevel: number;
  baseDefense: number;
  defPerLevel: number;
  attackPower: number;
  atkPerLevel: number;
  dmgMult: number;
  moveSpeed: number;
  attackCooldown: number;
  attackReach: number;
  critChance: number;
  critMult: number;
  /** What a point of each attribute gives; `bloodline` is damage per point of the class's main stat. */
  perPoint: Record<string, number>;
};

interface Catalog {
  source: { build: string; url: string; sha256: string };
  items: Item[];
  character: {
    classes: Record<string, CharacterClass>;
    attributes: Stat[];
    attributePoints: { perLevel: number; value: number };
    maxLevel: number;
    pastLevelFrom: number;
    pastLevelBonus: { attack: number; hp: number; find: number };
    speedCap: number;
    glory: { name: string; fame: number }[];
    gloryFind: number;
    guildPerks: Record<string, { name: string; per: number; max: number; fmt: string }>;
    mpRegen: { low: number; high: number; at: number; town: number };
    defenseScale: number;
  };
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
    companionBonusLines: number;
    companionLevels: Record<'mount' | 'pet', { premium: number; default: number; items: Record<string, number> }>;
  };
}

const readData = (file: string) => JSON.parse(readFileSync(new URL(`../data/${file}`, import.meta.url), 'utf8'));

export const catalog = readData('catalog.json') as Catalog;
// The live server retunes some values the public client doesn't carry; see data/live-tune.json.
applyLiveTune(catalog, readData('live-tune.json').values);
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

/**
 * The Abyssal items a piece can become: the ones naming it as a conversion parent, or for a Red piece, the Abyssal
 * pieces of its slot and weapon type that convert from Red. Helmets and armor have one per class.
 */
export function abyssalVersions(item: Item) {
  return catalog.items.filter(other => other.tier === 'Abyssal' && other.usesAbyssalScaling && (other.conversionParents
    ? other.conversionParents.includes(item.id)
    : item.tier === 'Red' && other.slot === item.slot && other.weapon === item.weapon));
}

export type { Stat, Line };
