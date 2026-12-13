import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collageReply, importModal } from '../src/bot/handlers.ts';
import { commands } from '../src/bot/commands.ts';
import { parseLoadout } from '../src/loadout.ts';
import { tooltipText } from '../src/present.ts';
import { calculateItem } from '../src/stats.ts';

// Shared with Mevein Toolkit: the export its Copy button made from real equipped gear, and those items' tooltips.
const read = (file: string) => readFileSync(new URL(`fixtures/${file}`, import.meta.url), 'utf8');
const example = read('loadout-v1.json');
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

test('rejects anything that isn\'t a complete, valid version 1 export', () => {
  const rejects = (text: string, message: RegExp) => assert.throws(() => parseLoadout(text), message, text.slice(0, 60));
  rejects('mv1:bow_17:q100:u4', /isn't a gear export/);
  rejects('{"format":"other","version":1,"equipment":[]}', /isn't a gear export/);
  rejects(JSON.stringify({ ...JSON.parse(example), version: 2 }), /version 2, and the bot reads version 1/);
  rejects(withEquipment([]), /holds no gear/);
  rejects(withEquipment([{ slot: 'mount', code: 'mv1:mount_pony:u1' }]), /"mount" isn't a gear slot/);
  rejects(withEquipment([{ slot: 'helmet', code: 'mv1:helmet_15:q97:u5' }, { slot: 'helmet', code: 'mv1:helmet_15:q97:u5' }]), /Helmet slot appears twice/);
  rejects(withEquipment([{ slot: 'boots', code: 'mv1:helmet_15:q97:u5' }]), /Boots: Crimson Warhelm isn't worn in that slot/);
  rejects(withEquipment([{ slot: 'helmet', code: 'mv1:helmet_15:q97:u10' }]), /Helmet: Upgrade must be/);
  rejects(withEquipment([{ slot: 'helmet', code: 'mv1:nope' }]), /Helmet: Unknown wearable item/);
  rejects(withEquipment([{ slot: 'helmet' }]), /has no share code/);
  rejects(' '.repeat(4001), /too long/);
});

test('/item import opens a paste box and posts one collage with every share code', async () => {
  const sub = commands[0].options!.find(option => option.name === 'import');
  assert.ok(sub);
  assert.equal(importModal.title.length <= 45, true);
  const reply = await collageReply(parseLoadout(example));
  assert.ok(reply.content.length <= 2000);
  assert.match(reply.content, /^\*\*Equipped gear\*\*\nWeapon: Crimson Dragon Blade \+7 · `mv1:sword_15:q100:u7:c5:/);
  assert.equal(reply.content.split('\n').length, 8);
  const [file] = reply.files;
  assert.equal(file.name, 'equipped-gear.png');
  assert.deepEqual(file.attachment.subarray(0, 8), pngSignature);
});
