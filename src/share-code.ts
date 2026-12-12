import { getItem } from './catalog.ts';
import { calculateItem } from './stats.ts';

export interface Build { id: string; quality?: number; upgrade: number }

const prefix = 'mv1';

/** Encodes a build as a short, readable code such as `mv1:bow_17:q100:u4`. */
export function encodeBuild(build: Build) {
  const item = getItem(build.id);
  const parts = [prefix, item.id];
  if (item.quality) parts.push(`q${build.quality ?? 100}`);
  if (item.maxUpgrade) parts.push(`u${build.upgrade}`);
  return parts.join(':');
}

/** Parses and validates a share code. Throws a user-facing error for anything invalid. */
export function decodeBuild(code: string): Build {
  const [version, id, ...rest] = code.trim().toLowerCase().split(':');
  if (version !== prefix || !id) throw new Error('That is not a valid item share code.');
  const fields: Record<string, number> = {};
  for (const part of rest) {
    const key = part[0];
    if (!['q', 'u'].includes(key) || part.length < 2 || key in fields) {
      throw new Error('That is not a valid item share code.');
    }
    fields[key] = Number(part.slice(1));
  }
  const build = { id, quality: fields.q, upgrade: fields.u ?? 0 };
  calculateItem(id, build); // validates item, quality, and upgrade
  return build;
}
