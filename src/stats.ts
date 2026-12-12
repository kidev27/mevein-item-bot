import { catalog, getItem } from './catalog.ts';
import type { Item, Line, Stat } from './catalog.ts';

type Unit = 'number' | 'percent' | 'seconds' | 'pixels' | 'perSecond';
interface StatLine { id: string; label: string; value: number; unit: Unit }
interface Options { quality?: number; upgrade?: number; corruption?: number }

const { rules } = catalog;
const statLabels: Record<Stat, string> = {
  mindmg: 'Min Damage', maxdmg: 'Max Damage', atkspd: 'Attack Speed',
  hp: 'Max HP', defense: 'Defense', speed: 'Movement Speed', mp: 'Max MP',
  mpreg: 'MP Regeneration', crit: 'Critical Chance',
};
const suffixes: Partial<Record<Unit, string>> = { seconds: ' s', pixels: ' px', perSecond: '/s' };
const units: Partial<Record<Stat, Unit>> = { atkspd: 'percent', crit: 'percent', mpreg: 'perSecond' };
// The game's tooltip order for base stats.
const statOrder: Stat[] = ['mindmg', 'maxdmg', 'atkspd', 'defense', 'hp', 'mp', 'mpreg', 'speed', 'crit'];
const wholeStats = new Set<Stat>(['mindmg', 'maxdmg', 'hp', 'defense', 'mp']);
const redBySlot = new Map<string, Item[]>();
for (const item of catalog.items) {
  if (item.tier !== 'Red') continue;
  const group = redBySlot.get(item.slot) ?? [];
  group.push(item);
  redBySlot.set(item.slot, group);
}

function rounded(stat: Stat, value: number) {
  return wholeStats.has(stat) ? Math.floor(value + 1e-9) : value;
}

function ordinaryStat(item: Item, stat: Stat, line: Line, quality: number, upgrade: number, extra = 0) {
  const level = item.requiredLevel ?? 1;
  const lower = line.base + level * line.min;
  const upper = line.base + (level + 10) * line.max;
  const value = (lower + (upper - lower) * (quality / 100) ** rules.qualityCurve) * item.power;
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
  const parents = item.conversionParents?.map(getItem) ?? redBySlot.get(item.slot);
  if (!parents?.length) throw new Error(`Missing conversion parents for ${item.id}`);
  const cap = rules.maxUpgrade;
  const baseline = Math.max(...parents.map(parent => ordinaryStat(parent, stat, line, quality, cap)));
  const end = ordinaryStat(item, stat, line, quality, cap, cap);
  return rounded(stat, Math.max(baseline, baseline + (end - baseline) * upgrade / cap));
}

function rarityAt(quality: number) {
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
  const stats = quality === undefined ? specialStats(item, upgrade) :
    statOrder.filter(stat => profile?.[stat]).map(stat =>
      line(stat, statLabels[stat], rounded(stat, gearStat(item, stat, profile![stat]!, quality, upgrade) * wear), units[stat]));
  const rarity = quality === undefined ? undefined : rarityAt(quality);
  return {
    item, upgrade, quality, rarity, corruption,
    // Empty slots a fresh build of this quality has; a preview never fills them.
    bonusSlots: rarity && rules.bonusLines[rarity.toLowerCase() as keyof typeof rules.bonusLines],
    jewelSlots: rarity && (rarity === 'Legendary' ? rules.legendaryJewelSlots : rules.jewelSlots),
    stats, source: catalog.source,
  };
}

export function formatStat(stat: StatLine) {
  const value = stat.unit === 'percent'
    ? `${(stat.value * 100).toLocaleString('en-US', { maximumFractionDigits: 1 })}%` // same rounding as the game
    : stat.value.toLocaleString('en-US', { maximumFractionDigits: 2 });
  return value + (suffixes[stat.unit] ?? '');
}
