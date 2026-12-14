import { catalog, getItem } from './catalog.ts';
import type { Item, Line, Stat } from './catalog.ts';

type Unit = 'number' | 'percent' | 'seconds' | 'pixels';
interface StatLine { id: string; label: string; value: number; unit: Unit }
/** A bonus line: its stat, its roll in percent, and optionally the value shown in game. */
export interface BonusInput { stat: Stat; roll: number; value?: number }
/** A socketed jewel: its type, its plus level, and optionally the effect shown in game. */
export interface JewelInput { id: string; plus: number; value?: number }
interface Options { quality?: number; upgrade?: number; corruption?: number; bonuses?: BonusInput[]; jewels?: JewelInput[] }

const { rules } = catalog;
const suffixes: Partial<Record<Unit, string>> = { seconds: ' s', pixels: ' px' };
const percentStats = new Set(rules.percentStats);
const wholeStats = new Set(rules.wholeStats);
const unitOf = (stat: Stat): Unit => percentStats.has(stat) ? 'percent' : 'number';
const labelOf = (stat: Stat) => rules.statLabels[stat] ?? stat;
const redBySlot = new Map<string, Item[]>();
for (const item of catalog.items) {
  if (item.tier !== 'Red') continue;
  const group = redBySlot.get(item.slot) ?? [];
  group.push(item);
  redBySlot.set(item.slot, group);
}

/** Whole-number stats round down for base lines and up for bonus lines, as in the client. */
function rounded(stat: Stat, value: number, up = false) {
  if (!wholeStats.has(stat)) return value;
  return up ? Math.ceil(value - 1e-9) : Math.floor(value + 1e-9);
}

/** A value at upgrade `plus`; `extra` adds further minimum upgrade steps (used by Abyssal conversion). */
type ValueAt = (piece: Item, plus: number, extra: number) => number;

/** Abyssal pieces grow from their Red parents' +9 value toward their own value over the upgrade levels. */
function converted(item: Item, upgrade: number, valueAt: ValueAt) {
  const parents = item.conversionParents?.map(getItem) ?? redBySlot.get(item.slot);
  if (!parents?.length) throw new Error(`Missing conversion parents for ${item.id}`);
  const cap = rules.maxUpgrade;
  const baseline = Math.max(...parents.map(parent => valueAt(parent, cap, 0)));
  const end = valueAt(item, cap, cap);
  return Math.max(baseline, baseline + (end - baseline) * upgrade / cap);
}

const curve = (quality: number) => (quality / 100) ** rules.qualityCurve;

function ordinaryStat(item: Item, stat: Stat, line: Line, quality: number, upgrade: number, extra = 0) {
  const level = item.requiredLevel ?? 1;
  const lower = line.base + level * line.min;
  const upper = line.base + (level + 10) * line.max;
  const value = (lower + (upper - lower) * curve(quality)) * item.power;
  const minimum = rules.minimumUpgradeGain[stat] ?? 0;
  const proportional = rules.proportionalUpgradeGain[stat] ?? 0;
  return rounded(stat, value + Math.max(minimum, proportional * value) * upgrade + minimum * extra);
}

function gearStat(item: Item, stat: Stat, line: Line, quality: number, upgrade: number) {
  const improvesWithUpgrade = (rules.minimumUpgradeGain[stat] ?? 0) > 0
    || (rules.proportionalUpgradeGain[stat] ?? 0) > 0;
  if (!item.usesAbyssalScaling || !improvesWithUpgrade) {
    return ordinaryStat(item, stat, line, quality, upgrade);
  }
  return rounded(stat, converted(item, upgrade, (piece, plus, extra) =>
    ordinaryStat(piece, stat, line, quality, plus, extra)));
}

const isCompanion = (item: Item) => item.kind === 'mount' || item.kind === 'pet';

/** The level a bonus line is sized at: gear uses its required level; mounts and pets a level of their own. */
export function bonusLevel(item: Item) {
  if (!isCompanion(item)) return item.requiredLevel ?? 1;
  const levels = rules.companionLevels[item.kind as 'mount' | 'pet'];
  return item.premium ? levels.premium : levels.items[item.id] ?? levels.default;
}

function ordinaryBonus(item: Item, stat: Stat, roll: number, plus: number, extra = 0) {
  // The client sorts the pair, and the live server sends MP Regen's high end below its low end.
  const [low, high] = [...rules.bonusRanges[stat]].sort((a, b) => a - b);
  const minimum = rules.minimumUpgradeGain[stat] ?? 0;
  const size = (low + (high - low) * curve(roll)) * bonusLevel(item) * (rules.bonusWeights[item.slot] ?? 0);
  return rounded(stat, Math.max(size, minimum) + minimum * (plus + extra), true);
}

