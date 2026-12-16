// World boss timers from the game website's public status, with each boss's portrait.
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** The status the game website serves: whether the server is up, players online and world boss timers. */
export const statusUrl = 'https://mevein.com/status.json';

export interface WorldBoss {
  name: string;
  level: number;
  map: string;
  alive: boolean;
  /** When a waiting boss spawns, in milliseconds since 1970. Missing when the status gives no time. */
  spawnsAt?: number;
}

/** Reads world bosses from the status JSON. It comes from outside, so entries that don't fit are skipped. */
export function parseBosses(status: unknown): WorldBoss[] {
  const list = (status as { worldBosses?: unknown } | null)?.worldBosses;
  if (!Array.isArray(list)) throw new Error('The Mevein status has no world boss list right now. Try again later.');
  return list.flatMap(entry => {
    const { name, level, map, alive, at } = (entry ?? {}) as Record<string, unknown>;
    if (typeof name !== 'string' || !name.trim() || typeof alive !== 'boolean') return [];
    const spawnsAt = typeof at === 'string' ? Date.parse(at) : NaN;
    return [{
      name: name.trim(),
      level: typeof level === 'number' && Number.isFinite(level) ? level : 0,
      map: typeof map === 'string' ? map : '',
      alive,
      ...(!alive && Number.isFinite(spawnsAt) ? { spawnsAt } : {}),
    }];
  });
}

export async function fetchBosses(fetcher: typeof fetch = fetch) {
  let response: Response;
  try {
    response = await fetcher(statusUrl, { signal: AbortSignal.timeout(10_000), headers: { accept: 'application/json' } });
  } catch {
    throw new Error("Couldn't reach mevein.com for boss timers. Try again in a moment.");
  }
  if (!response.ok) throw new Error(`mevein.com answered ${response.status} for boss timers. Try again in a moment.`);
  return parseBosses(await response.json());
}

// Portraits exported by `npm run icons` from the wiki's renderer: assets/mobs/<id>.png, with id → name in manifest.json.
const mobDir = new URL('../assets/mobs/', import.meta.url);
let portraitIds: Map<string, string> | undefined;
export function portraitPath(name: string) {
  if (!portraitIds) {
    const manifest = fileURLToPath(new URL('manifest.json', mobDir));
    const mobs = existsSync(manifest) ? (JSON.parse(readFileSync(manifest, 'utf8')).mobs ?? {}) as Record<string, string> : {};
    portraitIds = new Map(Object.entries(mobs).map(([id, mobName]) => [mobName.toLowerCase(), id]));
  }
  const id = portraitIds.get(name.toLowerCase());
  const path = id && fileURLToPath(new URL(`${id}.png`, mobDir));
  return path && existsSync(path) ? { id, path } : undefined;
}

// Discord shows at most 10 embeds in a message.
const maxEmbeds = 10;
const colors = { alive: 0x5fd0a0, waiting: 0xd6b46c };

/** The /bosses reply: one embed per boss with its portrait, alive ones first, then by spawn time. */
export function bossesReply(bosses: WorldBoss[]) {
  const sorted = [...bosses].sort((a, b) => Number(b.alive) - Number(a.alive)
    || (a.spawnsAt ?? Infinity) - (b.spawnsAt ?? Infinity)).slice(0, maxEmbeds);
  const files: { attachment: string; name: string; description: string }[] = [];
  const embeds = sorted.map(boss => {
    const seconds = boss.spawnsAt && Math.round(boss.spawnsAt / 1000);
    // Discord timestamps count down in each reader's own time zone.
    const when = boss.alive ? '🟢 **Alive now**' : seconds ? `Spawns <t:${seconds}:R> · <t:${seconds}:t>` : 'Spawn time unknown';
    const portrait = portraitPath(boss.name);
    if (portrait && !files.some(file => file.name === `${portrait.id}.png`)) {
      files.push({ attachment: portrait.path, name: `${portrait.id}.png`, description: boss.name });
    }
    return {
      title: boss.name,
      description: [[boss.level ? `Level ${boss.level}` : '', boss.map].filter(Boolean).join(' · '), when].filter(Boolean).join('\n'),
      color: boss.alive ? colors.alive : colors.waiting,
      ...(portrait ? { thumbnail: { url: `attachment://${portrait.id}.png` } } : {}),
    };
  });
  const content = embeds.length ? '**World bosses** · from mevein.com' : 'No world bosses are listed on mevein.com right now.';
  return { content, embeds, files };
}
