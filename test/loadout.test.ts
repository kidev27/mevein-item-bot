import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collageReply, importModal } from '../src/bot/handlers.ts';
import { commands } from '../src/bot/commands.ts';
import { readPaste } from '../src/character-code.ts';
import { maxViewItems, parseLoadout } from '../src/loadout.ts';
import { tooltipText } from '../src/present.ts';
import { calculateItem } from '../src/stats.ts';

// Shared with Mevein Toolkit: the export its Copy button made from real equipped gear, and those items' tooltips.
const read = (file: string) => readFileSync(new URL(`fixtures/${file}`, import.meta.url), 'utf8');
const example = read('loadout-v1.json');
const exampleV2 = read('loadout-v2.json');
const { _about: _note, ...companions } = JSON.parse(read('companion-tooltips.json')) as Record<string, string[]>;
const { _about, ...tooltips } = JSON.parse(read('equipped-tooltips.json')) as Record<string, string[]>;
const pngSignature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const withEquipment = (equipment: unknown) => JSON.stringify({ format: 'mevein-loadout', version: 1, equipment });

test('reads the Toolkit example export, in slot order', () => {
  const pieces = parseLoadout(example);
  assert.deepEqual(pieces.map(piece => piece.slot), ['weapon', 'helmet', 'armor', 'boots', 'ring', 'necklace', 'cape']);
  const shuffled = JSON.parse(example);
  shuffled.equipment.reverse();
  assert.deepEqual(parseLoadout(JSON.stringify(shuffled)).map(piece => piece.slot), pieces.map(piece => piece.slot));
});

test('cards from the example export match the game\'s tooltips line for line', () => {
  for (const piece of parseLoadout(example)) {
    const card = tooltipText(calculateItem(piece.build.id, piece.build));
    const game = tooltips[piece.slot].map(line => line.replace(/\s+/g, ' ').trim())
      .filter(line => line && !/^(LOCKED|Sells for)/.test(line));
    assert.deepEqual(card, game, piece.slot);
  }
});

test('keeps the bonus and jewel values the game showed', () => {
  const weapon = parseLoadout(example)[0].build;
  assert.deepEqual(weapon.bonuses?.map(bonus => bonus.value), [0.231, 30, 64, 29]);
  assert.deepEqual(weapon.jewels?.map(jewel => [jewel.id, jewel.plus, jewel.value]), [['sapphire', 4, 27], ['sapphire', 3, 22.5]]);
});

test('reads a version 2 export with the mount and pet', () => {
  const pieces = parseLoadout(exampleV2);
  assert.deepEqual(pieces.map(piece => piece.slot), ['weapon', 'helmet', 'armor', 'boots', 'ring', 'necklace', 'cape', 'mount', 'pet']);
  assert.deepEqual(pieces.slice(0, 7), parseLoadout(example));
});

test('reads the code list Copy makes, with or without the character code first', () => {
  const expected = parseLoadout(exampleV2);
  const codes = expected.map(piece => piece.code);
  // The slot comes from each item, so the order doesn't matter.
  assert.deepEqual(parseLoadout(codes.toReversed().join(' ')), expected);
  assert.deepEqual(parseLoadout(`mvc1:sigil:l83:int246:name-legend27 ${codes.join('  ')}\n`), expected);
});

test('mount and pet bonuses calculated from their rolls match the game\'s tooltips', () => {
  // The bonus value shown in game, e.g. "+14" from "✸ STA +14  53%", for each bonus line.
  const shown = (lines: string[]) => lines.filter(line => /^[\u2726\u2738]/.test(line))
    .map(line => line.match(/\+([\d.]+%?)\s+\d+%$/)![1]);
  for (const piece of parseLoadout(exampleV2).slice(7)) {
    const rolls = piece.build.bonuses!.map(bonus => ({ ...bonus, value: undefined }));
    const result = calculateItem(piece.build.id, { ...piece.build, bonuses: rolls });
    assert.deepEqual(result.bonuses.map(bonus => tooltipText({ ...result, bonuses: [bonus] })
      .find(line => line.startsWith('✦'))!.match(/\+([\d.]+%?)\s+\d+%$/)![1]), shown(companions[piece.slot]), piece.slot);
    assert.ok(tooltipText(result).includes(companions[piece.slot].find(line => line.startsWith('Bonuses'))!.replace(/\s+/g, ' ')), piece.slot);
  }
});

