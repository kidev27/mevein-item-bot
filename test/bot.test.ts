import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  abyssalOf, autocompleteItems, buildItemReply, cardButtonReply, cardReply, helpReply, rawReply, resolveItem, toBuild, userMessage,
} from '../src/bot/handlers.ts';
import type { BuildInput } from '../src/bot/handlers.ts';
import { commands } from '../src/bot/commands.ts';
import { decodeBuild, encodeBuild } from '../src/share-code.ts';
import { characterFromEdit, editModal, playerStatsReply, sheetButtonReply, toCharacter } from '../src/bot/playerstats.ts';
import { readFileSync } from 'node:fs';

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
// /builditem with the default image format.
const buildReply = (input: BuildInput) => cardReply(toBuild(input));
const viewReply = (code: string) => cardReply(toBuild({ code }));

test('share codes round-trip and reject malformed or invalid builds', () => {
  assert.equal(encodeBuild({ id: 'bow_17', quality: 100, upgrade: 4 }), 'mv1:bow_17:q100:u4');
  assert.equal(encodeBuild({ id: 'bow_17', upgrade: 0 }), 'mv1:bow_17:q100:u0');
  assert.equal(encodeBuild({ id: 'pickaxe', upgrade: 6 }), 'mv1:pickaxe:u6');
  assert.equal(encodeBuild({ id: 'pet_cat', upgrade: 0 }), 'mv1:pet_cat');
  assert.deepEqual(decodeBuild(' MV1:bow_17:q98.5:u4 '), { id: 'bow_17', quality: 98.5, upgrade: 4, corruption: undefined, bonuses: [], jewels: [] });
  assert.equal(encodeBuild({ id: 'bow_15', quality: 100, upgrade: 0, corruption: 2 }), 'mv1:bow_15:q100:u0:c2');
  assert.deepEqual(decodeBuild('mv1:bow_15:q100:u0:c2'), { id: 'bow_15', quality: 100, upgrade: 0, corruption: 2, bonuses: [], jewels: [] });
  const bonusCode = 'mv1:rod_15:q100:u0:bwis@55:bmp@53=84';
  assert.equal(encodeBuild(decodeBuild(bonusCode)), bonusCode);
  const jewelCode = 'mv1:bow_17:q100:u6:jtopaz+4=27:jruby+0';
  assert.equal(encodeBuild(decodeBuild(jewelCode)), jewelCode);
  assert.deepEqual(decodeBuild('mv1:pet_cat'), { id: 'pet_cat', quality: undefined, upgrade: 0, corruption: undefined, bonuses: [], jewels: [] });
  for (const code of ['bow_17', 'mv2:bow_17:q100:u4', 'mv1:bow_17:x1', 'mv1:bow_17:u1:u2', 'mv1:bow_17:q']) {
    assert.throws(() => decodeBuild(code), /not a valid item share code/, code);
  }
  assert.throws(() => decodeBuild('mv1:bow_17:q100:u10'), /Upgrade must be/);
  assert.throws(() => decodeBuild('mv1:pet_cat:q90'), /no item quality/);
  assert.throws(() => decodeBuild('mv1:nope'), /Unknown wearable item/);
});

test('autocomplete and typed names resolve to catalog items', () => {
  assert.deepEqual(autocompleteItems('wyrmstring').map(choice => choice.value), ['bow_17']);
  assert.equal(autocompleteItems('').length, 25);
  assert.ok(autocompleteItems('').every(choice => choice.name.length <= 100));
  assert.equal(resolveItem('bow_17').id, 'bow_17');
  assert.equal(resolveItem('Abyssal Wyrmstring Bow').id, 'bow_17');
  assert.throws(() => resolveItem('abyssal'), /matches \d+ items/);
  assert.throws(() => resolveItem('zzzz'), /No wearable item/);
});

