import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { calculateCharacter } from '../src/character.ts';
import { parseGear } from '../src/character-code.ts';
import { findItems, findItemCard, findPage } from '../src/bot/finditems.ts';
import { profileRows, sheetText } from '../src/character-present.ts';
import { rankClass, rankOf, TierStore } from '../src/tierlist.ts';
import { browseReply, decisionNotice, reviewAction, reviewedMessage, reviewMessage, tierListReply } from '../src/bot/tierlist.ts';

const archerGear = 'mv1:bow_17:q100:u6:bdefense@95=128:bfind@56=0.414:bdex@93=60:bcrit@95=0.071:jtopaz+4=27:jtopaz+4=27 '
  + 'mv1:helmet_15:q99:u6:bstr@86=19:bdex@77=18:bsta@87=20:bmaxdmg@55=9:jtopaz+4=27:jonyx+3=12.5 '
  + 'mv1:armor_15:q99:u5:c3:bdex@91=36:bsta@95=37:bcrit@87=0.039:bmindmg@69=11 '
  + 'mv1:boots_15:q99:u4:c3:bsta@55=13:bmaxdmg@76=9:bdex@67=15:bcrit@78=0.019:jtopaz+3=22.5:jonyx+4=15 '
  + 'mv1:ring_15:q99:u8:bmaxdmg@66=10:bcrit@68=0.024:bdex@76=20:bdefense@65=46:jonyx+3=12.5:jtopaz+4=27 '
  + 'mv1:necklace_15:q100:u7:bdefense@98=51:bdex@93=22:bsta@93=22:bluck@81=21:jonyx+3=12.5:jtopaz+4=27 '
  + 'mv1:cape_15:q99:u5:c3:bdex@57=16:bmaxdmg@80=10:bsta@81=19:bfind@74=0.15:jtopaz+3=22.5 '
  + 'mv1:mount_clam:u6:bcrit@50=0.02:bhpreg@69=3.22:bfind@73=0.175:bwis@53=17 mv1:pet_cat:bmaxdmg@44=1:bluck@41=2:bmindmg@62=1:bwis@73=2';
const archer = (name: string, dex: number) =>
  calculateCharacter({ classId: 'ninja', level: 85, name, gear: parseGear(archerGear), points: { dex } });
const tempFile = () => join(mkdtempSync(join(tmpdir(), 'tierlist-')), 'tierlist.json');
const store = (file = tempFile()) => new TierStore(file);
const reviewers = ['1'];

