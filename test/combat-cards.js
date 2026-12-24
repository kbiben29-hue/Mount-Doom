// The AI's choice of combat cards: its odds match the real battle rules, and it plays what suits the battle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, aiAgent } from '../js/game.js';
import { CARDS, CH } from '../js/engine.js';
import { CFX } from '../js/battle.js';
import { cardGains, COMBAT } from '../js/combat.js';

const idOf = (side, ct) => Object.getOwnPropertyNames(CARDS).find(id => CARDS[id].side === side && CARDS[id].ct === ct);
/** A battle for Helm's Deep (siege), Edoras (city) or the Westemnet (field). fp/sh: { r, e, l or n, chars, hand }. */
function setup({ at = 'westemnet', mode = 'field', attacker = 'SH', fp, sh, seed = 1, agent = aiAgent, round = 2 }) {
  const g = new Game({ seed, agents: { FP: agent, SH: agent } });
  for (const u of g.units) { u.loc = 'reserve'; u.in = false; }
  const from = 'gap-of-rohan', part = (side, f) => {
    const p = { side, region: side === attacker ? from : at, inside: mode === 'siege' && side !== attacker, u: new Set(), c: new Set(f.chars || []) };
    const add = (nat, t, n = 0) => { for (let i = 0; i < n; i++) { const u = { id: g.units.length, nat, t, loc: p.region, in: p.inside }; g.units.push(u); p.u.add(u.id); } };
    const nat = side === 'FP' ? 'rohan' : f.nat || 'isengard';
    add(nat, 'r', f.r); add(nat, 'e', f.e); add(nat, 'l', f.l); add('sauron', 'n', f.n);
    for (let i = 0; i < 12; i++) g.units.push({ id: g.units.length, nat, t: 'r', loc: 'reserve', in: false });
    for (const c of p.c) { g.chars[c].loc = p.region; g.chars[c].in = p.inside; }
    p.m = { plus: 0, rrPlus: 0, max: 5, minus: 0, lfo: 0, noRR: false, words: null, conv: 0, addHits: 0, cancel: 0, card: null, preHits: 0, kill: [] };
    return p;
  };
  const F = part('FP', fp), S = part('SH', sh), [A, D] = attacker === 'SH' ? [S, F] : [F, S];
  g.hands = { FP: (fp.hand || []).map(c => idOf('FP', c)), SH: (sh.hand || []).map(c => idOf('SH', c)) };
  g.fel.loc = at;
  g._battle = { A, D, at, from, mode, round, rounds: 1 };
  return g;
}
const ask = (g, side) => {
  const B = g._battle, Pp = B.A.side === side ? B.A : B.D;
  const cards = g.hands[side].filter(id => CFX[CARDS[id].ct].can(g, B, Pp));
  const options = [{ label: 'No card', none: true }, ...cards.map(card => ({ card }))];
  const o = options[aiAgent(g, side, { kind: 'combatCard', options })];
  return o.card ? CARDS[o.card].ct : null;
};
const ARMIES = { fp: { r: 3, e: 2, l: 2, chars: ['aragorn', 'merry'] }, sh: { r: 4, e: 2, n: 2, chars: ['witch-king'] } };

