// Learn to Play: the hints for each side, and that a resumed or undone game shows the same ones.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, aiAgent } from '../js/game.js';
import { LearnGuide } from '../js/learn.js';

const HALT = new Error('halt');
const SEEDS = Array.from({ length: 40 }, (_, i) => i + 1);

/** Play until turn `until`, calling see(guide, g, q) at each of `side`'s questions. */
async function play(side, seed, see, { until = 3, replay = null, noHunt = false } = {}) {
  const guide = new LearnGuide([], side);
  const agent = mine => (g, s, q) => {
    if (g.turn >= until) throw HALT;
    if (mine) see(guide, g, q);
    if (noHunt && q.kind === 'huntAlloc') return 0;
    return aiAgent(g, s, q);
  };
  const g = new Game({ seed, replay, agents: { [side]: agent(true), [side === 'FP' ? 'SH' : 'FP']: agent(false) }, observe: (t, d, game) => guide.observe(t, d, game) });
  await g.run().catch(e => { if (e !== HALT) throw e; });
  return guide;
}

const pageHints = (guide, g, q) => {
  const at = guide.index;
  const all = guide.pages.map((_, i) => { guide.index = i; return guide.hint(g, q); });
  guide.index = at;
  return all;
};

for (const side of ['FP', 'SH']) test(`${side}: every page always has something to say`, async () => {
  const seen = new Set();
  for (const seed of SEEDS) await play(side, seed, (guide, g, q) => {
    guide.pages.forEach(p => seen.add(p));
    for (const h of pageHints(guide, g, q)) {
      assert.ok(h.title && h.text, JSON.stringify(h));
      assert.doesNotMatch(`${h.title} ${h.text} ${h.detail || ''}`, /undefined|NaN|null/);
      if (h.choice !== undefined) assert.ok(q.options[h.choice], `${q.kind} ${h.choice}`);
    }
  });
  for (const p of ['recover', 'fellowship', 'hunt', 'roll', 'actions', 'victory', 'firstHunt']) assert.ok(seen.has(p), p);
  assert.equal(seen.has('firstAction'), side === 'SH');
});

test('The Shadow is advised on its Hunt dice, on turn 1 only', async () => {
  for (const seed of SEEDS) await play('SH', seed, (guide, g, q) => {
    if (q.kind !== 'huntAlloc') return;
    if (g.turn === 1) { const h = guide.hint(g, q); assert.equal(guide.key, 'hunt'); assert.equal(q.options[h.choice].n, 1); assert.match(h.detail, /leaves 6/); }
    else for (const h of pageHints(guide, g, q)) assert.equal(h.choice, undefined);
  });
});

test('The Shadow gets one first-action suggestion, even while the first Hunt is on screen', async () => {
  let afterHunt = 0, straight = 0;
  for (const noHunt of [false, true]) for (const seed of SEEDS) {
    let first = true;
    await play('SH', seed, (guide, g, q) => {
      if (q.kind !== 'action') return;
      if (!first && guide.firstAction) return; // went back to the menu
      const h = guide.hint(g, q);
      if (first) {
        assert.ok(q.options[h.choice] && !['skip', 'pass', 'card', 'ring'].includes(q.options[h.choice].act), h.detail);
        assert.equal(guide.pages.at(-1), 'firstAction');
        if (guide.key === 'firstHunt') {
          afterHunt++;
          assert.match(h.detail, /Tap ›/);
          const next = pageHints(guide, g, q).at(-1);
          assert.equal(next.choice, h.choice); assert.ok(next.detail);
        } else { straight++; assert.equal(guide.key, 'firstAction'); assert.ok(h.detail); }
      } else for (const x of pageHints(guide, g, q)) assert.equal(x.choice, undefined);
      first = false;
    }, { noHunt });
  }
  assert.ok(afterHunt && straight, `${afterHunt} ${straight}`);
});

test('Hunt hints speak to the Shadow player as “you”', async () => {
  let rolls = 0;
  for (const seed of SEEDS) await play('SH', seed, (guide, g, q) => {
    const i = guide.pages.indexOf('firstHunt'); if (i < 0) return;
    const { text } = pageHints(guide, g, q)[i];
    assert.doesNotMatch(text, /The Shadow (played|used)|Shadow rolled/);
    if (/You rolled/.test(text)) rolls++;
  });
  assert.ok(rolls);
});

for (const side of ['FP', 'SH']) test(`${side}: replaying a saved game rebuilds the same hints`, async () => {
  for (const seed of SEEDS.slice(0, 10)) {
    const steps = [];
    await play(side, seed, (guide, g, q) => steps.push({ log: g.log.slice(), pages: [...guide.pages], hints: JSON.stringify(pageHints(guide, g, q)) }));
    for (const s of steps.filter((_, i) => i % 5 === 0)) {
      let checked = false;
      await play(side, seed, (guide, g, q) => {
        if (checked) return;
        checked = true;
        assert.deepEqual(guide.pages, s.pages);
        assert.equal(JSON.stringify(pageHints(guide, g, q)), s.hints);
      }, { replay: s.log });
      assert.ok(checked);
    }
  }
});
