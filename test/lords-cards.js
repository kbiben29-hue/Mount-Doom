// Lords of Middle-earth: checks each added event card (js/lords-cards.js) on a set-up board. Usage: node test/lords-cards.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { Game, aiAgent, CARDS, REG } from '../js/game.js';
import { CARD_FX } from '../js/cards.js';
import { CARD_ART } from '../js/art.js';
import { NEW_CARDS, LORE, GATES, CAPTAIN, NO_GOING_BACK } from '../js/lords-cards.js';
import { GET_IT } from '../js/lords.js';
import { stateHash } from '../js/online.js';

/** A game whose questions are answered by kind: { kind: index | (q, g) => index }. Anything unexpected fails. */
function game(answers = {}, seed = 5) {
  const agent = (g, side, q) => { const a = answers[q.kind]; if (a === undefined) throw new Error(`Unexpected question: ${q.kind} — ${q.prompt}`); return typeof a === 'function' ? a(q, g) : a; };
  return new Game({ seed, lords: 2, agents: { FP: agent, SH: agent } });
}
const find = f => q => { const i = q.options.findIndex(f); assert.ok(i >= 0, `not offered: ${q.options.map(o => o.label)}`); return i; };
const label = t => find(o => o.label.includes(t)), region = r => find(o => o.region === r), all = q => q.items.map((_, i) => i);
const empty = g => { for (const u of g.units) { u.loc = 'reserve'; u.in = false; } };
const place = (g, nat, t, loc, n = 1, inside = false) => { const l = g.units.filter(u => u.nat === nat && u.t === t && u.loc === 'reserve').slice(0, n); assert.equal(l.length, n); for (const u of l) { u.loc = loc; u.in = inside; } return l; };
const put = (g, c, loc) => { g.chars[c].loc = loc; };
const die = (g, side, f) => { const d = { f, used: false }; g.dice[side].push(d); return d; };
const dice = (g, ...l) => { const real = g.die; g.die = function () { return l.length ? l.shift() : real.call(this); }; };
const play = async (g, side, id) => { g.hands[side] = [id, ...g.hands[side]]; assert.ok(CARD_FX[id].can(g, side)); await g.playCard(side, id, 'C'); };
const n = (g, r, side) => g.armyN(g.unitsAt(r, side)), acts = (g, side) => g.actionOptions(side).map(o => o.act);
const tile = (g, t) => { g.hunt.pool = [t]; };
const smeagolLeads = g => { put(g, 'smeagol', 'fel'); g.fel.guide = 'smeagol'; };
const SMEAGOL = { id: 'lords.smeagol.1', value: '0' };

