import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Game } from '../js/game.js';

async function playHuntCard(id, rulesVersion) {
  const damageChoices = [];
  const g = new Game({
    seed: 1,
    rulesVersion,
    agents: {
      FP: (game, side, q) => {
        if (q.kind !== 'huntDamage') return 0;
        damageChoices.push(...q.options.map(o => o.v));
        return q.options.findIndex(o => o.v === 'guide');
      },
    },
  });
  g.fel.loc = 'dimrill-dale';
  g.hunt.pool = [{ id: 'test.damage', value: 3, reveal: false }];
  g.hands.SH = [id];
  await g.playCard('SH', id, 'C');
  return { corruption: g.fel.corruption, gandalf: g.chars['gandalf-grey'].loc, damageChoices };
}

test("Isildur's Bane applies all Hunt damage as Corruption in new games", async () => {
  const result = await playHuntCard('sh.character.06');
  assert.deepEqual(result, { corruption: 3, gandalf: 'fel', damageChoices: [] });
});

test("Isildur's Bane preserves the Companion choice in rules versions 1 and 2", async () => {
  for (const rulesVersion of [1, 2]) {
    const result = await playHuntCard('sh.character.06', rulesVersion);
    assert.deepEqual(result, { corruption: 0, gandalf: 'dead', damageChoices: ['ring', 'guide', 'random'] });
  }
});

test('Orc Patrol still allows a Companion casualty to reduce Hunt damage', async () => {
  const result = await playHuntCard('sh.character.05');
  assert.deepEqual(result, { corruption: 0, gandalf: 'dead', damageChoices: ['ring', 'guide', 'random'] });
});