test('/builditem returns a PNG card and a share code that /builditem code: reproduces', async () => {
  const built = await buildReply({ item: 'bow_17', quality: 100, upgrade: 4 });
  assert.equal(built.content, 'Share code: `mv1:bow_17:q100:u4`');
  const raw = rawReply(toBuild({ item: 'bow_17', quality: 100, upgrade: 4 }));
  assert.match(raw, /\*\*Abyssal Wyrmstring Bow \+4\*\*/);
  assert.match(raw, /Legendary 100% · Abyssal tier · Requires level 75/);
  assert.match(raw, /Min Damage \+233\nMax Damage \+398\nAttack Speed \+12\.8%/);
  assert.match(raw, /`mv1:bow_17:q100:u4`$/);
  const [file] = built.files;
  assert.equal(file.name, 'bow_17.png');
  assert.deepEqual(file.attachment.subarray(0, 8), pngSignature);
  const viewed = await viewReply('mv1:bow_17:q100:u4');
  assert.equal(viewed.content, built.content);
  assert.deepEqual(viewed.files[0].attachment, file.attachment);
});

test('/builditem accepts bonuses copied from the game', async () => {
  const built = await buildReply({ item: 'rod_15', quality: 100, bonuses: 'WIS 55%, Max MP +84 53%' });
  assert.equal(built.content, 'Share code: `mv1:rod_15:q100:u0:bwis@55:bmp@53=84`');
  const raw = rawReply(toBuild({ item: 'rod_15', quality: 100, bonuses: 'WIS 55%, Max MP +84 53%' }));
  assert.match(raw, /✦ WIS \+13 55%\n✦ Max MP \+84 53%/);
  assert.match(raw, /Bonuses 2 \/ 4/);
  assert.equal((await viewReply('mv1:rod_15:q100:u0:bwis@55:bmp@53=84')).content, built.content);
});

test('card buttons privately return the share code or the stats text', async () => {
  const card = await buildReply({ item: 'bow_17', upgrade: 6, jewels: 'Topaz +4' });
  assert.deepEqual(card.components[0].components.map(button => [button.custom_id, button.label]),
    [['card:code', 'Share code'], ['card:command', 'Command'], ['card:raw', 'Stats as text']]);
  assert.equal(cardButtonReply('card:code', card.content), 'mv1:bow_17:q100:u6:jtopaz+4');
  assert.equal(cardButtonReply('card:command', card.content), '/builditem code:mv1:bow_17:q100:u6:jtopaz+4');
  assert.equal(cardButtonReply('card:raw', card.content), rawReply(decodeBuild('mv1:bow_17:q100:u6:jtopaz+4')));
  assert.throws(() => cardButtonReply('card:code', 'no code here'), /no share code/);
});

test('omitted options use defaults and every category renders', async () => {
  const defaults = await buildReply({ item: 'bow_17', quality: null, upgrade: null });
  assert.match(defaults.content, /`mv1:bow_17:q100:u0`/);
  for (const item of ['abyss_wings_17', 'pickaxe', 'fishing_rod', 'mount_pony', 'pet_cat', 'outfit_dress', 'wedding_ring']) {
    const reply = await buildReply({ item });
    assert.deepEqual(reply.files[0].attachment.subarray(0, 8), pngSignature, item);
  }
  assert.match(rawReply(toBuild({ item: 'pickaxe', upgrade: 6 })), /Mining Damage Per Hit \+16/);
});

