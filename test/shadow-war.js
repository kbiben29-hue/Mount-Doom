// The Shadow AI's war planning: battle odds, marching, sieges and garrisons, then whole games.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, aiAgent } from '../js/game.js';
import { duel, shadowMove, shadowAttackScore, nazgulPlan, marching } from '../js/campaign.js';

const F = (r, e = 0, l = 0) => ({ r, e, l, bonus: 0 });
function board(armies) { // [[nation, type, region, count, inside]]
  const g = new Game({ seed: 1, agents: { FP: aiAgent, SH: aiAgent } });
  for (const u of g.units) { u.loc = 'reserve'; u.in = false; }
  for (const n of Object.values(g.nations)) { n.steps = 0; n.active = true; }
  for (const [nat, t, loc, n, inside = false] of armies)
    g.units.filter(u => u.nat === nat && u.t === t && u.loc === 'reserve').slice(0, n).forEach(u => { u.loc = loc; u.in = inside; });
  return g;
}

test('Battle odds favour bigger armies, walls and leaders', () => {
  assert.ok(duel(F(8), F(3), 'field') > 0);
  assert.ok(duel(F(3), F(8), 'field') < 0);
  assert.ok(duel(F(6), F(4), 'field') > duel(F(6), F(4), 'siege'));
  assert.ok(duel(F(6, 0, 5), F(4), 'siege') > duel(F(6), F(4), 'siege'));
});
test('An army marches into an undefended settlement', () => {
  const m = shadowMove(board([['isengard', 'r', 'fords-of-isen', 6]]));
  assert.equal(m.from, 'fords-of-isen'); assert.equal(m.to, 'helms-deep');
});
test('A besieging army stays put and is not lured into another fight', () => {
  const g = board([['isengard', 'r', 'helms-deep', 6], ['rohan', 'r', 'helms-deep', 4, true]]);
  assert.equal(shadowMove(g), null);
});
test('A hopeless siege assault is refused and a strong one is wanted', () => {
  const siege = { from: 'helms-deep', region: 'helms-deep', mode: 'siege' };
  assert.ok(shadowAttackScore(board([['isengard', 'r', 'helms-deep', 2], ['rohan', 'e', 'helms-deep', 5, true]]), siege) < 0);
  assert.ok(shadowAttackScore(board([['isengard', 'r', 'helms-deep', 8], ['rohan', 'r', 'helms-deep', 2, true]]), siege) > 0);
});
test('Nazgûl fly to a siege that lacks leaders', () => {
  const g = board([['isengard', 'r', 'helms-deep', 6], ['rohan', 'r', 'helms-deep', 3, true], ['sauron', 'n', 'barad-dur', 4]]);
  const p = nazgulPlan(g, null);
  assert.deepEqual([p.from, p.to, p.k], ['barad-dur', 'helms-deep', 4]);
});
test('A captured settlement keeps a garrison when enemies are close', () => {
  const g = board([['isengard', 'r', 'edoras', 4], ['rohan', 'r', 'folde', 2]]); g.ctrl.edoras = 'SH';
  const items = g.unitsAt('edoras', 'SH').map(u => ({ t: u.t, unit: u.id }));
  assert.equal(marching(g, items, 'edoras').length, 3);
});
test('The Shadow AI wins some games by conquest, with no AI errors', async () => {
  const real = console.error; let errors = 0; console.error = () => { errors++; };
  let conquest = 0;
  try {
    for (let seed = 1; seed <= 40; seed++) {
      const over = await new Game({ seed, agents: { FP: aiAgent, SH: aiAgent } }).run();
      if (over.winner === 'SH' && /^Military/.test(over.reason)) conquest++;
    }
  } finally { console.error = real; }
  assert.equal(errors, 0);
  assert.ok(conquest >= 4, `only ${conquest} of 40 won by conquest`);
});