test('a submitted build waits for review and is ranked once approved', async () => {
  const file = tempFile();
  const tiers = store(file);
  const strong = tiers.submit(archer('Balls', 252), '10');
  assert.equal(strong.status, 'pending');
  assert.throws(() => tiers.submit(archer('Balls', 252), '10'), /already on the tier list or waiting/);
  assert.throws(() => tiers.submit(calculateCharacter({ classId: 'ninja', level: 70 }), '10'), /Reach level 75[\s\S]*Fill every gear slot/);
  // Pending builds aren't ranked.
  assert.deepEqual(rankClass(tiers.entries(), 'ninja', 'overall'), []);
  assert.match((await reviewMessage(strong)).content, /Waiting for review/);

  assert.throws(() => reviewAction(`tier:approve:${strong.id}`, '99', tiers, reviewers), /Only tier list reviewers/);
  reviewAction(`tier:approve:${strong.id}`, '1', tiers, reviewers);
  assert.throws(() => reviewAction(`tier:approve:${strong.id}`, '1', tiers, reviewers), /already approved/);
  const weak = tiers.submit(archer('Weak', 0), '20');
  reviewAction(`tier:approve:${weak.id}`, '1', tiers, reviewers);

  const ranked = rankClass(tiers.entries(), 'ninja', 'overall');
  assert.deepEqual(ranked.map(item => [item.entry.name, item.place, item.tier]), [['Balls', 1, 'SSS'], ['Weak', 2, undefined]]);
  assert.equal(rankOf(tiers.entries(), archer('Balls', 252)), 'SSS · #1 Overall');
  // The weak build is far below the best: it keeps its place but gets no tier.
  assert.equal(rankOf(tiers.entries(), archer('Weak', 0)), '#2 Overall');
  assert.equal(rankOf(tiers.entries(), archer('Other', 100)), undefined);
  assert.match(sheetText({ ...archer('Balls', 252), rank: 'SSS · #1 Overall' }), /Rank: \*\*SSS\*\* · #1 Overall/);
  // On the image the tier is a badge in its One X color; a build with no tier shows only its place.
  assert.deepEqual(profileRows({ ...archer('Balls', 252), rank: 'SSS · #1 Overall' }).at(-1),
    { label: 'Rank', value: '#1 Overall', badge: { text: 'SSS', color: '#ae0a87' } });
  assert.deepEqual(profileRows({ ...archer('Weak', 0), rank: '#2 Overall' }).at(-1), { label: 'Rank', value: '#2 Overall', accent: true });
  assert.match(decisionNotice(strong, 'approve', tiers), /level 85 Archer build \(Balls\) is verified and on the tier list: SSS · #1 Overall/);

  const reply = tierListReply({ class: 'ninja', list: 'dps' }, tiers);
  assert.doesNotMatch(reply.content, /<@/);
  assert.match(reply.content, /Tier list · DPS[\s\S]*\*\*SSS\*\* #1 Balls · Lv 85 · [\d,]+ DPS$/m);
  assert.deepEqual(reply.allowedMentions, { parse: [] });
  assert.match(tierListReply({ list: 'find' }, tiers).content, /__Archer__\n\*\*\w+\*\* #1 \w+ · Lv 85 · \+[\d.]+% Item Find/);
  assert.match(tierListReply({ class: 'sigil' }, store()).content, /No verified builds yet/);

  // One user can submit several characters of a class; each keeps its place.
  const friend = tiers.submit(archer('Daniel', 240), '10');
  reviewAction(`tier:approve:${friend.id}`, '1', tiers, reviewers);
  assert.deepEqual(rankClass(tiers.entries(), 'ninja', 'overall').map(item => item.entry.name), ['Balls', 'Daniel', 'Weak']);
  // A new approved build replaces the same character's earlier one; entries survive a restart.
  const better = tiers.submit(archer('Balls', 200), '10');
  reviewAction(`tier:approve:${better.id}`, '1', tiers, reviewers);
  assert.deepEqual(tiers.entries('approved').filter(entry => entry.userId === '10').map(entry => entry.name), ['Daniel', 'Balls']);
  const { entry } = reviewAction(`tier:remove:${weak.id}`, '1', tiers, reviewers);
  assert.deepEqual(reviewedMessage(entry, '1').components, []);
  assert.match(reviewedMessage(entry, '1').content, /Removed by <@1>/);
  assert.deepEqual(store(file).entries(), JSON.parse(JSON.stringify(tiers.entries())));
  assert.ok(JSON.parse(readFileSync(file, 'utf8')).entries.length);
});

test('a rejected build stays off the list and can be submitted again', () => {
  const tiers = store();
  const entry = tiers.submit(archer('Balls', 252), '10');
  reviewAction(`tier:reject:${entry.id}`, '1', tiers, reviewers);
  assert.deepEqual(rankClass(tiers.entries(), 'ninja', 'overall'), []);
  assert.equal(tiers.submit(archer('Balls', 252), '10').status, 'pending');
});

test('item search follows current approvals and preserves matching cards across restarts', async () => {
  const file = tempFile();
  const tiers = store(file);
  const first = tiers.submit(archer('First', 250), '10');
  const filters = { item: 'bow', slot: 'weapon', quality: 100, upgrade: 6, bonuses: 'DEX 60, Critical Chance 7.1%' };
  assert.equal(findItems(tiers, {}).size, 0);
  tiers.review(first.id, true, '1');
  assert.equal(findItems(store(file), filters).size, 1);
  assert.equal(findItems(tiers, { ...filters, bonuses: 'DEX 61' }).size, 0); // Excludes Topaz.
  assert.equal(findItems(tiers, { ...filters, upgrade: 7 }).size, 0);
  assert.equal(findItems(tiers, { ...filters, slot: 'boots' }).size, 0);
  assert.equal(findItems(tiers, { slot: 'helmet', quality: 100 }).size, 0);
  assert.throws(() => findItems(tiers, { bonuses: 'DEX 50%' }), /flat value/);
  const key = [...findItems(tiers, filters).keys()][0];
  const card = await findItemCard(tiers, key);
  assert.ok(card.content.includes(archerGear.split(' ')[0]));
  assert.equal(card.files[0].name, 'bow_17.png');
  const other = tiers.submit(archer('Other', 250), '20');
  tiers.review(other.id, true, '1');
  assert.equal(findItems(tiers, {}).size, 9);
  const updated = calculateCharacter({ classId: 'ninja', name: 'First', level: 85,
    gear: parseGear(archerGear.replace('bow_17:q100:u6', 'bow_17:q100:u7')) });
  const upgrade = { item: 'bow', upgrade: 7 };
  const pending = tiers.submit(updated, '10');
  assert.equal(findItems(tiers, upgrade).size, 0);
  tiers.review(pending.id, false, '1');
  assert.equal(findItems(tiers, upgrade).size, 0);
  tiers.review(tiers.submit(updated, '10').id, true, '1');
  assert.equal(findItems(tiers, upgrade).size, 1);
  assert.equal(findItems(tiers, {}).size, 10);
  tiers.remove(other.id);
  await assert.rejects(findItemCard(tiers, key), /no longer/);
  assert.equal(findItems(tiers, {}).size, 9);
});

test('private item pages retain filters and refresh when entries are removed', () => {
  const tiers = store();
  const entry = tiers.submit(archer('First', 250), '123456789');
  tiers.review(entry.id, true, '1');
  const first = findPage(tiers, 'test', 0, { bonuses: 'DEX' });
  assert.equal(first.components.length, 1);
  const all = findPage(tiers, 'all', 0, {});
  assert.match(all.content, /Page 1\/2/);
  assert.doesNotMatch(all.content, /123456789|First/);
  assert.match(findPage(tiers, 'all', 1).content, /Page 2\/2/);
  tiers.remove(entry.id);
  assert.deepEqual(findPage(tiers, 'all', 0).components, []);
});

test('tier list pages reach every rank and inspection follows the approved entry ID', async () => {
  const tiers = store();
  const entries = Array.from({ length: 27 }, (_, i) => {
    const entry = tiers.submit(archer('LongCharacterNameHere' + i, 252 - i), '987654321');
    return tiers.review(entry.id, true, '1');
  });
  const first = tierListReply({ class: 'ninja', list: 'dps' }, tiers);
  assert.match(first.content, /Page 1\/3/);
  const next = first.components[1].components[2].custom_id!;
  const second = await browseReply(next, undefined, tiers);
  assert.match(second.content, /DPS.*Page 2\/3[\s\S]*#11 /);
  const last = await browseReply(second.components[1].components[2].custom_id!, undefined, tiers);
  assert.match(last.content, /Page 3\/3[\s\S]*#27 /);
  assert.equal(last.components[1].components[2].disabled, true);
  for (const reply of [first, second, last]) {
    assert.ok(reply.content.length <= 2000);
    assert.doesNotMatch(reply.content, /987654321/);
  }
  const menu = last.components[0].components[0];
  assert.ok('options' in menu);
  const id = String(menu.options[0].value);
  const selected = await browseReply(menu.custom_id!, id, tiers);
  const [sheet, gear, back] = selected.components[0].components;
  const sheetReply = await browseReply(sheet.custom_id!, undefined, tiers);
  assert.ok('files' in sheetReply && sheetReply.files?.[0].name === 'character-sheet.png');
  assert.match(sheetReply.content, /DPS.*#21 /);
  const gearReply = await browseReply(gear.custom_id!, undefined, tiers);
  assert.ok('files' in gearReply && gearReply.files?.[0].name === 'equipped-gear.png');
  assert.equal((await browseReply(back.custom_id!, undefined, tiers)).content, last.content);
  const old = entries.find(entry => entry.id === id)!;
  const update = tiers.submit(archer(old.name!, 5), '987654321');
  assert.match((await browseReply(menu.custom_id!, update.id, tiers)).content, /Refresh/);
  tiers.review(update.id, true, '1');
  assert.match((await browseReply(sheet.custom_id!, undefined, tiers)).content, /Refresh/);
  tiers.remove(entries[0].id);
  assert.match((await browseReply(menu.custom_id!, entries[0].id, tiers)).content, /Refresh/);
});