test('rejects anything that isn\'t a complete, valid export', () => {
  const rejects = (text: string, message: RegExp) => assert.throws(() => parseLoadout(text), message, text.slice(0, 60));
  rejects('my gear', /isn't a gear export/);
  rejects('mv1:bow_17:q100:u4 hello', /isn't a gear export/);
  rejects('mvc1:sigil:l83:int246', /holds no gear/);
  rejects('mv1:helmet_15:q97:u5 mv1:helmet_15:q99:u5', /Two items are in the Helmet slot/);
  rejects('{"format":"other","version":1,"equipment":[]}', /isn't a gear export/);
  rejects(JSON.stringify({ ...JSON.parse(example), version: 3 }), /version 3, and the bot reads versions 1 and 2/);
  rejects(withEquipment([]), /holds no gear/);
  rejects(withEquipment([{ slot: 'mount', code: 'mv1:mount_pony:u1' }]), /"mount" isn't a slot in this export version/);
  rejects(JSON.stringify({ ...JSON.parse(withEquipment([{ slot: 'pet', code: 'mv1:mount_pony:u1' }])), version: 2 }), /Pet: Mule isn't worn in that slot/);
  rejects(withEquipment([{ slot: 'helmet', code: 'mv1:helmet_15:q97:u5' }, { slot: 'helmet', code: 'mv1:helmet_15:q97:u5' }]), /Helmet slot appears twice/);
  rejects(withEquipment([{ slot: 'boots', code: 'mv1:helmet_15:q97:u5' }]), /Boots: Crimson Warhelm isn't worn in that slot/);
  rejects(withEquipment([{ slot: 'helmet', code: 'mv1:helmet_15:q97:u10' }]), /Helmet: Upgrade must be/);
  rejects(withEquipment([{ slot: 'helmet', code: 'mv1:nope' }]), /Helmet: Unknown wearable item/);
  rejects(withEquipment([{ slot: 'helmet' }]), /has no share code/);
  rejects(' '.repeat(4001), /too long/);
});

test('/viewgear opens a paste box and posts one collage with every share code', async () => {
  assert.ok(commands.some(command => command.name === 'viewgear'));
  // Discord refuses the whole dialog if any of these is too long.
  assert.ok(importModal.title.length <= 45);
  for (const input of importModal.components.flatMap(row => (row as unknown as { components: { label: string; placeholder?: string }[] }).components)) {
    assert.ok(input.label.length <= 45, `label: ${input.label.length}`);
    assert.ok((input.placeholder ?? '').length <= 100, `placeholder: ${input.placeholder?.length}`);
  }
  const reply = await collageReply(parseLoadout(example));
  assert.ok(reply.content.length <= 2000);
  assert.match(reply.content, /^\*\*Equipped gear\*\*\nWeapon: Crimson Dragon Blade \+7 · `mv1:sword_15:q100:u7:c5:/);
  assert.equal(reply.content.split('\n').length, 8);
  const withCompanions = await collageReply(parseLoadout(exampleV2));
  assert.ok(withCompanions.content.length <= 2000);
  assert.match(withCompanions.content, /\nMount: Fire Wolf \+5 · `mv1:mount_firewolf:u5:[^`]+`\nPet: Werewolf Pup · `mv1:pet_werewolf:/);
  const [file] = reply.files;
  assert.equal(file.name, 'equipped-gear.png');
  assert.deepEqual(file.attachment.subarray(0, 8), pngSignature);
});

test('Toolkit copies a playerstats command and plain codes for the viewgear dialog', () => {
  const command = commands.find(c => c.name === 'viewgear')!;
  // Its only option, player, is optional: /viewgear on its own still opens the paste dialog.
  assert.deepEqual(command.options?.map(o => [o.name, o.required ?? false]), [['player', false]]);
  const gear = 'mv1:sword_15:q93:u3 mv1:helmet_15:q92:u4';
  const sheet = 'mvc1:sigil:l83:name-River ' + gear;
  assert.deepEqual(parseLoadout(gear).map(piece => piece.code), gear.split(' '));
  assert.deepEqual(readPaste('/playerstats code:' + sheet), readPaste(sheet));
});

test('/viewgear can compare up to 25 items, several in one slot; /playerstats keeps one per slot', async () => {
  const helmets = 'mv1:helmet_15:q97:u5 mv1:helmet_15:q99:u7';
  assert.throws(() => parseLoadout(helmets), /Two items are in the Helmet slot/);
  const pieces = parseLoadout(`mv1:sword_15:q93:u3 ${helmets}`, { repeats: true });
  // Slot order, with a slot's items kept in pasted order.
  assert.deepEqual(pieces.map(piece => piece.code), ['mv1:sword_15:q93:u3', ...helmets.split(' ')]);
  const reply = await collageReply(pieces);
  assert.match(reply.content, /^\*\*Gear\*\*\nWeapon: /);

  const full = Array.from({ length: maxViewItems }, (_, i) => `mv1:helmet_15:q${75 + i}:u${i % 10}`).join(' ');
  const most = await collageReply(parseLoadout(full, { repeats: true }));
  assert.ok(most.content.length <= 2000);
  assert.deepEqual(most.files[0].attachment.subarray(0, 8), pngSignature);
  assert.throws(() => parseLoadout(`${full} mv1:sword_15:q93:u3`, { repeats: true }), /26 items; one image shows up to 25/);
});