function bonusValue(item: Item, stat: Stat, roll: number, upgrade: number) {
  if (!item.usesAbyssalScaling) return ordinaryBonus(item, stat, roll, upgrade);
  return rounded(stat, converted(item, upgrade, (piece, plus, extra) => ordinaryBonus(piece, stat, roll, plus, extra)), true);
}

function bonusLines(item: Item, bonuses: BonusInput[], baseStats: Stat[], slots: number, upgrade: number) {
  if (bonuses.length > slots) throw new Error(`${item.name} at this quality has ${slots} bonus slot${slots === 1 ? '' : 's'}.`);
  const seen = new Set<Stat>();
  return bonuses.map(({ stat, roll, value }) => {
    // shortcut: weapons may roll only their class's main attribute in game; not enforced, add if users hit it.
    if (!(stat in rules.bonusRanges) || baseStats.includes(stat)) throw new Error(`${labelOf(stat)} can't roll as a bonus on ${item.name}.`);
    if (seen.has(stat)) throw new Error(`${labelOf(stat)} appears twice; each bonus stat can roll once.`);
    seen.add(stat);
    if (!Number.isFinite(roll) || roll < 0 || roll > rules.maxQuality) throw new Error(`Bonus rolls must be from 0 to ${rules.maxQuality}%.`);
    if (value !== undefined && !Number.isFinite(value)) throw new Error(`Bonus value for ${labelOf(stat)} must be a number.`);
    const calculated = line(stat, labelOf(stat), bonusValue(item, stat, roll, upgrade), unitOf(stat));
    // The game shows a bonus rounded (+1.4%) but adds up the exact value its roll gives. When the entered value is that
    // rounding, the exact one is used, so totals match the game; any other entered value is kept as is.
    const exact = value === undefined || formatStat({ ...calculated, value }) === formatStat(calculated);
    return { ...calculated, value: exact ? calculated.value : value!, roll, entered: value !== undefined, enteredValue: value };
  });
}

function jewelLines(item: Item, jewels: JewelInput[], slots: number) {
  if (jewels.length > slots) {
    throw new Error(slots ? `${item.name} at this quality has ${slots} jewel slot${slots === 1 ? '' : 's'}.` : `${item.name} has no jewel slots.`);
  }
  return jewels.map(({ id, plus, value }) => {
    const jewel = rules.jewels[id];
    if (!jewel) throw new Error(`Unknown jewel "${id}". Try one of: ${Object.keys(rules.jewels).join(', ')}.`);
    if (!Number.isInteger(plus) || plus < 0 || plus > rules.jewelMaxPlus) throw new Error(`Jewel levels go from +0 to +${rules.jewelMaxPlus}.`);
    if (value !== undefined && !Number.isFinite(value)) throw new Error(`The ${jewel.name} effect must be a number.`);
    // As in the client: HP and MP jewels stay whole; others keep six decimals.
    const whole = jewel.stat === 'hp' || jewel.stat === 'mp';
    const raw = (whole ? Math.round(jewel.value) : jewel.value) * (1 + rules.jewelStep * plus);
    const calculated = whole ? Math.round(raw) : Math.round(raw * 1e6) / 1e6;
    return { id, name: jewel.name, plus, stat: jewel.stat, label: rules.jewelLabels[jewel.stat] ?? jewel.stat,
      value: value ?? calculated, entered: value !== undefined };
  });
}

/** What a merchant pays, or undefined when the item can't be sold. Same formula as the client. */
function sellPrice(item: Item, quality: number | undefined, upgrade: number, bonuses: number) {
  const pets = item.kind === 'mount' || item.kind === 'pet';
  if (!pets && (item.premium || !item.price)) return undefined;
  if (pets && !item.price) return 1;
  // Gear counts bonus lines past its first two; quality scales gear from half price at 0%.
  const gear = quality !== undefined;
  const scale = (1 + 0.5 * upgrade + 0.4 * Math.max(0, bonuses - (gear ? 2 : 0))) * (gear ? 0.5 + quality / 100 : 1);
  return Math.max(1, Math.floor(item.price! * rules.sellRate * scale));
}

export function rarityAt(quality: number) {
  const { red, orange, yellow, green } = rules.rarityThresholds;
  if (quality >= red) return 'Legendary';
  if (quality >= orange) return 'Epic';
  if (quality >= yellow) return 'Rare';
  if (quality >= green) return 'Uncommon';
  return 'Common';
}

function line(id: string, label: string, value: number, unit: Unit = 'number'): StatLine {
  return { id, label, value, unit };
}

