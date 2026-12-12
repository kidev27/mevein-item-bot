import { parseArgs } from 'node:util';
import { searchItems } from './catalog.ts';
import { parseBonuses, parseJewels } from './input.ts';
import { calculateItem, formatStat } from './stats.ts';

try {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      quality: { type: 'string' }, upgrade: { type: 'string' }, corruption: { type: 'string' }, bonuses: { type: 'string' }, jewels: { type: 'string' },
      json: { type: 'boolean' },
    },
  });
  const [command, ...args] = positionals;
  if (command === 'search') {
    for (const item of searchItems(args.join(' '))) console.log(`${item.id}\t${item.name}\t${item.slot}`);
  } else if (command === 'view' && args.length === 1) {
    const numberOption = (value?: string) => value === undefined ? undefined : value.trim() ? Number(value) : NaN;
    const result = calculateItem(args[0], {
      quality: numberOption(values.quality), upgrade: numberOption(values.upgrade),
      corruption: numberOption(values.corruption),
      bonuses: values.bonuses ? parseBonuses(values.bonuses) : undefined,
      jewels: values.jewels ? parseJewels(values.jewels) : undefined,
    });
    if (values.json) console.log(JSON.stringify(result, null, 2));
    else {
      console.log(`${result.item.name}${result.item.maxUpgrade ? ` +${result.upgrade}` : ''}`);
      if (result.quality !== undefined) console.log(`${result.quality}% quality · ${result.rarity}`);
      if (result.corruption) console.log(`Corruption ${result.corruption}`);
      for (const stat of result.stats) console.log(`${stat.label}  ${formatStat(stat)}`);
      for (const bonus of result.bonuses) console.log(`✦ ${bonus.label}  ${formatStat(bonus)}  ${bonus.roll}%`);
      for (const jewel of result.jewels) console.log(`◆ ${jewel.name} +${jewel.plus}  +${jewel.value} ${jewel.label}`);
      if (result.sellPrice !== undefined) console.log(`Sells for ${result.sellPrice.toLocaleString('en-US')} gold`);
      console.log(`Source build ${result.source.build}`);
    }
  } else {
    throw new Error('Usage: npm run item -- search <name> | view <id> [--quality <number>] [--upgrade <0–9>] [--corruption <n>] [--bonuses "STA +19 73%"] [--jewels "Topaz +4"] [--json]');
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
