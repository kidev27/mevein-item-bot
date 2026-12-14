import { test } from 'node:test';
import assert from 'node:assert/strict';
import { catalog, getItem, searchItems } from '../src/catalog.ts';
import { applyLiveTune, usesTuneKey } from '../src/live-tune.ts';
import { calculateItem, formatStat, rarityAt } from '../src/stats.ts';
import { rarityColors, tooltipText } from '../src/present.ts';
import { parseBonuses, parseJewels } from '../src/input.ts';
import type { BonusInput } from '../src/stats.ts';
import { shareCodeFor } from '../src/share-code.ts';

const slotCounts = {
  weapon: 80, helmet: 15, armor: 17, boots: 9, ring: 12,
  necklace: 9, cape: 14, mount: 105, pet: 99, tool: 2,
};

test('the snapshot supplies every wearable slot and has unique item IDs', () => {
  assert.equal(catalog.items.length, 362);
  assert.equal(new Set(catalog.items.map(item => item.id)).size, 362);
  for (const [slot, count] of Object.entries(slotCounts)) {
    assert.equal(catalog.items.filter(item => item.slot === slot).length, count, slot);
  }
  assert.deepEqual(searchItems('wyrmstring bow').map(item => item.id), ['bow_17']);
  assert.equal(searchItems('abyssal', 'cape').length, 6);
  assert.equal(searchItems('wedding').some(item => item.kind === 'wedding_wear'), true);
});

test('the Abyssal bow matches the screenshot and preserves non-linear quality scaling', () => {
  const values = (quality: number, upgrade: number) =>
    calculateItem('bow_17', { quality, upgrade }).stats.map(formatStat);
  assert.deepEqual(values(100, 4), ['233', '398', '12.8%']);
  assert.deepEqual(values(99, 4), ['231', '393', '12.6%']);
  assert.deepEqual(values(88, 4), ['208', '347', '11.1%']);
  assert.deepEqual(values(100, 0), ['175', '301', '12.8%']);
  assert.deepEqual(values(100, 9), ['306', '520', '12.8%']);
});

test('Crimson Sabatons match the in-game tooltip, in the game\'s line order', () => {
  const result = calculateItem('boots_15', { quality: 99, upgrade: 0 });
  assert.deepEqual(tooltipText(result), [
    'Crimson Sabatons', 'Boots', 'Legendary 99% · Red tier · Requires level 65',
    'Defense +89', 'Max HP +84', 'Movement Speed +10.39', 'Jewel slot 0 / 2', 'Upgrade level +0 / +9 Bonuses 0 / 4',
  ]);
  assert.equal(calculateItem('boots_15', { quality: 69 }).jewelSlots, 1);
  assert.equal(calculateItem('boots_15', { quality: 69 }).bonusSlots, 2);
});

test('upgraded gear gains HP, MP and crit as on the live server', () => {
  // Equipped pieces read from in-game tooltips.
  const lines = (id: string, options: Parameters<typeof calculateItem>[1]) => tooltipText(calculateItem(id, options));
  assert.ok(lines('necklace_15', { quality: 96, upgrade: 4 }).includes('Max HP +106'));
  assert.ok(lines('necklace_15', { quality: 96, upgrade: 4 }).includes('Max MP +155'));
  assert.ok(lines('ring_15', { quality: 90, upgrade: 4 }).includes('Max HP +117'));
  assert.ok(lines('ring_15', { quality: 90, upgrade: 4 }).includes('Max MP +112'));
  assert.ok(lines('boots_15', { quality: 81, upgrade: 5 }).includes('Max HP +102'));
  assert.ok(lines('armor_11', { quality: 100, upgrade: 3 }).includes('Max HP +162'));
  const cape = lines('cape_15', { quality: 100, upgrade: 3, corruption: 2 });
  assert.ok(cape.includes('Max HP +96') && cape.includes('Critical Chance +11.4%'));
});

test('corruption wears base stats down like the in-game Bloodmoon Dragon Bow', () => {
  const result = calculateItem('bow_15', { quality: 100, corruption: 2 });
  assert.deepEqual(result.stats.map(formatStat), ['107', '183', '7%']);
  assert.ok(tooltipText(result).includes('Attack Speed +7.0%'));
  assert.equal(tooltipText(result).at(-1), 'Corruption: 2');
  assert.throws(() => calculateItem('mount_pony', { corruption: 1 }), /cannot be corrupted/);
  assert.throws(() => calculateItem('bow_15', { corruption: 34 }), /Corruption must be/);
});

