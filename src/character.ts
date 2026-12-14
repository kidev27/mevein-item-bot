import { catalog, getItem } from './catalog.ts';
import type { CharacterClass, Slot, Stat } from './catalog.ts';
import { weaponClasses } from './present.ts';
import type { Build } from './share-code.ts';
import { calculateItem } from './stats.ts';

const { character, rules } = catalog;
type ItemResult = ReturnType<typeof calculateItem>;

/** Guild perk ranks by perk ID (see catalog.character.guildPerks), and the glory headgear tier (0 for none). */
export interface Buffs { glory?: number; perks?: Partial<Record<string, number>> }
export interface CharacterInput {
  classId: string;
  level: number;
  /** Attribute points spent, by attribute (str, sta, dex, int, wis, luck). */
  points?: Partial<Record<Stat, number>>;
  gear?: Build[];
  buffs?: Buffs;
  /** Optional character name, shown on the sheet. */
  name?: string;
}

// Gear slots that count toward a character's stats, as in the client (it leaves the tool out).
const statSlots: Slot[] = ['weapon', 'helmet', 'armor', 'boots', 'ring', 'necklace', 'cape', 'mount', 'pet'];
export const maxNameLength = 24;

/**
 * Guild perks that change the character sheet. The client only lists them; the server applies them, so these follow the
 * perk text ("+2% Max HP", "+20 Defense") and are applied after the client's formula. Lucky is inside the formula.
 * The in-game character window adds Bulwark to Defense but leaves Fury out of Damage (it applies to hits), so Fury
 * is listed under buffs only.
 * shortcut: Vitality's rounding is unconfirmed; check it against a character window with Vitality active.
 */
const perkEffects: Record<string, (stats: SheetStats, amount: number) => void> = {
  hp: (stats, amount) => { stats.maxHp = Math.round(stats.maxHp * (1 + amount / 100)); },
  damage: () => undefined,
  defense: (stats, amount) => { stats.defense += amount; },
  luck: () => undefined,
};
/** The guild perks that change a character's stats, in the client's order. */
export const sheetPerks = Object.keys(character.guildPerks).filter(id => id in perkEffects);

export type SheetStats = ReturnType<typeof clientStats>;

export function getClass(id: string): CharacterClass & { id: string } {
  const found = character.classes[id];
  if (!found) throw new Error(`Unknown class "${id}". Pick one of: ${Object.values(character.classes).map(c => c.name).join(', ')}.`);
  return { ...found, id };
}

/** Attribute points a character has at a level: perLevel for each level after the first. */
export const pointsAt = (level: number) =>
  Math.max(0, Math.floor(character.attributePoints.perLevel)) * (Math.min(character.maxLevel, level) - 1);

/** Levels past the class growth cap (75), up to the max level; each adds a share of attack, HP and Item Find. */
/** MP everyone gets back a second outside towns, as the game's f4: it grows evenly from level 1 to `mpRegen.at`. */
export function baseMpRegen(level: number) {
  const { low, high, at } = character.mpRegen;
  const top = Math.max(2, at);
  return low + (high - low) * (Math.max(1, Math.min(top, level)) - 1) / (top - 1);
}

const levelsPast = (level: number) => Math.max(0, Math.min(character.maxLevel, level) - character.pastLevelFrom);

/** Glory headgear tier for a fame total, as in the client. */
export function gloryTier(fame: number) {
  return character.glory.filter(tier => fame >= tier.fame).length;
}

/** What each gear stat adds up to across the worn items: base lines, bonus lines and jewels. */
function gearTotals(items: ItemResult[]) {
  const totals: Record<Stat, number> = Object.fromEntries(rules.statOrder.map(stat => [stat, 0]));
  for (const result of items) {
    for (const line of [...result.stats, ...result.bonuses, ...result.jewels.map(jewel => ({ ...jewel, id: jewel.stat }))]) {
      if (line.id in totals) totals[line.id] += line.value;
    }
  }
  return totals;
}

/** Gear score as the client counts it: each base and bonus line in upgrade steps of its stat. Jewels don't count. */
export function gearScore(items: ItemResult[]) {
  return items.reduce((sum, result) => {
    if (result.quality === undefined) return sum;
    const steps = [...result.stats, ...result.bonuses].reduce((total, line) => {
      const step = rules.minimumUpgradeGain[line.id] ?? 0;
      return step > 0 ? total + line.value / step : total;
    }, 0);
    return sum + Math.round(steps);
  }, 0);
}

