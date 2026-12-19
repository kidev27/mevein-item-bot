// Blacksmith upgrade tracker: log each try at the anvil, then see the observed success rates.
// The client never shows the odds (the server rolls them), so rates come only from logged tries.
//
//   npm run smith -- add <from+> <ok|fail|broke> [--charm] [--wisdom] [--smith town|spire|guild]
//   npm run smith -- rates [--by-smith]
//   npm run smith -- undo
//
// Tries go to storage/smith-tracker.jsonl, one JSON object a line (SMITH_TRACKER overrides the path).
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export type Outcome = 'ok' | 'fail' | 'broke';
export type Smith = 'town' | 'spire' | 'guild';
export interface Attempt { plus: number; outcome: Outcome; charm: boolean; wisdom: boolean; smith: Smith; at: string }
export interface RateRow { plus: number; charm: boolean; smith?: Smith; tries: number; ok: number; broke: number; rate: number; low: number; high: number }

const outcomes: Outcome[] = ['ok', 'fail', 'broke'];
const smiths: Smith[] = ['town', 'spire', 'guild'];
const maxPlus = 8; // the last step is +8 to +9

/** Reads `add` arguments into a logged try. */
export function parseAttempt(args: string[], at = new Date().toISOString()): Attempt {
  const [plusText, outcome, ...flags] = args;
  const plus = Number(plusText);
  if (!Number.isInteger(plus) || plus < 0 || plus > maxPlus) throw new Error(`From + must be 0 to ${maxPlus} (the + before the try).`);
  if (!outcomes.includes(outcome as Outcome)) throw new Error('Result must be ok, fail or broke.');
  const smithAt = flags.indexOf('--smith');
  const smith = (smithAt >= 0 ? flags[smithAt + 1] : 'town') as Smith;
  if (!smiths.includes(smith)) throw new Error('Smith must be town, spire or guild.');
  return { plus, outcome: outcome as Outcome, charm: flags.includes('--charm'), wisdom: flags.includes('--wisdom'), smith, at };
}

/** 95% Wilson score interval: honest ranges even with few tries or rates near 0 or 100%. */
export function wilson(ok: number, tries: number, z = 1.96): [number, number] {
  if (tries === 0) return [0, 1];
  const p = ok / tries, z2 = z * z, d = 1 + z2 / tries;
  const mid = (p + z2 / (2 * tries)) / d;
  const half = (z * Math.sqrt(p * (1 - p) / tries + z2 / (4 * tries * tries))) / d;
  return [Math.max(0, mid - half), Math.min(1, mid + half)];
}

/** Success rate per starting + and Smith's Blessing use (and smith, if asked). */
export function rates(attempts: Attempt[], bySmith = false): RateRow[] {
  const groups = new Map<string, RateRow>();
  for (const a of attempts) {
    const key = `${a.plus}|${a.charm}|${bySmith ? a.smith : ''}`;
    const row = groups.get(key) ?? { plus: a.plus, charm: a.charm, ...(bySmith ? { smith: a.smith } : {}), tries: 0, ok: 0, broke: 0, rate: 0, low: 0, high: 0 };
    row.tries++;
    if (a.outcome === 'ok') row.ok++;
    if (a.outcome === 'broke') row.broke++;
    groups.set(key, row);
  }
  return [...groups.values()]
    .map(r => { const [low, high] = wilson(r.ok, r.tries); return { ...r, rate: r.ok / r.tries, low, high }; })
    .sort((a, b) => a.plus - b.plus || Number(a.charm) - Number(b.charm) || (a.smith ?? '').localeCompare(b.smith ?? ''));
}

const pct = (n: number) => `${(n * 100).toFixed(1)}%`;

export function formatRates(rows: RateRow[]): string {
  if (rows.length === 0) return 'No tries logged yet. Add one with: npm run smith -- add <from+> <ok|fail|broke>';
  const bySmith = rows.some(r => r.smith);
  const head = ['Step', 'Blessing', ...(bySmith ? ['Smith'] : []), 'Tries', 'OK', 'Rate', '95% range', 'Broke'];
  const body = rows.map(r => [`+${r.plus}→+${r.plus + 1}`, r.charm ? 'yes' : 'no', ...(bySmith ? [r.smith ?? ''] : []),
    String(r.tries), String(r.ok), pct(r.rate), `${pct(r.low)}–${pct(r.high)}`, String(r.broke)]);
  const widths = head.map((h, i) => Math.max(h.length, ...body.map(b => b[i].length)));
  const line = (cells: string[]) => cells.map((c, i) => c.padEnd(widths[i])).join('  ').trimEnd();
  return [line(head), ...body.map(line)].join('\n');
}

export function readTracker(path: string): Attempt[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').filter(l => l.trim()).map(l => JSON.parse(l) as Attempt);
}

function main(argv: string[]) {
  const path = process.env.SMITH_TRACKER ?? 'storage/smith-tracker.jsonl';
  const [command, ...args] = argv;
  if (command === 'add') {
    const attempt = parseAttempt(args);
    mkdirSync(dirname(path), { recursive: true });
    appendFileSync(path, `${JSON.stringify(attempt)}\n`);
    console.log(`Logged +${attempt.plus} ${attempt.outcome}${attempt.charm ? ' with Blessing' : ''} (${readTracker(path).length} tries).`);
  } else if (command === 'undo') {
    const attempts = readTracker(path);
    const last = attempts.pop();
    writeFileSync(path, attempts.map(a => `${JSON.stringify(a)}\n`).join(''));
    console.log(last ? `Removed +${last.plus} ${last.outcome}.` : 'Nothing to undo.');
  } else if (command === 'rates' || command === undefined) {
    console.log(formatRates(rates(readTracker(path), args.includes('--by-smith'))));
  } else {
    throw new Error('Commands: add, rates, undo.');
  }
}

if (import.meta.main) {
  try { main(process.argv.slice(2)); } catch (error) { console.error((error as Error).message); process.exitCode = 1; }
}
