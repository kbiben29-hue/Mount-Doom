// Difficulty levels: Hard is the full AI, and the easier levels finish their games and judge less well.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, aiAgent, LEVELS, levelKey } from '../js/game.js';

async function play(seed, skill) {
  let asks = 0;
  const agent = (g, side, q) => { if (++asks > 6000) throw new Error('stuck'); return aiAgent(g, side, q); };
  const g = new Game({ seed, skill, agents: { FP: agent, SH: agent } });
  await g.run();
  return g;
}
test('Saves from before levels existed, and unknown levels, are Hard', async () => {
  for (const k of [undefined, null, 'nonsense', 'toString']) assert.equal(levelKey(k), 'hard');
  assert.deepEqual((await play(3, null)).log, (await play(3, { FP: 'hard', SH: 'hard' })).log);
});
test('Easier levels choose differently, and a saved log replays exactly', async () => {
  const hard = await play(5, null);
  for (const k of ['easy', 'normal']) {
    const g = await play(5, { SH: k });
    assert.notDeepEqual(g.log, hard.log);
    const again = new Game({ seed: 5, skill: { SH: k }, replay: g.log, agents: { FP: () => assert.fail('asked'), SH: () => assert.fail('asked') } });
    await again.run();
    assert.deepEqual([again.turn, again.over], [g.turn, g.over]);
  }
});
test('An army whose Nazgûl cannot cross the border leaves them behind instead of looping', async () => {
  for (const [seed, k] of [[62, 'easy'], [72, 'easy'], [78, 'easy'], [31, 'normal']]) assert.ok((await play(seed, { SH: k })).over);
  const g = new Game({ seed: 1, agents: { FP: aiAgent, SH: aiAgent } });
  for (const u of g.units) { u.loc = 'reserve'; u.in = false; }
  g.nations.isengard.steps = 0; g.nations.isengard.active = true;
  g.ctrl['helms-deep'] = 'SH';
  const take = (nat, t, n) => g.units.filter(u => u.nat === nat && u.t === t && u.loc === 'reserve').slice(0, n).map(u => { u.loc = 'helms-deep'; return u; });
  const items = [...take('isengard', 'r', 3), ...take('sauron', 'n', 1)].map(u => ({ unit: u.id, t: u.t, nat: u.nat }));
  assert.equal(g.armyDests('SH', 'helms-deep', items.map(i => g.units[i.unit])).length, 0);
  const picks = aiAgent(g, 'SH', { type: 'many', kind: 'armyUnits', items, min: 1, max: 4, region: 'helms-deep' });
  assert.ok(picks.length && g.armyDests('SH', 'helms-deep', picks.map(i => g.units[items[i].unit])).length);
});
test('Easy is much weaker than Hard on both sides', async () => {
  const wins = { FP: 0, SH: 0 };
  for (let seed = 1; seed <= 16; seed++) for (const side of ['FP', 'SH']) if ((await play(seed, { [side]: 'easy' })).over.winner === side) wins[side]++;
  assert.ok(wins.FP <= 7 && wins.SH <= 7, JSON.stringify(wins));
});
