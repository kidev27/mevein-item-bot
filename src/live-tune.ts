// The live server sends a "tune" message with every value it changes from the public client's defaults.
// data/live-tune.json keeps the keys this bot uses, exactly as the server names them; this file maps each
// key onto the catalog. To support a new key, add one entry to `rules` below.

/** What a tune key can change. Kept apart from catalog.ts so the import script can use it without the catalog. */
export interface TuneTarget {
  items: { id: string; power: number }[];
  rules: {
    percentStats: string[];
    bonusRanges: Record<string, [number, number]>;
    minimumUpgradeGain: Partial<Record<string, number>>;
    rarityThresholds: Record<string, number>;
    jewels: Record<string, { stat: string; value: number }>;
    sellRate: number;
  };
  character: {
    classes: Record<string, Record<string, unknown> & { perPoint: Record<string, number> }>;
    mpRegen: { low: number; high: number; at: number; town: number };
    defenseScale: number;
  };
}

type Apply = (target: TuneTarget, value: number, ...parts: string[]) => void;

// The server sends percent values in display units (0.25 for 0.25%), so they are divided by 100.
const scaleFor = (target: TuneTarget, stat: string) => target.rules.percentStats.includes(stat) ? 100 : 1;
// Class values the client edits as percents; every other class value is sent as is.
const percentClassValues = new Set(['critChance', 'lifesteal', 'dexCrit', 'intCrit', 'luckCrit', 'luckFind']);
const classValue = (key: string, value: number) => value / (percentClassValues.has(key) ? 100 : 1);
function need<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`Live tune names an unknown ${what}.`);
  return value;
}

const rules: [RegExp, Apply][] = [
  // An item's base-line multiplier; bonus lines don't use it.
  [/^item\.(\w+)\.power$/, (target, value, id) => {
    need(target.items.find(item => item.id === id), `item "${id}"`).power = value;
  }],
  // A bonus line's size at 0% and 100% roll. The client sorts the pair, so a low above high still works.
  [/^gear\.roll\.(\w+)\.(lo|hi)$/, (target, value, stat, end) => {
    const range = need(target.rules.bonusRanges[stat], `bonus stat "${stat}"`);
    range[end === 'lo' ? 0 : 1] = value / scaleFor(target, stat);
  }],
  // The least a stat gains per upgrade level.
  [/^gear\.step\.(\w+)$/, (target, value, stat) => {
    target.rules.minimumUpgradeGain[stat] = value / scaleFor(target, stat);
  }],
  // Where quality and bonus rolls turn green, yellow, orange and red.
  [/^gear\.quality\.(green|yellow|orange|red)$/, (target, value, color) => {
    target.rules.rarityThresholds[color] = value;
  }],
  // What a +0 jewel gives; crit jewels are percent values.
  [/^jewel\.value\.(\w+)$/, (target, value, id) => {
    const jewel = need(target.rules.jewels[id], `jewel "${id}"`);
    jewel.value = value / scaleFor(target, jewel.stat);
  }],
  // The share of an item's price a merchant pays, in percent.
  [/^rule\.sell\.rate$/, (target, value) => { target.rules.sellRate = value / 100; }],
  // MP everyone gets back a second; the town share is a percent.
  [/^rule\.mp\.(low|high|at|town)$/, (target, value, key) => {
    target.character.mpRegen[key as 'low'] = key === 'town' ? value / 100 : value;
  }],
  // How much Defense cuts a hit on a player.
  [/^rule\.stat\.defenseScale$/, (target, value) => { target.character.defenseScale = value; }],
  // What a point of each attribute gives a class, such as its bloodline damage.
  [/^class\.(\w+)\.stat\.(\w+)$/, (target, value, id, key) => {
    const perPoint = need(target.character.classes[id], `class "${id}"`).perPoint;
    need(perPoint[key], `class value "${id}.stat.${key}"`);
    perPoint[key] = classValue(key, value);
  }],
  // A class's own numbers, such as HP per level. Only numbers the catalog holds can change.
  [/^class\.(\w+)\.(\w+)$/, (target, value, id, key) => {
    const found = need(target.character.classes[id], `class "${id}"`);
    if (typeof found[key] === 'number') found[key] = classValue(key, value);
  }],
];

const ruleFor = (key: string) => rules.find(([pattern]) => pattern.test(key));

/** True for the tune keys this bot uses. */
export const usesTuneKey = (key: string) => ruleFor(key) !== undefined;

/** Writes each tune value onto `target`. Throws on a key the bot doesn't use, so typos don't pass silently. */
export function applyLiveTune(target: TuneTarget, values: Record<string, number>) {
  for (const [key, value] of Object.entries(values)) {
    const rule = ruleFor(key);
    if (!rule) throw new Error(`Live tune key "${key}" isn't used by the bot.`);
    if (!Number.isFinite(value)) throw new Error(`Live tune key "${key}" must be a number.`);
    const [, ...parts] = key.match(rule[0])!;
    rule[1](target, value, ...parts);
  }
}
