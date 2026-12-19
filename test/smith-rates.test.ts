import test from 'node:test';
import assert from 'node:assert/strict';
import { formatRates, parseAttempt, rates, wilson } from '../src/smith-rates.ts';

const at = '2026-12-18T00:00:00.000Z';

test('add arguments become a logged try', () => {
  assert.deepEqual(parseAttempt(['7', 'broke', '--charm', '--smith', 'spire'], at),
    { plus: 7, outcome: 'broke', charm: true, wisdom: false, smith: 'spire', at });
  assert.deepEqual(parseAttempt(['0', 'ok'], at), { plus: 0, outcome: 'ok', charm: false, wisdom: false, smith: 'town', at });
  assert.throws(() => parseAttempt(['9', 'ok']), /From \+/);
  assert.throws(() => parseAttempt(['3', 'maybe']), /Result/);
  assert.throws(() => parseAttempt(['3', 'ok', '--smith', 'hadrin']), /Smith/);
});

test('the Wilson range brackets the observed rate', () => {
  const [low, high] = wilson(50, 100);
  assert.ok(Math.abs(low - 0.4038) < 1e-3 && Math.abs(high - 0.5962) < 1e-3);
  assert.deepEqual(wilson(0, 0), [0, 1]);
  assert.equal(wilson(0, 10)[0], 0);
});

test('rates group tries by step and Blessing, and by smith when asked', () => {
  const tries = [
    parseAttempt(['3', 'ok'], at), parseAttempt(['3', 'fail'], at), parseAttempt(['3', 'ok', '--charm'], at),
    parseAttempt(['7', 'broke', '--smith', 'guild'], at),
  ];
  const rows = rates(tries);
  assert.deepEqual(rows.map(r => [r.plus, r.charm, r.tries, r.ok, r.broke]), [[3, false, 2, 1, 0], [3, true, 1, 1, 0], [7, false, 1, 0, 1]]);
  assert.equal(rates(tries, true).at(-1)?.smith, 'guild');
  assert.match(formatRates(rows), /\+3→\+4\s+no\s+2\s+1\s+50\.0%/);
});
