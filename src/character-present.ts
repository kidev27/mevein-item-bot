import { scoreRules } from './build-score.ts';
import { catalog } from './catalog.ts';
import type { CharacterResult } from './character.ts';
import { itemTitle, titleColor } from './present.ts';

const { character, rules } = catalog;
/**
 * A sheet line. `highlight` marks the stats players compare first, and the class's bloodline attribute;
 * `accent` colors a value without the band; `gear` is how much of an attribute comes from gear.
 */
export interface SheetRow {
  label: string; value: string; gear?: number; highlight?: boolean; accent?: boolean;
  /** A colored badge before the value, such as the tier on Rank. */
  badge?: { text: string; color: string };
}
export interface SheetSection { title: string; rows: SheetRow[] }

/** Shown for Rank when the build isn't on the tier list. */
export const rankPlaceholder = '–';
/** A calculated character, with its tier list rank when it has one. */
export type SheetInput = CharacterResult & { rank?: string };

const label = (stat: string) => rules.statLabels[stat] ?? stat.toUpperCase();
const whole = (value: number) => Math.round(value).toLocaleString('en-US');
// Rounded as the game's Character window shows each value: attributes rounded down, regeneration to one decimal.
const decimal = (value: number, digits = 2) => value.toLocaleString('en-US', { maximumFractionDigits: digits });
const percent = (value: number) => `${(value * 100).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

export function sheetTitle(result: CharacterResult) {
  return result.name ?? result.class.name;
}

export function sheetSubtitle(result: CharacterResult) {
  return [result.name ? result.class.name : undefined, `Level ${result.level}`, `Gear score ${whole(result.gearScore)}`]
    .filter(Boolean).join(' · ');
}

const pointsRow = (result: CharacterResult): SheetRow =>
  ({ label: 'Points spent', value: `${whole(result.pointsUsed)} / ${whole(result.pointsAvailable)}` });
function rankRow(result: SheetInput): SheetRow {
  if (!result.rank) return { label: 'Rank', value: rankPlaceholder };
  // The rank reads "A+ · #3 Overall"; on the image the tier becomes a badge in its color.
  const [tier, ...rest] = result.rank.split(' · ');
  const color = scoreRules.tierColors[tier];
  return color ? { label: 'Rank', value: rest.join(' · '), badge: { text: tier, color } } : { label: 'Rank', value: result.rank, accent: true };
}

/** Who the character is: the image's first panel. */
export function profileRows(result: SheetInput): SheetRow[] {
  return [
    { label: 'Name', value: result.name ?? '–' },
    { label: 'Level', value: String(result.level) },
    { label: 'Class', value: result.class.name, accent: true },
    { label: 'Gear Score', value: whole(result.gearScore) },
    pointsRow(result),
    rankRow(result),
  ];
}

export function attributeRows(result: CharacterResult): SheetRow[] {
  return character.attributes.map(stat => {
    // The class's own attribute also adds damage (its bloodline), so it is marked.
    const bloodline = stat === result.class.mainStat;
    return { label: bloodline ? `${label(stat)} · Bloodline` : label(stat), value: whole(Math.floor(result.stats.attributes[stat])),
      gear: Math.round(result.gearTotals[stat]) || undefined, highlight: bloodline };
  });
}

/** The combat stats, one section per column of the image's bottom panel. */
export function statColumns(result: CharacterResult): SheetSection[] {
  const { stats } = result;
  return [
    {
      title: 'Health and defense',
      rows: [
        { label: label('hp'), value: whole(stats.maxHp), highlight: true },
        { label: label('hpreg'), value: decimal(stats.hpRegen, 1) },
        { label: label('mp'), value: whole(stats.maxMp) },
        { label: label('mpreg'), value: decimal(stats.mpRegen, 1) },
        { label: label('defense'), value: whole(stats.defense), highlight: true },
      ],
    },
    {
      title: 'Offense',
      rows: [
        { label: label('mindmg'), value: whole(stats.minDmg), highlight: true },
        { label: label('maxdmg'), value: whole(stats.maxDmg), highlight: true },
        { label: label('atkspd'), value: `+${percent(stats.atkSpeed)}` },
        { label: label('crit'), value: percent(stats.crit), highlight: true },
        { label: label('speed'), value: decimal(stats.speed), highlight: true },
      ],
    },
    {
      title: 'Utility',
      rows: [
        { label: label('find'), value: `+${percent(stats.itemFind)}`, highlight: true },
        { label: 'Bloodline damage', value: `+${whole(stats.bloodline)}` },
      ],
    },
  ];
}

/** Every sheet section, for the text format. */
export function sheetSections(result: SheetInput): SheetSection[] {
  return [{ title: 'Attributes', rows: [...attributeRows(result), pointsRow(result), rankRow(result)] }, ...statColumns(result)];
}

/** The buffs line: glory headgear and guild perk ranks, or that there are none. */
export function buffsText(result: CharacterResult) {
  const parts = [];
  if (result.glory) parts.push(`${character.glory[result.glory - 1].name} (glory ${result.glory})`);
  for (const [id, rank] of Object.entries(result.perks)) parts.push(`${character.guildPerks[id].name} ${rank}`);
  return parts.length ? parts.join(' · ') : 'No buffs';
}

export const gearLines = (result: CharacterResult) =>
  result.gear.map(item => ({ id: item.item.id, text: itemTitle(item), color: titleColor(item) }));

export const sheetNote = "Estimated with the game client's formula. Skills, potions, blessings and other timed boosts aren't included.";

/** The character sheet as text, for format:Text and the Stats as text button. */
export function sheetText(result: SheetInput) {
  return [
    `**${sheetTitle(result)}** · ${sheetSubtitle(result)}`,
    ...sheetSections(result).flatMap(section => [`__${section.title}__`,
      ...section.rows.map(row => `${row.label}: ${row.badge ? `**${row.badge.text}** · ` : ''}${row.highlight ? `**${row.value}**` : row.value}${row.gear ? ` (+${whole(row.gear)} gear)` : ''}`)]),
    `__Gear__`, ...(result.gear.length ? gearLines(result).map(line => line.text) : ['None']),
    `Buffs: ${buffsText(result)}`,
  ].join('\n');
}
