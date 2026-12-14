import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { calculateCharacter, gloryTier, pointsAt } from '../src/character.ts';
import { characterCodeFor, classIdFor, decodeCharacter, parseBuffs, parseGear, parsePoints } from '../src/character-code.ts';
import { sheetText } from '../src/character-present.ts';

const fixtureGear = () => parseGear(readFileSync(new URL('fixtures/loadout-v1.json', import.meta.url), 'utf8'));

test('a character without gear follows the class growth, live tune and levels past 75', () => {
  const fresh = calculateCharacter({ classId: 'warrior', level: 1 }).stats;
  assert.deepEqual([fresh.minDmg, fresh.maxDmg, fresh.maxHp, fresh.maxMp, fresh.defense, fresh.speed, fresh.crit, fresh.itemFind],
    [11, 11, 310, 35, 8, 155, 0.1, 0]);
  // Level 99: class growth stops at 75; the 24 levels past it add 1% attack, HP and Item Find each.
  // Live tune: Warrior HP per level 76 and bloodline 0.45 damage per STR.
  const capped = calculateCharacter({ classId: 'warrior', level: 99, points: { str: 100 } }).stats;
  assert.equal(capped.minDmg, Math.round((11 + 3 * 74 + 100 * 0.45) * 1.24));
  assert.equal(capped.maxHp, Math.round((310 + 76 * 74 + 100 * 2) * 1.24));
  assert.equal(capped.defense, 8 + Math.floor(0.6 * 75));
  assert.equal(capped.itemFind, 0.24);
  assert.equal(pointsAt(99), 294);
  assert.equal(pointsAt(120), 294);
});

test('gear, glory and guild perks add up on the sheet', () => {
  const gear = fixtureGear();
  const plain = calculateCharacter({ classId: 'sigil', level: 99, gear, points: { int: 100 } });
  assert.deepEqual(plain.stats.attributes, { str: 0, sta: 59, dex: 40, int: 281, wis: 23, luck: 26 });
  assert.deepEqual([plain.stats.minDmg, plain.stats.maxDmg, plain.stats.defense, plain.stats.maxHp, plain.stats.maxMp],
    [675, 812, 609, 5749, 1152]);
  assert.equal(plain.gearScore, 943);
  const buffed = calculateCharacter({ classId: 'sigil', level: 99, gear, points: { int: 100 },
    buffs: { glory: 3, perks: { hp: 5, defense: 2, damage: 1, luck: 5 } } });
  assert.equal(buffed.stats.attributes.luck, 26 * 1.05);
  assert.equal(buffed.stats.maxHp, Math.round(5749 * 1.1));
  assert.equal(buffed.stats.defense, 649);
  // Fury applies to hits; the in-game character window leaves it out of Damage, and so does the sheet.
  assert.equal(buffed.stats.minDmg, 675);
  assert.ok(Math.abs(buffed.stats.itemFind - plain.stats.itemFind - 0.03 - 26 * 0.05 * 0.004) < 1e-9);
  assert.equal(gloryTier(4999), 2);
  assert.equal(gloryTier(5000), 3);
});

test('a sheet from the version 2 export matches the in-game character window', () => {
  // legend27, level 83 Dark Sigil, 246 points in INT, guild Bulwark 5 and Lucky 3 (and Fury 5, which the window leaves out).
  const gear = parseGear(readFileSync(new URL('fixtures/loadout-v2.json', import.meta.url), 'utf8'));
  const { stats } = calculateCharacter({ classId: 'sigil', level: 83, gear, points: { int: 246 },
    buffs: { perks: { damage: 5, defense: 5, luck: 3 } } });
  assert.deepEqual([stats.attributes.sta, stats.attributes.int, stats.minDmg, stats.maxDmg, stats.defense, stats.maxMp],
    [83, 437, 691, 812, 764, 1320]);
  assert.equal((stats.crit * 100).toFixed(1), '50.4');
  assert.equal((stats.itemFind * 100).toFixed(1), '64.3');
  // The window's 5,367 Max HP includes the guild hall altar's +5%, which the sheet doesn't take.
  assert.equal(Math.round(stats.maxHp * 1.05), 5367);
});

test('an Archer copied with Mevein Toolkit matches the in-game character window', () => {
  // Balls, level 85 Archer, 252 points in DEX, guild Bulwark 5, Lucky 3 and Fury 5, with a mount and pet.
  const gear = parseGear('mv1:bow_17:q100:u6:bdefense@95=128:bfind@56=0.414:bdex@93=60:bcrit@95=0.071:jtopaz+4=27:jtopaz+4=27 '
    + 'mv1:helmet_15:q99:u6:bstr@86=19:bdex@77=18:bsta@87=20:bmaxdmg@55=9:jtopaz+4=27:jonyx+3=12.5 '
    + 'mv1:armor_15:q99:u5:c3:bdex@91=36:bsta@95=37:bcrit@87=0.039:bmindmg@69=11 '
    + 'mv1:boots_15:q99:u4:c3:bsta@55=13:bmaxdmg@76=9:bdex@67=15:bcrit@78=0.019:jtopaz+3=22.5:jonyx+4=15 '
    + 'mv1:ring_15:q99:u8:bmaxdmg@66=10:bcrit@68=0.024:bdex@76=20:bdefense@65=46:jonyx+3=12.5:jtopaz+4=27 '
    + 'mv1:necklace_15:q100:u7:bdefense@98=51:bdex@93=22:bsta@93=22:bluck@81=21:jonyx+3=12.5:jtopaz+4=27 '
    + 'mv1:cape_15:q99:u5:c3:bdex@57=16:bmaxdmg@80=10:bsta@81=19:bfind@74=0.15:jtopaz+3=22.5 '
    + 'mv1:mount_clam:u6:bcrit@50=0.02:bhpreg@69=3.22:bfind@73=0.175:bwis@53=17 mv1:pet_cat:bmaxdmg@44=1:bluck@41=2:bmindmg@62=1:bwis@73=2');
  const { stats } = calculateCharacter({ classId: 'ninja', level: 85, gear, points: { dex: 252 },
    buffs: { perks: { damage: 5, defense: 5, luck: 3 } } });
  assert.deepEqual([stats.attributes.str, stats.attributes.sta, stats.attributes.dex, stats.minDmg, stats.maxDmg, stats.defense, stats.maxMp, stats.speed],
    [19, 111, 619, 1132, 1366, 954, 887, 250]);
  assert.equal(Math.round(stats.atkSpeed * 1000) / 10, 12.8);
  assert.equal(stats.hpRegen.toFixed(1), '3.3');
  // MP regeneration includes the 5 MP a second everyone gets back from level 75.
  assert.equal(stats.mpRegen.toFixed(1), '6.1');
  // The window's 5,196 Max HP includes the guild hall altar's +5%.
  assert.equal(Math.round(stats.maxHp * 1.05), 5196);
  // The copy keeps bonus values as the tooltips round them (0.1%), so Critical chance and Item Find can be a few tenths off.
  assert.ok(Math.abs(stats.crit * 100 - 84.8) < 0.3, String(stats.crit));
  assert.ok(Math.abs(stats.itemFind * 100 - 93.3) < 0.3, String(stats.itemFind));
});

