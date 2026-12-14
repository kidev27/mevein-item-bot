import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildScores, combatStats, entryProblems, scoreRules, tierOf } from '../src/build-score.ts';
import { calculateCharacter } from '../src/character.ts';
import { parseGear } from '../src/character-code.ts';

// Balls, level 85 Archer, as in character.test.ts.
const archerGear = () => parseGear('mv1:bow_17:q100:u6:bdefense@95=128:bfind@56=0.414:bdex@93=60:bcrit@95=0.071:jtopaz+4=27:jtopaz+4=27 '
  + 'mv1:helmet_15:q99:u6:bstr@86=19:bdex@77=18:bsta@87=20:bmaxdmg@55=9:jtopaz+4=27:jonyx+3=12.5 '
  + 'mv1:armor_15:q99:u5:c3:bdex@91=36:bsta@95=37:bcrit@87=0.039:bmindmg@69=11 '
  + 'mv1:boots_15:q99:u4:c3:bsta@55=13:bmaxdmg@76=9:bdex@67=15:bcrit@78=0.019:jtopaz+3=22.5:jonyx+4=15 '
  + 'mv1:ring_15:q99:u8:bmaxdmg@66=10:bcrit@68=0.024:bdex@76=20:bdefense@65=46:jonyx+3=12.5:jtopaz+4=27 '
  + 'mv1:necklace_15:q100:u7:bdefense@98=51:bdex@93=22:bsta@93=22:bluck@81=21:jonyx+3=12.5:jtopaz+4=27 '
  + 'mv1:cape_15:q99:u5:c3:bdex@57=16:bmaxdmg@80=10:bsta@81=19:bfind@74=0.15:jtopaz+3=22.5 '
  + 'mv1:mount_clam:u6:bcrit@50=0.02:bhpreg@69=3.22:bfind@73=0.175:bwis@53=17 mv1:pet_cat:bmaxdmg@44=1:bluck@41=2:bmindmg@62=1:bwis@73=2');
const archer = (level = 85, gear = archerGear()) => calculateCharacter({ classId: 'ninja', level, gear, points: { dex: level * 3 - 3 },
  buffs: { perks: { damage: 5, defense: 5, luck: 3 } } });

test('combat stats count crits, attack speed and Defense', () => {
  const result = archer();
  const { stats } = result;
  const combat = combatStats(result);
  const burst = (stats.minDmg + stats.maxDmg) / 2 * (1 + Math.min(1, stats.crit) * (stats.critMult - 1));
  assert.equal(combat.burst, burst);
  assert.equal(combat.dps, burst / stats.attackInterval);
  assert.equal(combat.ehp, stats.maxHp * (60 + stats.defense) / 60);
  assert.equal(combat.find, 1 + stats.itemFind);
  const scores = buildScores(result);
  assert.deepEqual(Object.keys(scores), ['overall', 'dps', 'find']);
  assert.equal(scores.find, 100 * Math.log(1 + stats.itemFind));
  assert.ok(Math.abs(scores.overall - 100 * (0.3 * Math.log(combat.dps) + 0.2 * Math.log(burst) + 0.5 * Math.log(combat.ehp))) < 1e-9);
  // Weights come from the rules, so a changed rules file changes the score.
  assert.equal(buildScores(result, { ...scoreRules, scores: { hp: { ehp: 1 } } }).hp, 100 * Math.log(combat.ehp));
});

test('only level 75+ characters with every slot filled enter; Item Find has no cap unless the rules set one', () => {
  assert.deepEqual(entryProblems(archer()), []);
  assert.deepEqual(entryProblems(archer(74, [])).slice(0, 1), ['Reach level 75.']);
  const gear = archerGear().filter(build => build.id !== 'pet_cat');
  assert.deepEqual(entryProblems(archer(85, gear)), ['Fill every gear slot (missing: pet).']);
  assert.deepEqual(entryProblems(archer(), { ...scoreRules, entry: { ...scoreRules.entry, maxItemFind: 0.5 } }),
    ['Item Find must be under 50%.']);
});

test('tiers step down from the best score in the class', () => {
  const scores = [0, 48];
  assert.equal(tierOf(48, scores), 'SSS');
  assert.equal(tierOf(47.5, scores), 'SSS');
  assert.equal(tierOf(46.5, scores), 'SS');
  assert.equal(tierOf(48 - 16.5, scores), 'F');
  assert.equal(tierOf(48 - 17.5, scores), undefined);
  assert.equal(tierOf(10, [10]), 'SSS');
});
