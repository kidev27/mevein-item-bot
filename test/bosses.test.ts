import test from 'node:test';
import assert from 'node:assert/strict';
import { bossesReply, fetchBosses, parseBosses, portraitPath, statusUrl } from '../src/bosses.ts';

// Shaped like https://mevein.com/status.json, trimmed to the parts /bosses reads.
const status = {
  up: true,
  worldBosses: [
    { name: 'Thunderhorn', level: 16, map: 'The Highlands', alive: false, in: 3222, at: '2026-12-16T06:14:18.032Z' },
    { name: 'Dunemaw', level: 26, map: 'The Great Desert', alive: false, in: 969, at: '2026-12-16T05:36:45.032Z' },
    { name: 'Nachtmor, the Carrion King', level: 101, map: 'Ravenmoor Graveyard', alive: true },
    { name: 'Blue Dragon', level: 120, map: 'Hidden', alive: false },
    { name: '', alive: true }, null, { name: 'No state' },
  ],
};

test('world bosses are read from the status, skipping entries that do not fit', () => {
  assert.deepEqual(parseBosses(status), [
    { name: 'Thunderhorn', level: 16, map: 'The Highlands', alive: false, spawnsAt: Date.parse('2026-12-16T06:14:18.032Z') },
    { name: 'Dunemaw', level: 26, map: 'The Great Desert', alive: false, spawnsAt: Date.parse('2026-12-16T05:36:45.032Z') },
    { name: 'Nachtmor, the Carrion King', level: 101, map: 'Ravenmoor Graveyard', alive: true },
    { name: 'Blue Dragon', level: 120, map: 'Hidden', alive: false },
  ]);
  assert.throws(() => parseBosses({ up: false }), /no world boss list/);
  assert.throws(() => parseBosses(null), /no world boss list/);
});

test('/bosses lists alive bosses first, then by spawn time, with live Discord countdowns', () => {
  const reply = bossesReply(parseBosses(status));
  assert.deepEqual(reply.embeds.map(embed => embed.title), ['Nachtmor, the Carrion King', 'Dunemaw', 'Thunderhorn', 'Blue Dragon']);
  assert.equal(reply.embeds[0].description, 'Level 101 · Ravenmoor Graveyard\n🟢 **Alive now**');
  const dunemaw = Math.round(Date.parse('2026-12-16T05:36:45.032Z') / 1000);
  assert.equal(reply.embeds[1].description, `Level 26 · The Great Desert\nSpawns <t:${dunemaw}:R> · <t:${dunemaw}:t>`);
  assert.match(reply.embeds[3].description, /Spawn time unknown$/);
  // Portraits come from `npm run icons`; each one shown is attached under the name its embed points to.
  for (const embed of reply.embeds) {
    const portrait = portraitPath(embed.title);
    if (!portrait) { assert.equal('thumbnail' in embed, false); continue; }
    assert.deepEqual(embed.thumbnail, { url: `attachment://${portrait.id}.png` });
    assert.ok(reply.files.some(file => file.name === `${portrait.id}.png`));
  }
  assert.deepEqual(bossesReply([]), { content: 'No world bosses are listed on mevein.com right now.', embeds: [], files: [] });
});

test('/bosses explains when mevein.com cannot be read', async () => {
  const asked: string[] = [];
  const ok = (async (url: string) => { asked.push(url); return new Response(JSON.stringify(status)); }) as typeof fetch;
  assert.equal((await fetchBosses(ok)).length, 4);
  assert.deepEqual(asked, [statusUrl]);
  await assert.rejects(fetchBosses((async () => { throw new TypeError('offline'); }) as typeof fetch), /Couldn't reach mevein.com/);
  await assert.rejects(fetchBosses((async () => new Response('', { status: 503 })) as typeof fetch), /answered 503/);
});