test('the sheet refuses builds the game would not allow', () => {
  assert.throws(() => calculateCharacter({ classId: 'paladin', level: 1 }), /Unknown class/);
  assert.throws(() => calculateCharacter({ classId: 'warrior', level: 100 }), /Level must be/);
  assert.throws(() => calculateCharacter({ classId: 'warrior', level: 10, points: { str: 28 } }), /a level 10 character has 27/);
  assert.throws(() => calculateCharacter({ classId: 'warrior', level: 10, points: { power: 1 } }), /isn't an attribute/);
  assert.throws(() => calculateCharacter({ classId: 'warrior', level: 99, gear: fixtureGear() }), /can't wear Crimson Dragon Blade/);
  assert.throws(() => calculateCharacter({ classId: 'sigil', level: 60, gear: fixtureGear() }), /requires level/);
  assert.throws(() => calculateCharacter({ classId: 'ninja', level: 99, gear: [{ id: 'bow_17', upgrade: 0 }, { id: 'bow_15', upgrade: 0 }] }), /Two items/);
  assert.throws(() => calculateCharacter({ classId: 'warrior', level: 1, buffs: { perks: { hp: 6 } } }), /Vitality rank/);
  assert.throws(() => calculateCharacter({ classId: 'warrior', level: 1, buffs: { perks: { gold: 1 } } }), /doesn't change stats|isn't a guild perk/);
  assert.throws(() => calculateCharacter({ classId: 'warrior', level: 1, buffs: { glory: 11 } }), /Glory tier/);
});

test('character codes round-trip with gear, buffs and a name', () => {
  const result = calculateCharacter({ classId: 'sigil', level: 99, gear: fixtureGear(), points: { int: 100, sta: 20 },
    buffs: { glory: 3, perks: { hp: 5 } }, name: 'Kinu: the 2nd' });
  const code = characterCodeFor(result);
  assert.match(code, /^mvc1:sigil:l99:sta20:int100:glory3:perk-hp5:name-Kinu%3A%20the%202nd mv1:sword_15:/);
  assert.equal(code.split(' ').length, 8);
  assert.equal(characterCodeFor(calculateCharacter(decodeCharacter(code))), code);
  assert.equal(characterCodeFor(calculateCharacter({ classId: 'ninja', level: 5 })), 'mvc1:ninja:l5');
  for (const bad of ['mvc2:ninja:l5', 'mvc1:ninja:l5:x', 'mvc1:ninja:l5:name-%E0']) {
    assert.throws(() => decodeCharacter(bad), /not a valid character code/, bad);
  }
  assert.throws(() => decodeCharacter('mvc1:ninja'), /Level must be/);
});

test('points, buffs, gear and classes are read as people type them', () => {
  assert.deepEqual(parsePoints('STR 40, sta: 20\nINT 5'), { str: 40, sta: 20, int: 5 });
  assert.throws(() => parsePoints('strength 4'), /Couldn't read/);
  assert.deepEqual(parseBuffs('Glory 3, Vitality 5, lucky 2'), { glory: 3, perks: { hp: 5, luck: 2 } });
  assert.throws(() => parseBuffs('Fortune 2'), /Couldn't read/);
  assert.deepEqual(parseGear(''), []);
  assert.equal(parseGear('mv1:bow_17:q100:u4  mv1:helmet_15:q97:u5').length, 2);
  assert.equal(fixtureGear().length, 7);
  assert.equal(classIdFor('Archer'), 'ninja');
  assert.equal(classIdFor('dark sigil'), 'sigil');
  assert.throws(() => classIdFor('Paladin'), /Unknown class/);
  const text = sheetText(calculateCharacter({ classId: 'ninja', level: 1 }));
  assert.match(text, /^\*\*Archer\*\* · Level 1 · Gear score 0/);
  assert.match(text, /Max HP: \*\*140\*\*/);
  assert.match(text, /DEX · Bloodline: \*\*0\*\*/);
  assert.match(text, /Min Damage: \*\*14\*\*\nMax Damage: \*\*14\*\*/);
  assert.match(text, /Rank: –/);
  assert.doesNotMatch(text, /Attack interval|Critical Damage|Attack:/);
  assert.match(text, /Buffs: No buffs$/);
});
