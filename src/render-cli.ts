import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { renderCard } from './card.ts';
import { decodeBuild, encodeBuild } from './share-code.ts';
import { calculateItem } from './stats.ts';

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      quality: { type: 'string' }, upgrade: { type: 'string' }, corruption: { type: 'string' }, out: { type: 'string' },
    },
  });
  if (positionals.length !== 1) {
    throw new Error('Usage: npm run card -- <item id | share code> [--quality <number>] [--upgrade <0–9>] [--corruption <n>] [--out <file.png>]');
  }
  const numberOption = (value?: string) => value === undefined ? undefined : value.trim() ? Number(value) : NaN;
  const input = positionals[0];
  const build = input.includes(':') ? decodeBuild(input)
    : {
      id: input, quality: numberOption(values.quality), upgrade: numberOption(values.upgrade) ?? 0,
      corruption: numberOption(values.corruption),
    };
  const result = calculateItem(build.id, build);
  const shareCode = encodeBuild({ ...build, quality: result.quality, upgrade: result.upgrade, corruption: result.corruption });
  const out = values.out ?? `output/${shareCode.replaceAll(':', '_')}.png`;
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, await renderCard(result, { shareCode }));
  console.log(`Saved ${resolve(out)}\nShare code: ${shareCode}`);
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
