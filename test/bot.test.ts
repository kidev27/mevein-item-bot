import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  autocompleteItems, buildReply, cardButtonReply, helpReply, rawReply, resolveItem, searchReply, toBuild, viewReply,
} from '../src/bot/handlers.ts';
import { commands } from '../src/bot/commands.ts';
import { decodeBuild, encodeBuild } from '../src/share-code.ts';

const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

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
  assert.match(searchReply('wyrmstring'), /`bow_17` Abyssal Wyrmstring Bow/);
});

test('/item build returns a PNG card and a share code that /item view reproduces', async () => {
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

test('/item build accepts bonuses copied from the game', async () => {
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
  assert.equal(cardButtonReply('card:command', card.content), '/item view code:mv1:bow_17:q100:u6:jtopaz+4');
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

test('the slash command definition exposes build, raw, view, import, search, and help', () => {
  const [item] = commands;
  assert.equal(item.name, 'item');
  assert.deepEqual(item.options?.map(option => option.name), ['build', 'raw', 'view', 'import', 'search', 'help']);
  assert.match(helpReply(), /\*\*\/item raw\*\* item \[quality\]/);
});

test('/item is a server command, so cards are public to the channel', () => {
  assert.deepEqual(commands[0].integration_types, [0]);
  assert.deepEqual(commands[0].contexts, [0]);
});
