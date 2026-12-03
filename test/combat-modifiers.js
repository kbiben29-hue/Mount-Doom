import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Game } from '../js/game.js';
import { CARDS } from '../js/engine.js';

async function round({
  rulesVersion, fpCard, shCard, dice, nazgul = 1, shadowNation = 'isengard',
  mode = 'field', gandalf = false, attacker = 'SH', extraShadowUnit = false,
}) {
  const agent = (g, side, q) => {
    if (q.kind === 'combatCard' || q.kind === 'relentless') return 1;
    if (q.kind === 'casualty' && extraShadowUnit && side === 'SH') {
      return q.options.findIndex(o => o.cost === 1 && !o.down);
    }
    return 0;
  };
  const g = new Game({ seed: 1, rulesVersion, agents: { FP: agent, SH: agent } });
  const region = mode === 'siege' ? 'helms-deep' : 'westemnet';
  const from = 'gap-of-rohan';
  g.fel.loc = region;
  const fp = { side: 'FP', region: attacker === 'FP' ? from : region, inside: mode === 'siege', u: new Set(), c: new Set() };
  const sh = { side: 'SH', region: attacker === 'SH' ? from : region, inside: false, u: new Set(), c: new Set() };
  const add = (p, nat, t) => {
    const unit = { id: g.units.length, loc: p.region, in: p.inside, nat, t };
    g.units.push(unit);
    p.u.add(unit.id);
  };
  add(fp, 'rohan', 'e');
  add(fp, 'rohan', 'l');
  add(sh, shadowNation, 'e');
  if (extraShadowUnit) add(sh, shadowNation, 'r');
  for (let i = 0; i < nazgul; i++) add(sh, 'sauron', 'n');
  if (gandalf) {
    fp.c.add('gandalf-grey');
    g.chars['gandalf-grey'].loc = fp.region;
  }
  g.hands = { FP: fpCard ? [fpCard] : [], SH: shCard ? [shCard] : [] };
  const plays = [];
  g.onEvent = (kind, data) => { if (kind === 'card') plays.push(data.id); };
  const queue = [...dice];
  g.die = () => {
    assert.ok(queue.length, 'unexpected die roll');
    return queue.shift();
  };
  const [A, D] = attacker === 'SH' ? [sh, fp] : [fp, sh];
  const B = { A, D, at: region, from, mode, round: 1 };
  await g.combatRound(B);
  assert.deepEqual(plays, (attacker === 'SH' ? [shCard, fpCard] : [fpCard, shCard]).filter(Boolean));
  assert.equal(queue.length, 0, 'all expected dice rolled');
  return B.rolls;
}

const combatOnly = [
  { fpCard: 'fp.character.08', gandalf: true, side: 'FP', plus: 1, reroll: 4 },
  { fpCard: 'fp.strategy.22', side: 'FP', plus: 1, reroll: 4 },
  { fpCard: 'fp.character.19', side: 'FP', plus: 2, reroll: 3 },
  { fpCard: 'fp.strategy.03', side: 'SH', plus: -1, reroll: 5 },
  { shCard: 'sh.character.05', nazgul: 3, side: 'SH', plus: 1, reroll: 4 },
  { shCard: 'sh.strategy.05', mode: 'siege', side: 'SH', plus: 1, reroll: 5 },
  { shCard: 'sh.strategy.04', extraShadowUnit: true, side: 'SH', plus: 1, reroll: 4 },
  { shCard: 'sh.strategy.07', shadowNation: 'southrons', side: 'SH', plus: 1, reroll: 4 },
];

for (const { side, plus, reroll, ...setup } of combatOnly) {
  const title = CARDS[setup.fpCard ?? setup.shCard].ct;
  test(`${title} modifies the Combat roll only in new games`, async () => {
    const combat = setup.gandalf ? [2, 2, 6] : [2, 2];
    const dice = [...combat, side === 'SH' ? reroll : 2, side === 'FP' ? reroll : 2];
    const current = (await round({ ...setup, dice }))[side];
    assert.equal(current.plus, plus);
    assert.equal(current.rrHits, plus < 0 ? 1 : 0);
    for (const rulesVersion of [1, 2]) {
      const legacy = (await round({ ...setup, dice, rulesVersion }))[side];
      assert.equal(legacy.plus, plus);
      assert.equal(legacy.rrHits, plus < 0 ? 0 : 1);
    }
  });
}

for (const [side, card] of [['FP', 'fp.character.01'], ['SH', 'sh.character.01']]) {
  test(`${CARDS[card].ct} adds +1 once to each roll`, async () => {
    const setup = side === 'FP' ? { fpCard: card } : { shCard: card };
    const dice = [2, 2, 3, 3];
    const rolls = await round({ ...setup, dice });
    assert.equal(rolls[side].plus, 1);
    assert.equal(rolls[side].rrHits, 0);
    const hits = await round({ ...setup, dice: [2, 2, 4, 4] });
    assert.equal(hits[side].rrHits, 1);
    for (const rulesVersion of [1, 2]) {
      assert.equal((await round({ ...setup, dice, rulesVersion }))[side].rrHits, 1);
    }
  });
}

for (const [shCard, bonus] of [['sh.strategy.01', 2], ['sh.strategy.22', 1]]) {
  test(`${CARDS[shCard].ct} still boosts both rolls for both armies`, async () => {
    for (const rulesVersion of [1, 2, undefined]) {
      const rolls = await round({ shCard, rulesVersion, dice: [2, 2, 5 - bonus, 5 - bonus] });
      for (const side of ['FP', 'SH']) {
        assert.equal(rolls[side].plus, bonus);
        assert.equal(rolls[side].rrHits, 1);
      }
    }
  });
}

test('Combat-only and re-roll bonuses combine with both-roll effects in their own phases', async () => {
  const rolls = await round({
    fpCard: 'fp.strategy.03', shCard: 'sh.character.07', nazgul: 2,
    dice: [5, 2, 4, 2],
  });
  assert.equal(rolls.SH.plus, -1);
  assert.equal(rolls.SH.hits, 1);
  assert.equal(rolls.SH.rrHits, 1);

  const both = await round({ fpCard: 'fp.strategy.03', shCard: 'sh.strategy.22', dice: [2, 2, 4, 4] });
  assert.equal(both.SH.plus, 0);
  assert.equal(both.SH.rrHits, 1);
});