test('a share code loads a build, and the other options change it', async () => {
  const code = 'mv1:rod_15:q100:u0:bwis@55:bmp@53=84';
  // A copied value belongs to the upgrade it was read at; another upgrade works it out from the roll.
  assert.equal((await buildReply({ code, upgrade: 5 })).content, 'Share code: `mv1:rod_15:q100:u5:bwis@55:bmp@53`');
  assert.equal((await buildReply({ code, quality: 90 })).content, 'Share code: `mv1:rod_15:q90:u0:bwis@55:bmp@53=84`');
  assert.equal((await buildReply({ code, bonuses: 'STA 60%' })).content, 'Share code: `mv1:rod_15:q100:u0:bsta@60`');
  // An item with a code shows the copied item as another one: quality, corruption, rolls and jewels carry over.
  const dropped = 'mv1:sword_15:q99:u9:c1:bint@64=16:bluck@66=6:bfind@62=0.041:bcrit@90=0.028:jjade+4:jsapphire+4';
  const abyssal = toBuild({ code: dropped, item: 'Abyssal Soulreaver', upgrade: 5 });
  assert.equal(encodeBuild(abyssal), 'mv1:sigilsword_17:q99:u5:c1:bint@64:bluck@66:bfind@62:bcrit@90:jjade+4:jsapphire+4');
  assert.match(rawReply(abyssal), /Min Damage \+237[\s\S]*INT \+46 64%[\s\S]*LUCK \+46 66%[\s\S]*Item Find \+39\.5% 62%[\s\S]*Critical Chance \+6\.5% 90%/);
  assert.throws(() => toBuild({}), /Give an item name/);
  // abyssal:True picks the item: the in-game copy of a dropped Red sword, simulated as an Abyssal +5.
  const copied = 'mv1:sword_15:q99:u0:c1:bint@64=16:bluck@66=16:bfind@62=0.041:bcrit@90=0.028';
  assert.match(rawReply(toBuild({ code: copied })), /Crimson Dragon Blade[\s\S]*Min Damage \+108[\s\S]*INT \+16 64%/);
  assert.equal(encodeBuild(toBuild({ code: copied, abyssal: true, upgrade: 5 })),
    'mv1:sigilsword_17:q99:u5:c1:bint@64:bluck@66:bfind@62:bcrit@90');
  assert.match(rawReply(toBuild({ code: copied, upgrade: 5 })), /Crimson Dragon Blade \+5/);
  assert.equal(abyssalOf('bow_15'), 'bow_17');
  assert.equal(abyssalOf('angel_wings_17'), 'abyss_wings_17');
  assert.equal(abyssalOf('bow_17'), 'bow_17');
  assert.throws(() => abyssalOf('armor_15'), /different Abyssal piece for each class[\s\S]*Abyssal Hexplate \(Dark Sigil\)/);
  assert.throws(() => abyssalOf('sword_16'), /Jade Wyrm Blade has no Abyssal version/);
  assert.throws(() => toBuild({ code: copied, abyssal: true, item: 'bow_17' }), /not both/);
});

test('format:Text posts the stats as public text instead of a card', async () => {
  const text = await buildItemReply({ item: 'bow_17', upgrade: 4, format: 'text' });
  assert.deepEqual(text, { content: rawReply(toBuild({ item: 'bow_17', upgrade: 4 })) });
  assert.ok('files' in await buildItemReply({ item: 'bow_17', upgrade: 4 }));
});

test('the commands are /builditem, /playerstats, /tierlist, /viewgear, /finditems, /bosses and /help, and help is built from them', () => {
  assert.deepEqual(commands.map(command => command.name), ['builditem', 'playerstats', 'tierlist', 'viewgear', 'finditems', 'bosses', 'help']);
  const overview = helpReply();
  assert.match(overview.content, /\*\*\/builditem\*\* · Post an item card/);
  const menu = overview.components[0].components[0];
  assert.equal(menu.custom_id, 'help:topic');
  assert.deepEqual(menu.options.map(option => option.value), ['builditem', 'playerstats', 'tierlist', 'viewgear', 'finditems', 'bosses', 'help']);
  assert.match(helpReply('playerstats').content, /`vitality` \(optional\): Guild Vitality perk rank \(\+2% Max HP a rank\)/);
  const builditem = helpReply('builditem');
  assert.match(builditem.content, /`code` \(optional\): Share code to load/);
  assert.match(builditem.content, /`format` \(optional\)/);
  assert.equal(builditem.components[0].components[0].options[0].default, true);
});

test('every command is a server command, so replies are public to the channel', () => {
  for (const command of commands) {
    assert.deepEqual(command.integration_types, [0], command.name);
    assert.deepEqual(command.contexts, [0], command.name);
  }
});

const gearExport = readFileSync(new URL('fixtures/loadout-v1.json', import.meta.url), 'utf8');