test('bonus lines match in-game rolls, and entered values are kept', () => {
  const bonuses = (id: string, list: BonusInput[]) =>
    calculateItem(id, { quality: 100, bonuses: list }).bonuses.map(formatStat);
  assert.deepEqual(bonuses('bow_15', parseBonuses('✦ STA 73%, Critical Chance 53%, DEX 73%')), ['19', '1.4%', '19']);
  assert.deepEqual(bonuses('rod_15', parseBonuses('WIS 55%, LUCK 67%')), ['13', '16']);
  // Max MP and MP Regen use the live server's bonus ranges; an entered value is kept as is.
  assert.deepEqual(bonuses('rod_15', parseBonuses('Max MP 53%, MP Regen 60%')), ['84', '28.49']);
  assert.deepEqual(bonuses('rod_15', parseBonuses('Max MP +85 53%')), ['85']);
  assert.deepEqual(parseBonuses('crit +1.4% 53%'), [{ stat: 'crit', roll: 53, value: 0.014 }]);
  assert.throws(() => parseBonuses('Speedy +3 50%'), /Unknown bonus stat/);
  assert.throws(() => parseBonuses('STA plenty'), /Couldn't read/);
  assert.throws(() => calculateItem('bow_15', { bonuses: parseBonuses('Min Damage 50%') }), /can't roll as a bonus/);
  assert.throws(() => calculateItem('bow_15', { bonuses: parseBonuses('STA 50%, STA 60%') }), /appears twice/);
  assert.throws(() => calculateItem('bow_15', { quality: 65, bonuses: parseBonuses('STA 1%, DEX 1%, WIS 1%') }), /2 bonus slots/);
  assert.throws(() => calculateItem('pickaxe', { bonuses: parseBonuses('STA 50%') }), /has no bonus lines/);
  assert.throws(() => calculateItem('mount_pony', { bonuses: parseBonuses('STA 1%, DEX 1%, WIS 1%, INT 1%, LUCK 1%') }), /4 bonus slots/);
  assert.ok(calculateItem('bow_17', { upgrade: 4, bonuses: parseBonuses('STA 100%') }).bonuses[0].value > 0);
  // An entered value that is the tooltip's rounding of the roll's value gives way to the exact value; its share code keeps it.
  const crit = calculateItem('mount_clam', { upgrade: 6, bonuses: [{ stat: 'crit', roll: 50, value: 0.02 }] });
  assert.notEqual(crit.bonuses[0].value, 0.02);
  assert.equal(formatStat(crit.bonuses[0]), '2%');
  assert.equal(shareCodeFor(crit), 'mv1:mount_clam:u6:bcrit@50=0.02');
});

test('jewels and merchant prices match the in-game Wyrmstring and Bloodmoon bows', () => {
  const rolls = (...stats: string[]) => stats.map(stat => ({ stat, roll: 50 }));
  const wyrm = calculateItem('bow_17', { upgrade: 6, bonuses: rolls('defense', 'find', 'dex', 'crit'), jewels: parseJewels('◆ Jewel: Topaz +4 (+27 DEX), Topaz +4') });
  assert.equal(wyrm.sellPrice, 37800);
  assert.deepEqual(wyrm.jewels.map(jewel => [jewel.value, jewel.entered]), [[27, true], [27, false]]);
  assert.ok(tooltipText(wyrm).includes('◆ Jewel: Topaz +4 (+27 DEX)'));
  assert.ok(tooltipText(wyrm).includes('Jewel slot 2 / 2'));
  assert.ok(!tooltipText(wyrm).some(line => line.startsWith('Sells for')), 'the price is on the card only');
  assert.equal(calculateItem('bow_15', { corruption: 2, bonuses: rolls('sta', 'crit', 'dex', 'mp') }).sellPrice, 8694);
  // Live tune values: Amber is raw, Jade is a percent sent in display units, Onyx keeps the client value.
  assert.equal(catalog.rules.jewels.amber.value, 9);
  assert.equal(catalog.rules.jewels.jade.value, 0.0075);
  assert.equal(catalog.rules.jewels.onyx.value, 5);
  assert.deepEqual(parseJewels('jade +2 (+1%)'), [{ id: 'jade', plus: 2, value: 0.01 }]);
  assert.throws(() => parseJewels('Opal +1'), /Unknown jewel/);
  assert.throws(() => calculateItem('bow_15', { quality: 50, jewels: parseJewels('Ruby, Ruby') }), /1 jewel slot/);
  assert.throws(() => calculateItem('bow_15', { jewels: parseJewels('Ruby +10') }), /\+0 to \+9/);
  assert.throws(() => calculateItem('pickaxe', { jewels: parseJewels('Ruby') }), /no jewel slots/);
  assert.equal(calculateItem('pet_cat').sellPrice, 175);
  assert.equal(calculateItem('mount_dread').sellPrice, 1); // the client's price for mounts and pets with no shop price
});

test('bonus roll colors follow the live thresholds seen in game', () => {
  const colors = (rolls: number[], color: string) => rolls.forEach(roll => assert.equal(rarityColors[rarityAt(roll)], color, `${roll}%`));
  colors([53, 55, 56], rarityColors.Uncommon);
  colors([60, 67, 73], rarityColors.Rare);
  colors([82, 90, 93, 94, 95], rarityColors.Epic);
});

test('every wearable item has finite stats at its supported endpoints', () => {
  for (const item of catalog.items) {
    const options = item.quality ? [{ quality: 0 }, { quality: 98.5 }, { quality: 110 }] : [{}];
    for (const qualityOption of options) {
      for (const upgrade of [0, item.maxUpgrade]) {
        const result = calculateItem(item.id, { ...qualityOption, upgrade });
        assert.ok(result.stats.every(stat => stat.label && Number.isFinite(stat.value)), item.id);
        if (item.quality) assert.equal(result.stats.length, Object.keys(catalog.rules.profiles[item.slot] ?? {}).length, item.id);
      }
    }
  }
});

test('special categories use their own rules and validate unsupported parameters', () => {
  assert.deepEqual(calculateItem('pickaxe', { upgrade: 6 }).stats.map(line => line.value), [16, 16]);
  assert.equal(calculateItem('fishing_rod', { upgrade: 9 }).stats[0].value, 0.93);
  assert.equal(calculateItem('mount_pony', { upgrade: 2 }).stats.map(formatStat)[0], '30%');
  assert.equal(calculateItem('outfit_dress', { upgrade: 2 }).stats[0].value, 77);
  assert.throws(() => calculateItem('pet_cat', { upgrade: 1 }), /cannot be upgraded/);
  assert.throws(() => calculateItem('wedding_ring', { quality: 90 }), /no item quality/);
  assert.throws(() => calculateItem('bow_17', { quality: 111 }), /Quality must be/);
  assert.throws(() => calculateItem('bow_17', { upgrade: 0.5 }), /whole number/);
  assert.throws(() => calculateItem('hp_potion'), /Unknown wearable item/);
});

test('live tune keys map onto the catalog in the right units', () => {
  assert.equal(getItem('warrior_armor_17').power, 1.5);
  assert.equal(catalog.rules.minimumUpgradeGain.crit, 0.0025);
  assert.equal(catalog.rules.sellRate, 0.035);
  assert.deepEqual(catalog.rules.rarityThresholds, { green: 40, yellow: 60, orange: 80, red: 99 });
  const target = structuredClone({ items: catalog.items, rules: catalog.rules, character: catalog.character });
  applyLiveTune(target, { 'gear.roll.crit.hi': 0.1, 'gear.step.str': 3 });
  assert.deepEqual([target.rules.bonusRanges.crit[1], target.rules.minimumUpgradeGain.str], [0.001, 3]);
  assert.throws(() => applyLiveTune(target, { 'mob.wolf.hp': 9 }), /isn't used by the bot/);
  assert.throws(() => applyLiveTune(target, { 'jewel.value.opal': 9 }), /unknown jewel "opal"/);
  assert.equal(usesTuneKey('gear.quality.bossMin'), false);
  // Class values: raw numbers as is, per-point percents divided by 100.
  const { warrior, ninja } = catalog.character.classes;
  assert.deepEqual([warrior.hpPerLevel, warrior.dmgMult, warrior.perPoint.bloodline, ninja.perPoint.bloodline], [76, 2.4, 0.45, 0.6]);
  applyLiveTune(target, { 'class.ninja.stat.luckFind': 0.5, 'class.ninja.critChance': 30 });
  assert.deepEqual([target.character.classes.ninja.perPoint.luckFind, target.character.classes.ninja.critChance], [0.005, 0.3]);
  assert.throws(() => applyLiveTune(target, { 'class.paladin.hpPerLevel': 1 }), /unknown class "paladin"/);
  // The live server raises the MP everyone gets back at level 1; the town share is a percent.
  assert.equal(catalog.character.mpRegen.low, 0.8);
  applyLiveTune(target, { 'rule.mp.town': 8 });
  assert.equal(target.character.mpRegen.town, 0.08);
});