/** The client's estimate of a character's stats (its L7), from class, level, gear and attribute points. */
function clientStats(cls: CharacterClass, level: number, gear: Record<Stat, number>, points: Record<Stat, number>, luckMultiplier: number, glory: number) {
  const per = cls.perPoint;
  const grown = Math.min(level, character.pastLevelFrom);
  const past = levelsPast(level);
  const attributes: Record<Stat, number> = Object.fromEntries(character.attributes.map(stat =>
    [stat, Math.round(gear[stat]) + Math.round(Math.max(0, points[stat] ?? 0) * character.attributePoints.value)]));
  attributes.luck *= luckMultiplier;
  const bloodline = attributes[cls.mainStat] * per.bloodline;
  const attackBase = cls.attackPower + cls.atkPerLevel * (grown - 1);
  const attackScale = 1 + past * character.pastLevelBonus.attack;
  const hpScale = 1 + past * character.pastLevelBonus.hp;
  const minDmg = Math.round((attackBase + gear.mindmg + bloodline) * attackScale);
  const maxDmg = Math.max(minDmg, Math.round((attackBase + gear.maxdmg + bloodline) * attackScale));
  const atkSpeed = gear.atkspd;
  return {
    minDmg, maxDmg, attack: Math.round((minDmg + maxDmg) / 2),
    defense: Math.round(gear.defense + attributes.sta * per.staDef) + cls.baseDefense + Math.floor(cls.defPerLevel * grown),
    maxHp: Math.round((cls.maxHp + cls.hpPerLevel * (grown - 1)
      + Math.round(gear.hp + attributes.str * per.strHp + attributes.sta * per.staHp)) * hpScale),
    maxMp: cls.maxMp + cls.mpPerLevel * (grown - 1) + Math.round(gear.mp + attributes.int * per.intMp + attributes.wis * per.wisMp),
    hpRegen: gear.hpreg + attributes.str * per.strHpReg,
    mpRegen: gear.mpreg + attributes.wis * per.wisMpReg,
    crit: cls.critChance + gear.crit + attributes.dex * per.dexCrit + attributes.int * per.intCrit + attributes.luck * per.luckCrit,
    critMult: cls.critMult,
    atkSpeed,
    attackInterval: cls.attackCooldown / (1 + Math.max(0, atkSpeed)),
    speed: cls.moveSpeed + Math.min(character.speedCap, gear.speed),
    bloodline,
    itemFind: gear.find + attributes.luck * per.luckFind + past * character.pastLevelBonus.find + glory * character.gloryFind,
    attributes,
  };
}

function checkWhole(value: number, min: number, max: number, what: string) {
  if (!Number.isInteger(value) || value < min || value > max) throw new Error(`${what} must be a whole number from ${min} to ${max}.`);
}

/** Calculates a character sheet. Throws a user-facing error for anything the game wouldn't allow. */
export function calculateCharacter(input: CharacterInput) {
  const cls = getClass(input.classId);
  checkWhole(input.level, 1, character.maxLevel, 'Level');
  const name = input.name?.trim() || undefined;
  if (name && name.length > maxNameLength) throw new Error(`Names can be at most ${maxNameLength} characters.`);

  const points: Record<Stat, number> = {};
  for (const [stat, value = 0] of Object.entries(input.points ?? {})) {
    if (!character.attributes.includes(stat)) throw new Error(`"${stat}" isn't an attribute. Use ${character.attributes.join(', ')}.`);
    checkWhole(value, 0, pointsAt(character.maxLevel), `${stat.toUpperCase()} points`);
    if (value) points[stat] = value;
  }
  const pointsUsed = Object.values(points).reduce((sum, value) => sum + value, 0);
  const pointsAvailable = pointsAt(input.level);
  if (pointsUsed > pointsAvailable) throw new Error(`That spends ${pointsUsed} attribute points; a level ${input.level} character has ${pointsAvailable}.`);

  const glory = input.buffs?.glory ?? 0;
  checkWhole(glory, 0, character.glory.length, 'Glory tier');
  const perks: Record<string, number> = {};
  for (const [id, rank = 0] of Object.entries(input.buffs?.perks ?? {})) {
    const perk = character.guildPerks[id];
    if (!perk || !sheetPerks.includes(id)) throw new Error(`"${id}" isn't a guild perk that changes stats.`);
    checkWhole(rank, 0, perk.max, `${perk.name} rank`);
    if (rank) perks[id] = rank;
  }

  const seen = new Set<Slot>();
  const gear = (input.gear ?? []).map(build => {
    const item = getItem(build.id);
    if (!statSlots.includes(item.slot)) throw new Error(`${item.name} doesn't add to character stats.`);
    if (seen.has(item.slot)) throw new Error(`Two items are in the ${item.slot} slot.`);
    seen.add(item.slot);
    if ((item.requiredLevel ?? 1) > input.level) throw new Error(`${item.name} requires level ${item.requiredLevel}.`);
    const wearer = item.characterClass ?? (item.weapon ? weaponClasses[item.weapon] : undefined);
    if (wearer && wearer !== cls.id) throw new Error(`A ${cls.name} can't wear ${item.name}.`);
    return calculateItem(build.id, build);
  });

  const totals = gearTotals(gear);
  const perkAmount = (id: string) => (perks[id] ?? 0) * (character.guildPerks[id]?.per ?? 0);
  const stats = clientStats(cls, input.level, totals, points, 1 + perkAmount('luck') / 100, glory);
  for (const id of Object.keys(perks)) perkEffects[id](stats, perkAmount(id));
  // The client's estimate counts only gear and WIS; the Character window adds what everyone gets back, and so does the sheet.
  stats.mpRegen += baseMpRegen(input.level);
  return {
    class: cls, level: input.level, name, points, pointsUsed, pointsAvailable, glory, perks, gear,
    gearTotals: totals, gearScore: gearScore(gear), stats,
  };
}

export type CharacterResult = ReturnType<typeof calculateCharacter>;