test('The odds of every combat card agree with the battle rules', async () => {
  // Judge by hits alone (no stake, no characters lost), then compare with the same rounds really fought.
  const saved = { ...COMBAT }; Object.assign(COMBAT, { fpHit: 1, shHit: 1, stake: 0, prize: 0 });
  const hp = (g, p) => g.part(p).reduce((s, u) => s + (u.t === 'e' ? 2 : u.t === 'r' ? 1 : 0), 0);
  const N = 3000, off = [];
  // Left out: cards about cancelling, retreating or slaying characters, and those this battle doesn't allow.
  const skip = ['Onslaught', 'Servant of the Secret Fire', 'Scouts', 'Swarm of Bats', 'Daring Defiance', 'Fateful Strike', 'Black Breath', 'Blade of Westernesse', 'Heroic Death', 'Mûmakil', 'Devilry of Orthanc', 'Durin’s Bane', 'No combat effect', 'Fear of Their Masters'];
  const measure = async (side, ct, extra = {}) => {
    let sum = 0;
    for (let seed = 1; seed <= N; seed++) {
      const only = { fp: { ...ARMIES.fp, ...extra.fp, hand: side === 'FP' && ct ? [ct] : [] }, sh: { ...ARMIES.sh, ...extra.sh, hand: side === 'SH' && ct ? [ct] : [] } };
      const agent = (g, s, q) => (q.kind === 'combatCard' ? 1 : aiAgent(g, s, q));
      const g = setup({ ...extra, ...only, seed: seed * 7919, agent }), B = g._battle, me = B.A.side === side ? B.A : B.D, en = me === B.A ? B.D : B.A;
      const a = hp(g, me), b = hp(g, en);
      await g.combatRound(B);
      sum += b - hp(g, en) - (a - hp(g, me));
    }
    return sum / N;
  };
  try {
    const plain = { FP: await measure('FP', null) }; plain.SH = -plain.FP;
    for (const [side, ct] of new Set(Object.getOwnPropertyNames(CARDS).map(id => `${CARDS[id].side}|${CARDS[id].ct}`)).values().map(s => s.split('|'))) {
      if (skip.includes(ct)) continue;
      const real = await measure(side, ct) - plain[side], odds = cardGains(setup(ARMIES), side, [ct])[ct];
      if (Math.abs(real - odds) > 0.13) off.push(`${ct}: odds ${odds.toFixed(2)}, really ${real.toFixed(2)}`);
      if (process.env.SHOW) console.log(ct.padEnd(24), odds.toFixed(2), real.toFixed(2));
    }
    // Its double sixes could wipe out the army above, characters and all, so it gets a bigger one.
    const big = { sh: { ...ARMIES.sh, r: 9, e: 5 } }, fear = 'Fear of Their Masters', feared = await measure('SH', fear, big) + await measure('FP', null, big), fearOdds = cardGains(setup({ ...ARMIES, ...big }), 'SH', [fear])[fear];
    if (Math.abs(feared - fearOdds) > 0.13) off.push(`${fear}: odds ${fearOdds.toFixed(2)}, really ${feared.toFixed(2)}`);
    const siege = { at: 'helms-deep', mode: 'siege' }, base = -(await measure('FP', null, siege));
    for (const ct of ['Devilry of Orthanc', 'Deadly Strife']) {
      const real = await measure('SH', ct, siege) - base, odds = cardGains(setup({ ...ARMIES, ...siege }), 'SH', [ct])[ct];
      if (Math.abs(real - odds) > 0.13) off.push(`${ct} (siege): odds ${odds.toFixed(2)}, really ${real.toFixed(2)}`);
    }
  } finally { Object.assign(COMBAT, saved); }
  assert.deepEqual(off, []);
});
test('It plays the card that suits the battle', () => {
  // Against a big army Daylight takes away two dice; against a single unit it does nothing.
  const daylight = r => ask(setup({ fp: { r: 4, e: 1, hand: ['Daylight'] }, sh: { r } }), 'FP');
  assert.equal(daylight(6), 'Daylight'); assert.equal(daylight(1), null);
  // Great Host needs twice the enemy's numbers.
  const host = r => ask(setup({ fp: { r }, sh: { r: 6, hand: ['Great Host'] } }), 'SH');
  assert.equal(host(6), null); assert.equal(host(2), 'Great Host');
  // Nothing to silence, nobody to lead: these would be wasted.
  assert.equal(ask(setup({ fp: { r: 3 }, sh: { r: 4, n: 1, hand: ['Words of Power', 'Foul Stench'] } }), 'SH'), null);
  assert.equal(ask(setup({ fp: { r: 3, l: 0, chars: ['gandalf-white'], hand: ['Fateful Strike'] }, sh: { r: 4 } }), 'FP'), null);
});
test('Cards that cancel a card wait for one, and the AI does not use which card it is', () => {
  const g = setup({ fp: { r: 3, e: 1, chars: ['aragorn'], hand: ['Daring Defiance', 'Shield-wall'] }, sh: { r: 5, n: 2 } });
  assert.notEqual(ask(g, 'FP'), 'Daring Defiance');
  const seen = ['Great Host', 'Deadly Strife', 'Words of Power'].map(ct => { g._battle.A.m.card = idOf('SH', ct); return JSON.stringify(cardGains(g, 'FP', ['Daring Defiance', 'Shield-wall'])); });
  assert.equal(new Set(seen).size, 1);
});
test('Heroic Death gives up someone only when it helps', () => {
  const choice = (hits, fp) => {
    const g = setup({ fp, sh: { r: 5 } }); g._battle.rolls = { FP: { hits: 0 }, SH: { hits } };
    const l = g.part(g._battle.D).find(u => u.t === 'l');
    const options = [{ none: true }, ...(l ? [{ unit: l.id, n: 1 }] : []), ...(fp.chars || []).map(c => ({ char: c, n: g.level(c) }))];
    const o = options[aiAgent(g, 'FP', { kind: 'heroicDeath', options })];
    return o.none ? 'nobody' : o.char ? CH[o.char].title : 'leader';
  };
  assert.equal(choice(5, { r: 2, l: 1 }), 'nobody'); // the army is lost either way
  assert.equal(choice(3, { r: 3, l: 1 }), 'leader'); // one Leader saves the army
});
test('Amounts and targets are chosen for the battle', () => {
  const g = setup({ fp: { r: 5, chars: ['aragorn', 'merry'] }, sh: { r: 2, n: 1 } });
  const n = (kind, max) => aiAgent(g, 'SH', { kind, options: Array.from({ length: max + 1 }, (_, i) => ({ n: i })) });
  assert.equal(n('onslaught', 1), 0); // would throw away half of a small army
  assert.equal(aiAgent(g, 'SH', { kind: 'words', options: [{ char: 'merry' }, { char: 'aragorn' }] }), 1);
});
test('Orderly Withdrawal is for a battle going badly', () => {
  const leave = (fp, sh, hits, at) => { const g = setup({ at, fp, sh }); g._battle.rolls = { FP: { hits: 0 }, SH: { hits } }; const options = [{ v: false }, { v: true }]; return options[aiAgent(g, 'FP', { kind: 'withdraw', options })].v; };
  assert.equal(leave({ r: 3, l: 1 }, { r: 8, n: 2 }, 2), true); assert.equal(leave({ r: 5, e: 3, l: 1 }, { r: 1 }, 1, 'edoras'), false); // too good a position, at too good a place
});
