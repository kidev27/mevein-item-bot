import { catalog } from './catalog.ts';
import type { BonusInput } from './stats.ts';

const { statLabels, percentStats } = catalog.rules;
const names = new Map(Object.keys(catalog.rules.bonusRanges).flatMap(stat =>
  [[stat, stat], [statLabels[stat]?.toLowerCase() ?? stat, stat]]));
// A bonus as the game prints it: "STA +19 73%", "Critical Chance +1.4% 53%", or just "WIS 55%".
const pattern = /^([a-z][a-z ]*?)\s+(?:\+?(\d+(?:\.\d+)?)%?\s+)?(\d+(?:\.\d+)?)%?$/i;

function statFor(name: string) {
  const key = name.toLowerCase().trim();
  const stat = names.get(key) ?? [...names].filter(([label]) => label.startsWith(key)).map(([, id]) => id)
    .find((id, _, all) => all.every(other => other === id));
  if (!stat) throw new Error(`Unknown bonus stat "${name}". Try one of: ${[...new Set(names.values())].join(', ')}.`);
  return stat;
}

/** Parses comma-separated bonus lines copied from the game. A value, when given, is used as is. */
export function parseBonuses(text: string): BonusInput[] {
  return text.split(/[,;\n]/).map(part => part.replace(/[✦✸]/g, '').trim()).filter(Boolean).map(part => {
    const match = part.match(pattern);
    if (!match) throw new Error(`Couldn't read the bonus "${part}". Write it like "STA +19 73%" or "WIS 55%".`);
    const stat = statFor(match[1]);
    // toPrecision drops float noise from the percent conversion, e.g. 1.4 / 100 = 0.013999999999999999.
    const value = match[2] === undefined ? undefined
      : Number((Number(match[2]) / (percentStats.includes(stat) ? 100 : 1)).toPrecision(12));
    return { stat, roll: Number(match[3]), value };
  });
}
