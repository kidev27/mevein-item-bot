import { getItem } from './catalog.ts';
import { calculateItem } from './stats.ts';
import type { BonusInput, JewelInput } from './stats.ts';

export interface Build { id: string; quality?: number; upgrade: number; corruption?: number; bonuses?: BonusInput[]; jewels?: JewelInput[] }

const prefix = 'mv1';

/**
 * Encodes a build as a short, readable code such as `mv1:bow_17:q100:u4`.
 * `:c2` adds corruption; `:bsta@73` adds a bonus line and `:jtopaz+4` a jewel; `=19` after either keeps an entered value.
 */
export function encodeBuild(build: Build) {
  const item = getItem(build.id);
  const parts = [prefix, item.id];
  if (item.quality) parts.push(`q${build.quality ?? 100}`);
  if (item.maxUpgrade) parts.push(`u${build.upgrade}`);
  if (build.corruption) parts.push(`c${build.corruption}`);
  for (const bonus of build.bonuses ?? []) {
    parts.push(`b${bonus.stat}@${bonus.roll}${bonus.value === undefined ? '' : `=${bonus.value}`}`);
  }
  for (const jewel of build.jewels ?? []) {
    parts.push(`j${jewel.id}+${jewel.plus}${jewel.value === undefined ? '' : `=${jewel.value}`}`);
  }
  return parts.join(':');
}

/** The share code for a calculated item. Bonus values are kept only when they were entered. */
export function shareCodeFor(result: ReturnType<typeof calculateItem>) {
  return encodeBuild({
    id: result.item.id, quality: result.quality, upgrade: result.upgrade, corruption: result.corruption,
    bonuses: result.bonuses.map(bonus => ({ stat: bonus.id, roll: bonus.roll, value: bonus.entered ? bonus.value : undefined })),
    jewels: result.jewels.map(jewel => ({ id: jewel.id, plus: jewel.plus, value: jewel.entered ? jewel.value : undefined })),
  });
}

/** Parses and validates a share code. Throws a user-facing error for anything invalid. */
export function decodeBuild(code: string): Build {
  const [version, id, ...rest] = code.trim().toLowerCase().split(':');
  if (version !== prefix || !id) throw new Error('That is not a valid item share code.');
  const fields: Record<string, number> = {};
  const bonuses: BonusInput[] = [];
  const jewels: JewelInput[] = [];
  for (const part of rest) {
    const jewel = part.match(/^j([a-z]+)\+(\d+)(?:=(\d+(?:\.\d+)?))?$/);
    if (jewel) {
      jewels.push({ id: jewel[1], plus: Number(jewel[2]), value: jewel[3] === undefined ? undefined : Number(jewel[3]) });
      continue;
    }
    const bonus = part.match(/^b([a-z]+)@(\d+(?:\.\d+)?)(?:=(\d+(?:\.\d+)?))?$/);
    if (bonus) {
      bonuses.push({ stat: bonus[1], roll: Number(bonus[2]), value: bonus[3] === undefined ? undefined : Number(bonus[3]) });
      continue;
    }
    const key = part[0];
    if (!['q', 'u', 'c'].includes(key) || part.length < 2 || key in fields) {
      throw new Error('That is not a valid item share code.');
    }
    fields[key] = Number(part.slice(1));
  }
  const build = { id, quality: fields.q, upgrade: fields.u ?? 0, corruption: fields.c, bonuses, jewels };
  calculateItem(id, build); // validates every field
  return build;
}
