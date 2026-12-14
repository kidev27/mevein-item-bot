import { readFileSync } from 'node:fs';
import { catalog } from './catalog.ts';
import type { CharacterResult } from './character.ts';
import { loadoutSlots } from './loadout.ts';

// The tier list's rules live in data/build-score.json so weights, entry rules and tiers change without code.
interface ScoreRules {
  entry: { minLevel: number; allSlots: boolean; maxItemFind?: number };
  scale: number;
  scores: Record<string, Partial<Record<keyof CombatStats, number>>>;
  tiers: string[];
  steps: number;
  /** Each tier's badge color, after One X's tier list. */
  tierColors: Record<string, string>;
}
export const scoreRules = JSON.parse(readFileSync(new URL('../data/build-score.json', import.meta.url), 'utf8')) as ScoreRules;

export interface CombatStats { burst: number; dps: number; ehp: number; find: number }

/**
 * Burst: an average hit with crits counted in. DPS: burst over the time between attacks.
 * eHP: the damage it takes to kill the character, as Defense cuts a hit to scale / (scale + Defense).
 * Find: the loot multiplier, 1 + Item Find, so a build without Item Find scores 0 instead of failing the log.
 */
export function combatStats({ stats }: CharacterResult): CombatStats {
  const burst = (stats.minDmg + stats.maxDmg) / 2 * (1 + Math.min(1, stats.crit) * (stats.critMult - 1));
  const scale = catalog.character.defenseScale;
  return { burst, dps: burst / stats.attackInterval, ehp: stats.maxHp * (scale + stats.defense) / scale,
    find: 1 + stats.itemFind };
}

/** Each score in scoreRules.scores: a weighted sum of logs, so doubling a stat adds the same amount at any level. */
export function buildScores(result: CharacterResult, rules = scoreRules) {
  const combat = combatStats(result);
  return Object.fromEntries(Object.entries(rules.scores).map(([name, weights]) => [name,
    rules.scale * Object.entries(weights).reduce((sum, [stat, weight]) => sum + weight! * Math.log(combat[stat as keyof CombatStats]), 0)]));
}

/** Why a character can't enter the tier list; empty when it can. */
export function entryProblems(result: CharacterResult, rules = scoreRules) {
  const { minLevel, allSlots, maxItemFind } = rules.entry;
  const problems: string[] = [];
  if (result.level < minLevel) problems.push(`Reach level ${minLevel}.`);
  if (allSlots) {
    const worn = new Set(result.gear.map(({ item }) => item.slot));
    const missing = loadoutSlots.filter(slot => !worn.has(slot));
    if (missing.length) problems.push(`Fill every gear slot (missing: ${missing.join(', ')}).`);
  }
  // Optional: no Item Find cap unless the rules file sets one.
  if (maxItemFind !== undefined && result.stats.itemFind >= maxItemFind) problems.push(`Item Find must be under ${Math.round(maxItemFind * 100)}%.`);
  return problems;
}

/**
 * A score's tier among its class's scores. One step is the class's score range / rules.steps. The top tier holds the
 * best score and each tier below is one step lower; a score more than one step under the lowest tier isn't ranked.
 */
export function tierOf(score: number, classScores: number[], rules = scoreRules) {
  const top = Math.max(score, ...classScores);
  const bottom = Math.min(score, ...classScores);
  const step = (top - bottom) / rules.steps;
  if (step === 0) return rules.tiers.at(-1)!;
  const below = Math.floor((top - score) / step);
  return below < rules.tiers.length ? rules.tiers[rules.tiers.length - 1 - below] : undefined;
}
