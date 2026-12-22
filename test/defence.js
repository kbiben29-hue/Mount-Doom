// The Free Peoples AI's defence: garrisons, retreats, sheltering, recruiting and retaking ground.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, aiAgent } from '../js/game.js';
import { defenceMove, defenceAttackScore, defenceMusterScore, retreatTo, takeShelter, garrisonPick, stillNeeded } from '../js/defence.js';

function board(armies, ctrl = {}) { // [[nation, type, region, count, inside]]
  const g = new Game({ seed: 1, agents: { FP: aiAgent, SH: aiAgent } });
  for (const u of g.units) { u.loc = 'reserve'; u.in = false; }
  for (const n of Object.values(g.nations)) { n.steps = 0; n.active = true; }
  Object.assign(g.ctrl, ctrl);
  for (const [nat, t, loc, n, inside = false] of armies)
    g.units.filter(u => u.nat === nat && u.t === t && u.loc === 'reserve').slice(0, n).forEach(u => { u.loc = loc; u.in = inside; });
  return g;
}
const battle = (g, from, at) => {
  const part = (side, region) => ({ side, region, inside: false, u: new Set(g.unitsAt(region, side).map(u => u.id)), c: new Set() });
  return { mode: 'field', from, at, A: part('SH', from), D: part('FP', at) };
};

test('A spare army reinforces a Stronghold the Shadow is marching on', () => {
  const g = board([['isengard', 'r', 'fords-of-isen', 6], ['rohan', 'r', 'helms-deep', 1], ['rohan', 'r', 'westemnet', 3]]);
  assert.ok(stillNeeded(g, 'helms-deep') > 0.5);
  const m = defenceMove(g);
  assert.deepEqual([m.from, m.to], ['westemnet', 'helms-deep']);
});
test('A threatened garrison does not walk out', () => {
  const m = defenceMove(board([['isengard', 'r', 'fords-of-isen', 5], ['rohan', 'r', 'helms-deep', 4]]));
  assert.ok(!m || m.from !== 'helms-deep');
});
test('Recruits go where the danger is', () => {
  const g = board([['isengard', 'r', 'fords-of-isen', 6], ['rohan', 'r', 'helms-deep', 2]]);
  const s = region => defenceMusterScore(g, { region, t: 'r' });
  assert.ok(s('helms-deep') > s('dol-amroth'));
});
test('A lost battle in the open ends in a retreat, an even one is fought', () => {
  const lost = board([['isengard', 'r', 'fords-of-isen', 8], ['rohan', 'r', 'westemnet', 2]]);
  assert.equal(retreatTo(lost, battle(lost, 'fords-of-isen', 'westemnet'), ['helms-deep']), 'helms-deep');
  const even = board([['isengard', 'r', 'fords-of-isen', 3], ['rohan', 'r', 'westemnet', 4]]);
  assert.equal(retreatTo(even, battle(even, 'fords-of-isen', 'westemnet'), ['helms-deep']), null);
});
test('Outnumbered defenders withdraw behind the walls; a far stronger army fights outside', () => {
  const weak = board([['isengard', 'r', 'fords-of-isen', 8], ['rohan', 'r', 'helms-deep', 3]]);
  assert.equal(takeShelter(weak, battle(weak, 'fords-of-isen', 'helms-deep')), true);
  const strong = board([['isengard', 'r', 'fords-of-isen', 1], ['rohan', 'r', 'helms-deep', 5]]);
  assert.equal(takeShelter(strong, battle(strong, 'fords-of-isen', 'helms-deep')), false);
});
test('A sortie needs good odds', () => {
  const sortie = { from: 'helms-deep', region: 'helms-deep', mode: 'sortie', inside: true };
  assert.ok(defenceAttackScore(board([['isengard', 'r', 'helms-deep', 1], ['rohan', 'r', 'helms-deep', 5, true]]), sortie) > 0);
  assert.ok(defenceAttackScore(board([['isengard', 'r', 'helms-deep', 8], ['rohan', 'r', 'helms-deep', 2, true]]), sortie) < 0);
});
test('An empty lost City is retaken', () => {
  const m = defenceMove(board([['rohan', 'r', 'folde', 4]], { edoras: 'SH' }));
  assert.deepEqual([m.from, m.to], ['folde', 'edoras']);
});
test('Units left as a garrison are Regulars, and a Leader marches', () => {
  const items = [{ t: 'e' }, { t: 'r' }, { t: 'r' }, { t: 'l' }];
  assert.deepEqual(garrisonPick(items, 2), [0, 3]);
  assert.deepEqual(garrisonPick(items, 0), [0, 1, 2, 3]);
});