test('the decks grow to 28 and 26 cards; older expansion games and the base game keep theirs', () => {
  const size = lords => { const g = new Game({ seed: 1, lords, agents: {} }); return ['FPc', 'FPs', 'SHc', 'SHs'].map(k => g.decks[k].length); };
  assert.deepEqual(size(2), [28, 26, 28, 26]); assert.deepEqual(size(1), [24, 24, 24, 24]); assert.deepEqual(size(0), [24, 24, 24, 24]);
  for (const id of ['FP', 'SH'].flatMap(s => ['character', 'strategy'].flatMap(d => NEW_CARDS[s][d]))) assert.ok(CARDS[id].text && CARD_ART[id] && CARD_FX[id], id);
});
test('You Know the Way There adds two Sméagol tiles', async () => {
  const g = game(); await play(g, 'FP', 'fp.lords.25'); assert.equal(g.hunt.pool.filter(g.isSmeagolTile).length, 4);
});
test('Safe Paths in the Dark heals and clears either Sméagol card', async () => {
  const g = game(); g.fel.corruption = 2; smeagolLeads(g); g.table.SH = [NO_GOING_BACK]; await play(g, 'FP', 'fp.lords.26'); assert.equal(g.fel.corruption, 1); assert.deepEqual(g.table.SH, []);
  g.table.SH = [GET_IT]; g.fel.corruption = 0; await play(g, 'FP', 'fp.lords.26'); assert.equal(g.fel.corruption, 0); assert.ok(!g.tableHas('SH', GET_IT) && !g.discards.SH.includes(GET_IT));
});
test('Wind from the West takes a card from the table, or else from the hand', async () => {
  const g = game({ wind: q => { assert.deepEqual(q.options.map(o => o.card), [LORE, GATES]); return 1; } }); g.table.SH = [LORE, GATES]; g.hands.SH = ['sh.character.05']; await play(g, 'FP', 'fp.lords.27'); assert.deepEqual(g.table.SH, [LORE]); assert.equal(g.hands.SH.length, 1);
  const h = game({ wind: 0 }); h.hands.SH = ['sh.character.05', 'sh.character.06']; h.trail = [1]; await play(h, 'FP', 'fp.lords.27'); assert.deepEqual(h.hands.SH, ['sh.character.06']); assert.equal(h.trail.length, 1);
});
test('Three Rings: first those out of play, then the Shadow’s', async () => {
  const g = game({ ringBack: q => { assert.deepEqual(q.options.map(o => o.ring), ['vilya', 'nenya']); return 1; } }); g.ringSet = { vilya: 'SH', nenya: 'SH', narya: 'gone' }; g.rings = { FP: 0, SH: 2 }; dice(g, 5, 2, 6);
  await play(g, 'FP', 'fp.lords.28'); assert.deepEqual(g.ringSet, { vilya: 'SH', nenya: 'FP', narya: 'FP' }); assert.deepEqual(g.rings, { FP: 2, SH: 1 });
});
test('Every Little Is a Gain recruits on the coast and draws', async () => {
  const g = game(); empty(g); g.hands.FP = []; await play(g, 'FP', 'fp.lords.s25'); assert.deepEqual(['pelargir', 'lossarnach', 'lamedon'].map(r => n(g, r, 'FP')), [1, 1, 1]); assert.equal(g.hands.FP.length, 1);
  const h = game({ coast: [2] }); empty(h); h.hands.FP = []; for (const u of h.reserve('gondor', 'r').slice(1)) u.loc = 'dead'; await play(h, 'FP', 'fp.lords.s25'); assert.deepEqual(['pelargir', 'lossarnach', 'lamedon'].map(r => n(h, r, 'FP')), [0, 0, 1]);
});
test('Rangers of the North strike, then muster next door', async () => {
  const g = game({ recType: label('Elite'), casualty: 0 }); empty(g); place(g, 'sauron', 'r', 'eagles-eyrie', 2); place(g, 'sauron', 'n', 'eagles-eyrie'); dice(g, 5, 6, 5);
  await play(g, 'FP', 'fp.lords.s26'); assert.equal(n(g, 'eagles-eyrie', 'SH'), 0); assert.equal(g.unitsAt('eagles-eyrie').filter(u => u.t === 'n').length, 1); // Nazgûl outlive it
  const to = REG['eagles-eyrie'].adj.find(r => REG[r].nation === 'north'); assert.deepEqual(g.unitsAt(to, 'FP').map(u => u.t).sort(), ['e', 'l']);
});
test('We Won’t Go Back: 2 Corruption for a card, until Sméagol goes', async () => {
  const g = game({ noGoingBack: label('Black') }); assert.ok(!CARD_FX[NO_GOING_BACK].can(g)); smeagolLeads(g); g.hands.SH = ['sh.character.24']; await play(g, 'SH', NO_GOING_BACK); assert.deepEqual(g.table.SH, [NO_GOING_BACK]);
  tile(g, SMEAGOL); await g.huntTile({ successes: 1, source: 'roll' }); assert.equal(g.fel.corruption, 2); assert.deepEqual(g.hands.SH, []); assert.ok(g.tableHas('SH', NO_GOING_BACK));
  const h = game({ noGoingBack: 1, guide: 0 }); smeagolLeads(h); h.table.SH = [NO_GOING_BACK]; h.hands.SH = []; tile(h, SMEAGOL); await h.huntTile({ successes: 1, source: 'roll' }); assert.equal(h.fel.corruption, 2); assert.deepEqual(h.table.SH, []);
  h.table.SH = [NO_GOING_BACK]; h.smeagolLeaves(); assert.deepEqual(h.table.SH, [GET_IT]);
});
test('The Lore of the Elven Rings changes one rolled die when a Keeper shows an Eye', async () => {
  const set = (answers, face) => { const g = game(answers); g.table.SH = [LORE]; g.allocated = 1; g.box.eyes = 3; g.rolledSpecial.FP = [{ k: 'vilya', face }]; die(g, 'SH', 'C'); return g; };
  const quiet = set({}, 'M'); await quiet.pickSpecial(); assert.equal(quiet.dice.SH[0].f, 'C');
  const g = set({ loreDie: label('Eye'), loreFace: label('Muster') }, 'Y*'); await g.pickSpecial(); assert.equal(g.box.eyes, 3); assert.deepEqual(g.dice.SH.map(d => d.f), ['C', 'AM']); assert.ok(g.tableHas('SH', LORE)); // 3 + Keeper's Eye − 1
  const h = set({ loreDie: label('Character'), loreFace: label('Eye') }, 'Y*'); await h.pickSpecial(); assert.equal(h.box.eyes, 5); assert.equal(h.dice.SH.length, 0);
  const own = set({ loreDie: label('Balrog'), loreFace: label('Muster') }, 'Y*'); own.rolledSpecial.SH = [{ k: 'balrog', face: 'Y*' }]; await own.pickSpecial(); assert.equal(own.usedSpecial.SH.face, 'M'); assert.deepEqual(own.dice.SH.at(-1), { f: 'M', used: false, sp: 'balrog', face: 'M' }); assert.equal(own.box.eyes, 4);
});
test('The Free Peoples can clear Lore and the Gates away', async () => {
  const g = game({ action: label('with an Elven Ring'), ringPick: label('Narya'), vilya: 0 }); g.table.SH = [LORE]; die(g, 'FP', 'M'); assert.ok(acts(g, 'FP').includes('rmLoreRing') && !acts(g, 'FP').includes('rmLore'));
  await g.takeAction('FP'); assert.deepEqual(g.table.SH, []); assert.equal(g.ringSet.narya, 'SH'); assert.deepEqual(g.rings, { FP: 2, SH: 1 }); assert.ok(g.ringUsed.FP); g.table.SH = [LORE]; die(g, 'FP', 'M'); assert.ok(!acts(g, 'FP').includes('rmLoreRing'));
  const h = game(); h.table.SH = [GATES]; die(h, 'FP', 'C'); assert.ok(acts(h, 'FP').includes('rmGates')); h.fel.guide = 'strider'; assert.ok(!acts(h, 'FP').includes('rmGates')); die(h, 'FP', 'W'); assert.ok(acts(h, 'FP').includes('rmGates')); await h.lordsRemove('rmGates'); assert.deepEqual(h.table.SH, []);
});
test('The Gates Are Closed: an extra tile at or through a Shadow Stronghold', async () => {
  const at = (from, to, progress, t, answers = {}) => { const g = game({ gates: 0, huntDamage: 0, ...answers }); g.table.SH = [GATES]; g.fel.loc = from; g.fel.progress = progress; g.hunt.pool = [t]; return g.declare(to).then(() => g); };
  const three = { id: 'x', value: '2', reveal: true }, eye = { id: 'y', value: 'eye', reveal: true };
  const g = await at('dagorlad', 'morannon', 1, three); assert.equal(g.fel.corruption, 2); assert.ok(!g.fel.revealed && !g.tableHas('SH', GATES));
  const e = await at('dagorlad', 'morannon', 1, eye); assert.equal(e.fel.corruption, 0); assert.ok(!e.tableHas('SH', GATES));
  const far = await at('rivendell', 'hollin', 3, three); assert.ok(far.tableHas('SH', GATES)); // a road that avoids Moria
  const seen = game({ gates: 0, huntDamage: 0, revealMove: region('moria'), revealRoute: region('moria') }); seen.table.SH = [GATES]; seen.fel.loc = 'hollin'; seen.fel.progress = 1; seen.hunt.pool = [{ id: 'a', value: '1' }, { id: 'b', value: '1' }]; await seen.reveal(); assert.equal(seen.fel.corruption, 2);
});
test('Captain of Despair: later Character dice join the Hunt', async () => {
  const g = game({ action: q => q.options.findIndex(o => o.act === 'card' && o.card === CAPTAIN), guide: 0 }); assert.ok(!CARD_FX[CAPTAIN].can(g)); put(g, 'witch-king', 'minas-morgul'); g.hands.SH = [CAPTAIN]; g.box.eyes = 1;
  die(g, 'SH', 'C'); await g.takeAction('SH'); assert.equal(g.box.eyes, 1); assert.ok(g.tableHas('SH', CAPTAIN));
  const skip = async f => { die(g, 'SH', f); g.agents.SH = (x, s, q) => q.options.findIndex(o => o.act === 'skip'); await g.takeAction('SH'); };
  await skip('C'); assert.equal(g.box.eyes, 2); await skip('M'); assert.equal(g.box.eyes, 2);
  g.killChar('witch-king'); assert.ok(!g.tableHas('SH', CAPTAIN));
  g.table.SH = [CAPTAIN]; put(g, 'witch-king', 'minas-morgul'); g.fel.loc = 'hollin'; g.fel.progress = 1; await g.declare('rivendell'); assert.ok(!g.tableHas('SH', CAPTAIN));
  g.table.SH = [CAPTAIN]; for (const c of g.fellowship()) g.chars[c].loc = 'dead'; await g.afterFellowshipChange(); assert.equal(g.fel.guide, 'gollum'); assert.ok(!g.tableHas('SH', CAPTAIN));
});
test('Shadow of Dol Guldur recruits by Nazgûl Leadership, then may march', async () => {
  const g = game({ guldur: label('Move'), armyUnits: all, armyDest: region('southern-mirkwood') }); empty(g); g.nations.sauron.steps = 0; assert.ok(!CARD_FX['sh.lords.s25'].can(g)); place(g, 'sauron', 'n', 'dol-guldur'); put(g, 'witch-king', 'dol-guldur');
  await play(g, 'SH', 'sh.lords.s25'); assert.equal(n(g, 'southern-mirkwood', 'SH'), 3);
  const h = game({ guldur: 0 }); empty(h); place(h, 'sauron', 'r', 'dol-guldur', 9); place(h, 'sauron', 'n', 'dol-guldur', 3); await play(h, 'SH', 'sh.lords.s25'); assert.equal(n(h, 'dol-guldur', 'SH'), 10);
});
test('Madness and Horror strikes near a Sauron Stronghold; Companions survive', async () => {
  const g = game({ casualty: 0, cardTarget: region('mount-gundabad') }); empty(g); g.nations.sauron.steps = 0; assert.ok(!CARD_FX['sh.lords.s26'].can(g)); place(g, 'north', 'r', 'eagles-eyrie'); place(g, 'north', 'l', 'eagles-eyrie'); put(g, 'legolas', 'eagles-eyrie'); dice(g, 5, 1, 2);
  await play(g, 'SH', 'sh.lords.s26'); assert.equal(g.unitsAt('eagles-eyrie').length, 0); assert.equal(g.chars.legolas.loc, 'eagles-eyrie'); assert.equal(n(g, 'mount-gundabad', 'SH'), 2);
  const h = game(); empty(h); h.nations.sauron.steps = 0; h.ctrl.moria = 'FP'; place(h, 'dwarves', 'r', 'moria', 1, true); place(h, 'sauron', 'r', 'moria', 1); dice(h, 6, 1, 1); await play(h, 'SH', 'sh.lords.s26'); assert.equal(n(h, 'moria', 'SH'), 3); assert.equal(h.ctrl.moria, 'SH');
});

