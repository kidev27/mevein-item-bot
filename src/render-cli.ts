import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { renderCard } from './card.ts';
import { parseBonuses, parseJewels } from './input.ts';
import { decodeBuild, shareCodeFor } from './share-code.ts';
import { calculateItem } from './stats.ts';

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      quality: { type: 'string' }, upgrade: { type: 'string' }, corruption: { type: 'string' }, bonuses: { type: 'string' }, jewels: { type: 'string' },
      out: { type: 'string' },
    },
  });
  if (positionals.length !== 1) {
    throw new Error('Usage: npm run card -- <item id | share code> [--quality <number>] [--upgrade <0–9>] [--corruption <n>] [--bonuses "STA +19 73%, WIS 55%"] [--jewels "Topaz +4"] [--out <file.png>]');
  }
  const numberOption = (value?: string) => value === undefined ? undefined : value.trim() ? Number(value) : NaN;
  const input = positionals[0];
  const build = input.includes(':') ? decodeBuild(input)
    : {
      id: input, quality: numberOption(values.quality), upgrade: numberOption(values.upgrade) ?? 0,
      corruption: numberOption(values.corruption),
      bonuses: values.bonuses ? parseBonuses(values.bonuses) : undefined,
      jewels: values.jewels ? parseJewels(values.jewels) : undefined,
    };
  const result = calculateItem(build.id, build);
  const shareCode = shareCodeFor(result);
  const out = values.out ?? `output/${shareCode.replace(/[^\w.-]+/g, '_')}.png`;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, await renderCard(result));
  console.log(`Saved ${resolve(out)}\nShare code: ${shareCode}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
