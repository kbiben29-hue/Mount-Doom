// Undo: what may be taken back, and that replaying the shorter log lands exactly on the earlier question.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, aiAgent } from '../js/game.js';

const HALT = new Error('halt');
const state = g => JSON.stringify([g.turn, g.phase, g.units, g.chars, g.fel, g.ctrl, g.nations, g.hands, g.discards, g.table, g.decks, g.dice, g.box, g.hunt, g.rings, g.history]);
const luck = g => JSON.stringify([g.rolls, Object.values(g.decks).map(d => d.length)]);
const count = g => { const rng = g.rng; g.rolls = 0; g.rng = () => { g.rolls++; return rng(); }; return g; };

for (const [name, mine] of [['against the computer', ['FP']], ['in pass and play', ['FP', 'SH']]]) test(`Every offered undo ${name} goes back exactly, and never past luck`, async () => {
  let undos = 0, refused = 0;
  for (let seed = 1; seed <= 6; seed++) {
    const seen = []; // per answer: the board, luck and side when it was asked
    const jobs = [];
    const agent = async (g, side, q) => {
      seen[g.log.length] = { state: state(g), luck: luck(g), side, q: JSON.stringify(q) };
      if (mine.includes(side)) {
        const last = g.undoPoint(side, t => !mine.includes(t.side));
        const before = seen.slice(0, -1).findLast(x => mine.includes(x.side));
        if (last) { assert.equal(last.side, side); assert.equal(seen[last.n].luck, luck(g)); undos++; if (undos % 7 === 0) jobs.push([last.n, g.log.slice(0, last.n)]); }
        else if (before) { refused++; assert.ok(before.luck !== luck(g) || before.side !== side); }
      }
      return aiAgent(g, side, q);
    };
    const g = count(new Game({ seed, agents: { FP: agent, SH: agent } })); await g.run();
    for (const [n, log] of jobs) {
      const events = [], steps = [];
      const stop = (h, side, q) => { assert.deepEqual([events, steps], [['ask'], []]); /* no dice, cards or messages shown again */ assert.equal(h.log.length, n); assert.equal(state(h), seen[n].state); assert.equal(side, seen[n].side); assert.equal(JSON.stringify(q), seen[n].q); throw HALT; };
      const h = new Game({ seed, replay: log, quiet: true, onEvent: t => events.push(t), onTurnStep: s => { steps.push(s); }, agents: { FP: stop, SH: stop } });
      await assert.rejects(h.run(), e => e === HALT);
    }
  }
  assert.ok(undos > 100 && refused > 20, `${undos} ${refused}`);
});