// ---- combat ----
async function fight(answers, { fp, sh, attacker = 'SH', chars = [], cards, rolls = [], at = 'westemnet', from = 'fords-of-isen' }) {
  const g = game({ combatCard: q => { const i = q.options.findIndex(o => o.card && (o.card === cards.FP || o.card === cards.SH)); return Math.max(0, i); }, casualty: 0, sorcerer: 1, advance: 1, ...answers });
  empty(g); for (const k of Object.keys(g.nations)) { g.nations[k].steps = 0; g.nations[k].active = true; }
  const F = attacker === 'FP' ? from : at, S = attacker === 'FP' ? at : from;
  for (const [t, k] of Object.entries(fp)) place(g, 'rohan', t, F, k); for (const [t, k] of Object.entries(sh)) place(g, t === 'n' ? 'sauron' : 'isengard', t, S, k); for (const c of chars) put(g, c, S);
  g.hands = { FP: cards.FP ? [cards.FP] : [], SH: cards.SH ? [cards.SH] : [] }; dice(g, ...rolls);
  await g.battle({ side: attacker, from, at, mode: 'field', units: g.unitsAt(from), chars: g.charsAt(from) }); return { g, F, S };
}
test('Orderly Withdrawal cancels a hit and leaves the field', async () => {
  const base = { fp: { r: 2, l: 1 }, sh: { r: 2 }, cards: { FP: 'fp.lords.27' } };
  // The Shadow attack: 6 6 hits twice; the Free Peoples miss, re-roll once and miss.
  const a = await fight({ withdraw: 1, withdrawTo: 0 }, { ...base, rolls: [6, 6, 1, 1, 1] }); assert.equal(n(a.g, 'westemnet', 'FP'), 0); assert.equal(a.g.units.filter(u => u.nat === 'rohan' && u.t === 'r' && REG[u.loc]).length, 1);
  const b = await fight({ withdraw: 1 }, { ...base, attacker: 'FP', rolls: [1, 1, 6, 6, 1] }); assert.equal(n(b.g, b.F, 'FP'), 1); assert.equal(n(b.g, b.S, 'SH'), 2); // one round, no "attack again?"
  const c = await fight({ withdraw: 0, continue: 1 }, { ...base, fp: { r: 3, l: 1 }, attacker: 'FP', rolls: [1, 1, 1, 6, 6, 1] }); assert.equal(n(c.g, c.F, 'FP'), 1);
});
test('Fear of Their Masters: +2 for all the Leadership, and sixes hurt twice', async () => {
  // 3s hit with +2; no re-rolls for the Witch-king's army; the Free Peoples' single 6 counts twice.
  const { g, S } = await fight({ continue: 1 }, { fp: { r: 3 }, sh: { r: 3 }, chars: ['witch-king'], cards: { SH: 'sh.lords.25' }, rolls: [3, 3, 2, 6, 1, 1] });
  assert.equal(n(g, 'westemnet', 'FP'), 1); assert.equal(n(g, S, 'SH'), 1);
});
test('Servant of the Shadow: fewer dice for the Free Peoples, never none', async () => {
  let k = 0; const { g } = await fight({ continue: 1 }, { fp: { r: 2 }, sh: { r: 3 }, chars: ['witch-king'], cards: { SH: 'sh.lords.28' }, rolls: [1, 1, 1, 1] }); k = g._battle.rolls.FP.r.length; assert.equal(k, 1); assert.equal(g._battle.rolls.SH.rr.length, 0);
});

test('whole games replay exactly, and the computer uses the cards', async () => {
  const seen = new Set();
  for (let seed = 1; seed <= 14; seed++) {
    let asks = 0; const ai = (g, side, q) => { if (++asks > 6000) throw new Error(`seed ${seed}: stuck at ${q.kind}`); return aiAgent(g, side, q); };
    const g = new Game({ seed, lords: 2, agents: { FP: ai, SH: ai }, onEvent: (t, d) => { if (t === 'card' && d.id.includes('.lords.')) seen.add(d.id); } }); await g.run();
    const h = new Game({ seed, lords: 2, replay: g.log, agents: {} }); await h.run(); assert.equal(stateHash(h), stateHash(g)); assert.equal(h.over.winner, g.over.winner);
  }
  assert.ok(seen.size >= 9, [...seen].join());
});