function specialStats(item: Item, upgrade: number) {
  switch (item.kind) {
    case 'mount':
      return [line('mountSpeed', 'Riding Speed Bonus', (item.mountSpeed ?? 0) + rules.mountSpeedPerUpgrade * upgrade, 'percent')];
    case 'pet': {
      const lines = [];
      if (item.goldPickupSeconds) lines.push(line('goldPickup', 'Gold Pickup Interval', item.goldPickupSeconds, 'seconds'));
      if (item.itemPickupSeconds) lines.push(line('itemPickup', 'Item Pickup Interval', item.itemPickupSeconds, 'seconds'));
      if (lines.length) lines.push(line('pickupRange', 'Pickup Range', rules.petPickupRange, 'pixels'));
      return lines;
    }
    case 'tool': {
      if (item.tool !== 'pickaxe') return [line('fishingChance', 'Base Catch Chance', rules.fishingChance[upgrade], 'percent')];
      const damage = rules.pickaxeHit[upgrade];
      return [line('miningDamage', 'Mining Damage Per Hit', damage),
        line('normalVeinHits', 'Hits for a Standard Vein', Math.ceil(rules.normalVeinHealth / damage))];
    }
    case 'wedding_wear':
      return [line('hp', 'Max HP', rules.weddingHealth + rules.weddingHealthPerUpgrade * upgrade)];
    case 'wedding_ring':
      return item.spouseEffect ? [
        line('spouseSpeed', 'Movement Bonus Near Spouse', rules.spouseSpeed, 'percent'),
        line('spouseTeleport', 'Spouse Teleport Cooldown', rules.spouseTeleportCooldown, 'seconds'),
      ] : [];
    default:
      throw new Error(`No calculator for ${item.kind}`);
  }
}

export function calculateItem(id: string, options: Options = {}) {
  const item = getItem(id);
  const upgrade = options.upgrade ?? 0;
  if (!Number.isInteger(upgrade) || upgrade < 0 || upgrade > item.maxUpgrade) {
    throw new Error(item.maxUpgrade ? `Upgrade must be a whole number from 0 to ${item.maxUpgrade}.`
      : `${item.name} cannot be upgraded.`);
  }
  if (!item.quality && options.quality !== undefined) throw new Error(`${item.name} has no item quality.`);
  const quality = item.quality ? options.quality ?? 100 : undefined;
  if (quality !== undefined && (!Number.isFinite(quality) || quality < 0 || quality > rules.maxQuality)) {
    throw new Error(`Quality must be from 0 to ${rules.maxQuality}.`);
  }
  const corruption = options.corruption ?? 0;
  const maxCorruption = Math.floor(1 / rules.corruptionWear);
  if (corruption && quality === undefined) throw new Error(`${item.name} cannot be corrupted.`);
  if (!Number.isInteger(corruption) || corruption < 0 || corruption > maxCorruption) {
    throw new Error(`Corruption must be a whole number from 0 to ${maxCorruption}.`);
  }
  // Each point of corruption wears base stats down by a fixed share, as in the game client.
  const wear = Math.max(0, 1 - rules.corruptionWear * corruption);
  const profile = rules.profiles[item.slot];
  if (quality !== undefined && !profile) throw new Error(`Missing base stat profile for ${item.slot}`);
  const baseStats = rules.statOrder.filter(stat => profile?.[stat]);
  const stats = quality === undefined ? specialStats(item, upgrade) : baseStats.map(stat =>
    line(stat, labelOf(stat), rounded(stat, gearStat(item, stat, profile![stat]!, quality, upgrade) * wear), unitOf(stat)));
  const rarity = quality === undefined ? undefined : rarityAt(quality);
  const bonusSlots = isCompanion(item) ? rules.companionBonusLines
    : rarity && rules.bonusLines[rarity.toLowerCase() as keyof typeof rules.bonusLines];
  if (options.bonuses?.length && bonusSlots === undefined) throw new Error(`${item.name} has no bonus lines.`);
  const jewelSlots = rarity && (rarity === 'Legendary' ? rules.legendaryJewelSlots : rules.jewelSlots);
  const bonuses = bonusLines(item, options.bonuses ?? [], baseStats, bonusSlots ?? 0, upgrade);
  return {
    item, upgrade, quality, rarity, corruption, bonusSlots, bonuses, jewelSlots,
    jewels: jewelLines(item, options.jewels ?? [], jewelSlots ?? 0),
    sellPrice: sellPrice(item, quality, upgrade, bonuses.length),
    stats, source: catalog.source,
  };
}

export function formatStat(stat: StatLine) {
  const value = stat.unit === 'percent'
    ? `${(stat.value * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%` // same rounding as the game
    : stat.value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return value + (suffixes[stat.unit] ?? '');
}