test('/playerstats posts a sheet with a character code that loads and changes', async () => {
  const sheet = await playerStatsReply({ class: 'sigil', level: 99, gear: gearExport, points: { int: 100, str: null }, perks: { hp: 5 } });
  assert.ok('files' in sheet);
  assert.deepEqual(sheet.files[0].attachment.subarray(0, 8), pngSignature);
  const code = sheet.content.match(/`(mvc1:[^`]+)`/)![1];
  assert.match(code, /^mvc1:sigil:l99:int100:perk-hp5 mv1:sword_15:/);
  assert.deepEqual(sheet.components[0].components.map(button => [button.custom_id, button.disabled]),
    [['sheet:code', false], ['sheet:gear', false], ['sheet:edit', false], ['sheet:text', false], ['sheet:tierlist', false]]);
  // A code keeps everything; options given on top change only what they name.
  const changed = toCharacter({ code, level: 90, points: { sta: 10 }, perks: { hp: 0 } });
  assert.deepEqual([changed.classId, changed.level, changed.points, changed.buffs?.perks, changed.gear?.length],
    ['sigil', 90, { int: 100, sta: 10 }, { hp: 0 }, 7]);
  assert.throws(() => toCharacter({ level: 5 }), /Give a `class` and `level`/);
  const text = await playerStatsReply({ class: 'Archer', level: 3, format: 'text' });
  assert.ok(!('files' in text));
  assert.match(text.content, /^\*\*Archer\*\* · Level 3/);
  assert.match(text.content, /Character code: `mvc1:ninja:l3`$/);
});

test('/playerstats takes whatever Toolkit Copy gave, in code or gear', () => {
  const codes = gearExport.match(/mv1:[^"]+/g)!.join(' ');
  const copied = `mvc1:sigil:l99:int100:glory2:perk-luck3:name-Kinu ${codes}`;
  const full = toCharacter({ code: copied });
  assert.equal(full.classId, 'sigil');
  assert.equal(full.name, 'Kinu');
  assert.deepEqual(full.points, { int: 100 });
  assert.equal(full.gear!.length, 7);
  assert.deepEqual(toCharacter({ gear: copied }), full);
  // Discord turns the Archer's `:ninja:` into an emoji as the text is sent.
  const archer = toCharacter({ code: `mvc1\u{1F977}l85:dex252:perk-luck3:name-Balls ${codes.replace('sword_15', 'bow_17')}` });
  assert.deepEqual([archer.classId, archer.level, archer.points, archer.name], ['ninja', 85, { dex: 252 }, 'Balls']);
  // A copy made with the Character window closed holds gear only.
  assert.throws(() => toCharacter({ code: codes }), /Give a `class` and `level`. Or open your Character window/);
  assert.equal(toCharacter({ code: codes, class: 'sigil', level: 99 }).gear!.length, 7);
});

test('sheet buttons answer privately, and Edit build round-trips through its box', async () => {
  const sheet = await playerStatsReply({ class: 'sigil', level: 99, gear: gearExport, glory: 2, perks: { luck: 3 }, name: 'Kinu' });
  const code = sheet.content.match(/`(mvc1:[^`]+)`/)![1];
  assert.deepEqual(await sheetButtonReply('sheet:code', sheet.content), { content: code });
  assert.match((await sheetButtonReply('sheet:text', sheet.content)).content, /^\*\*Kinu\*\* · Dark Sigil · Level 99/);
  const gear = await sheetButtonReply('sheet:gear', sheet.content);
  assert.ok('files' in gear && gear.files[0].name === 'equipped-gear.png');
  await assert.rejects(sheetButtonReply('sheet:code', 'no code'), /no character code/);

  const modal = editModal(sheet.content);
  const values = Object.fromEntries(modal.components.map(row => {
    const input = (row as { components: { custom_id: string; value?: string }[] }).components[0];
    return [input.custom_id, input.value ?? ''];
  }));
  assert.deepEqual([values.class, values.name, values.points, values.buffs], ['Dark Sigil 99', 'Kinu', '', 'Glory 2, Lucky 3']);
  assert.equal(values.gear.split(' ').length, 7);
  const edited = characterFromEdit({ ...values, points: 'INT 50', class: 'Dark Sigil level 98' });
  assert.deepEqual([edited.level, edited.points, edited.buffs], [98, { int: 50 }, { glory: 2, perks: { luck: 3 } }]);
  assert.throws(() => characterFromEdit({ ...values, class: 'Dark Sigil' }), /like "Dark Sigil 99"/);
  assert.throws(() => characterFromEdit({ ...values, class: 'Warrior 99' }), /can't wear/);
});

test('users see the bot\'s own error messages, never raw Discord or internal errors', () => {
  assert.equal(userMessage(new Error('Pick a player from the list.')), 'Pick a player from the list.');
  const quiet = console.error; console.error = () => {};
  try {
    class DiscordAPIError extends Error {}
    assert.equal(userMessage(new DiscordAPIError('Invalid Form Body data.components[0]...')), 'Something went wrong on our side. Try again in a moment.');
    assert.equal(userMessage(new TypeError('x is undefined'), 'Search failed.'), 'Search failed.');
    assert.equal(userMessage('nope'), 'Something went wrong on our side. Try again in a moment.');
  } finally { console.error = quiet; }
});
