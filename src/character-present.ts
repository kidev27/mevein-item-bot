import { catalog } from './catalog.ts';
import type { CharacterResult } from './character.ts';
import { itemTitle, titleColor } from './present.ts';

const { character, rules } = catalog;
/** A sheet line. `highlight` marks the stats players compare first, and the class's bloodline attribute. */
export interface SheetRow { label: string; value: string; note?: string; highlight?: boolean }
export interface SheetSection { title: string; rows: SheetRow[] }

const label = (stat: string) => rules.statLabels[stat] ?? stat.toUpperCase();
const whole = (value: number) => Math.round(value).toLocaleString('en-US');
const decimal = (value: number, digits = 2) => value.toLocaleString('en-US', { maximumFractionDigits: digits });
const percent = (value: number) => `${(value * 100).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

export function sheetTitle(result: CharacterResult) {
  return result.name ?? result.class.name;
}

export function sheetSubtitle(result: CharacterResult) {
  return [result.name ? result.class.name : undefined, `Level ${result.level}`, `Gear score ${whole(result.gearScore)}`]
    .filter(Boolean).join(' · ');
}

/** The sheet's stats, grouped as on the image; the text format uses the same rows. */
export function sheetSections(result: CharacterResult): SheetSection[] {
  const { stats } = result;
  const attributeRows = character.attributes.map(stat => {
    const gear = Math.round(result.gearTotals[stat]);
    const points = result.points[stat] ?? 0;
    const note = [gear && `${whole(gear)} gear`, points && `${whole(points)} points`].filter(Boolean).join(' + ');
    // The class's own attribute also adds damage (its bloodline), so it is marked.
    const bloodline = stat === result.class.mainStat;
    return { label: bloodline ? `${label(stat)} · Bloodline` : label(stat), value: decimal(stats.attributes[stat], 1),
      note: note || undefined, highlight: bloodline };
  });
  return [
    {
      title: 'Attributes',
      rows: [...attributeRows, { label: 'Points spent', value: `${whole(result.pointsUsed)} / ${whole(result.pointsAvailable)}` }],
    },
    {
      title: 'Offense',
      rows: [
        { label: 'Damage', value: `${whole(stats.minDmg)} – ${whole(stats.maxDmg)}`, highlight: true },
        { label: label('crit'), value: percent(stats.crit), highlight: true },
        { label: label('atkspd'), value: `+${percent(stats.atkSpeed)}` },
      ],
    },
    {
      title: 'Defense and utility',
      rows: [
        { label: label('hp'), value: whole(stats.maxHp), highlight: true },
        { label: label('mp'), value: whole(stats.maxMp) },
        { label: label('defense'), value: whole(stats.defense), highlight: true },
        { label: label('hpreg'), value: decimal(stats.hpRegen) },
        { label: label('mpreg'), value: decimal(stats.mpRegen) },
        { label: label('speed'), value: decimal(stats.speed), highlight: true },
        { label: label('find'), value: `+${percent(stats.itemFind)}`, highlight: true },
      ],
    },
  ];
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
export function sheetText(result: CharacterResult) {
  return [
    `**${sheetTitle(result)}** · ${sheetSubtitle(result)}`,
    ...sheetSections(result).flatMap(section => [`__${section.title}__`,
      ...section.rows.map(row => `${row.label}: ${row.highlight ? `**${row.value}**` : row.value}${row.note ? ` (${row.note})` : ''}`)]),
    `__Gear__`, ...(result.gear.length ? gearLines(result).map(line => line.text) : ['None']),
    `Buffs: ${buffsText(result)}`,
  ].join('\n');
}
