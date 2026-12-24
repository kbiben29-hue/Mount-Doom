// Lords of Middle-earth: checks each rule of js/lords.js on a set-up board. Usage: node test/lords.js
import assert from 'node:assert/strict';
import { Game, aiAgent } from '../js/game.js';
import { SPECIAL_DICE, GET_IT } from '../js/lords.js';
import { stateHash } from '../js/online.js';

/** A game whose questions are answered by kind: { kind: answer index | (q, g) => index }. Anything unexpected fails. */
function game(answers = {}, seed = 5) {
  const agent = (g, side, q) => { const a = answers[q.kind]; if (a === undefined) throw new Error(`Unexpected question: ${q.kind} — ${q.prompt}`); return typeof a === 'function' ? a(q, g) : a; };
  return new Game({ seed, lords: 1, agents: { FP: agent, SH: agent } });
}
const put = (g, c, loc, inside = false) => { g.chars[c].loc = loc; g.chars[c].in = inside; };
const clear = (g, r) => { for (const u of g.units) if (u.loc === r) u.loc = 'reserve'; };
const place = (g, nat, t, loc, n = 1, inside = false) => g.units.filter(u => u.nat === nat && u.t === t && u.loc === 'reserve').slice(0, n).map(u => { u.loc = loc; u.in = inside; return u; });
const spare = (g, nat, t) => { for (const u of g.units) if (u.nat === nat && u.t === t && !['rivendell', 'lorien'].includes(u.loc)) { u.loc = 'reserve'; u.in = false; } };
const war = (g, ...n) => n.forEach(x => { g.nations[x].steps = 0; g.nations[x].active = true; });
const die = (g, side, f, more = {}) => { const d = { f, used: false, ...more }; g.dice[side].push(d); return d; };
const acts = (g, side) => g.actionOptions(side).map(o => o.act + (o.who ? ':' + o.who : o.t ? ':' + o.t : ''));
const label = t => q => { const i = q.options.findIndex(o => o.label.includes(t)); assert.ok(i >= 0, `${t} not in ${q.options.map(o => o.label)}`); return i; };
const region = r => q => { const i = q.options.findIndex(o => o.region === r); assert.ok(i >= 0, `${r} not offered`); return i; };
const next = (g, tile) => { const i = g.hunt.pool.findIndex(tile); assert.ok(i >= 0); const real = g.r; g.r = function () { g.r = real; return (i + 0.5) / g.hunt.pool.length; }; };
const tests = {
  'the base game has none of it': () => { const g = new Game({ seed: 1, agents: {} }); assert.equal(g.chars.elrond, undefined); assert.equal(g.hunt.pool.length, 16); assert.ok([...g.decks.SHc].includes('sh.character.17')); },
  'set-up: two Sméagol tiles and the new Balrog card': () => { const g = game(); assert.equal(g.hunt.pool.filter(g.isSmeagolTile).length, 2); assert.ok(g.decks.SHc.includes('sh.lords.17') && !g.decks.SHc.includes('sh.character.17')); assert.equal(g.decks.SHc.length, 24); },

  // ---- special dice ----
  'one special die is used, and Eyes must be taken': async () => {
    const g = game({ specialDie: q => { assert.deepEqual(q.options.map(o => o.special.k), ['vilya', 'nenya']); return 1; } });
    g.rolledSpecial.FP = [{ k: 'vilya', face: 'M' }, { k: 'nenya', face: 'E' }];
    await g.pickSpecial(); assert.deepEqual(g.dice.FP, [{ f: 'E', used: false, sp: 'nenya', face: 'E' }]);
    const h = game(); h.rolledSpecial.FP = [{ k: 'vilya', face: 'M' }, { k: 'nenya', face: 'Y*' }]; h.box.eyes = 2; h.allocated = 0;
    await h.pickSpecial(); assert.equal(h.box.eyes, 3); assert.equal(h.dice.FP.length, 0); assert.equal(h.usedSpecial.FP.k, 'nenya');
  },
  'whoever rolled more dice chooses first': async () => {
    for (const [sh, first] of [[5, 'SH'], [2, 'FP']]) {
      const seen = [], g = game(); g.agents = { FP: () => { seen.push('FP'); return 0; }, SH: () => { seen.push('SH'); return 0; } }; g.allocated = 0;
      for (let i = 0; i < 4; i++) die(g, 'FP', 'C'); for (let i = 0; i < sh; i++) die(g, 'SH', 'A');
      g.rolledSpecial = { FP: [{ k: 'vilya', face: 'M' }, { k: 'nenya', face: 'M' }], SH: [{ k: 'balrog', face: 'M' }, { k: 'gothmog', face: 'M' }] };
      await g.pickSpecial(); assert.equal(seen[0], first);
    }
  },
  'dice arrive the turn after, and leave with their owner or a marked result': () => {
    const g = game(); put(g, 'elrond', 'rivendell'); put(g, 'galadriel', 'lorien'); g.recoverSpecial(); assert.deepEqual(g.keptDice.FP, ['vilya', 'nenya']);
    g.usedSpecial.FP = { k: 'vilya', face: 'A*' }; g.recoverSpecial(); assert.deepEqual(g.keptDice.FP, ['vilya', 'nenya']); // no Gandalf the White
    put(g, 'gandalf-white', 'edoras'); g.usedSpecial.FP = { k: 'vilya', face: 'M' }; g.recoverSpecial(); assert.equal(g.keptDice.FP.length, 2);
    g.usedSpecial.FP = { k: 'vilya', face: 'A*' }; g.recoverSpecial(); assert.deepEqual(g.keptDice.FP, ['nenya']);
    g.killChar('galadriel'); g.recoverSpecial(); assert.deepEqual(g.keptDice.FP, []);
    put(g, 'gothmog', 'minas-morgul'); g.recoverSpecial(); assert.deepEqual(g.keptDice.SH, ['gothmog']);
    put(g, 'witch-king', 'minas-morgul'); g.recoverSpecial(); assert.deepEqual(g.keptDice.SH, []); assert.ok(g.inPlay('gothmog'));
  },
  'Card Draw only draws; an Elven Ring cannot turn a special die': () => {
    const g = game(); g.hands.FP = []; die(g, 'FP', 'D', { sp: 'vilya' });
    assert.deepEqual([...new Set(acts(g, 'FP'))], ['draw', 'pass', 'skip'].filter(a => a !== 'pass')); assert.deepEqual(g.ringTargets('FP'), []);
    die(g, 'FP', 'W'); assert.equal(g.payable('FP', 'D').length, 1);
  },

  // ---- Elrond and Galadriel ----
  'the Keepers come for a Muster die once Sauron or the Elves are At War': async () => {
    const g = game(); die(g, 'FP', 'M'); assert.ok(!acts(g, 'FP').includes('lord:elrond'));
    war(g, 'sauron'); assert.ok(acts(g, 'FP').includes('lord:elrond') && acts(g, 'FP').includes('lord:galadriel'));
    g.ctrl.lorien = 'SH'; assert.ok(!acts(g, 'FP').includes('lord:galadriel'));
    await g.enterLord('elrond'); assert.equal(g.chars.elrond.loc, 'rivendell'); assert.ok(!g.lordEntry('elrond'));
  },
  'they never leave, lead no marches, and fall with their Stronghold': async () => {
    const g = game({ armyUnits: q => { assert.ok(!q.items.some(i => i.char)); return [0]; }, attackUnits: q => { assert.ok(q.items.some(i => i.char === 'elrond')); return [0]; } });
    clear(g, 'rivendell'); spare(g, 'elves', 'e'); place(g, 'elves', 'e', 'rivendell', 2); put(g, 'elrond', 'rivendell');
    assert.ok(!g.movableCompanions().includes('elrond'));
    await g.pickArmy('FP', 'rivendell', 'go'); await g.pickArmy('FP', 'rivendell', 'fight', { kind: 'attackUnits' });
    assert.ok(g.hasLeaderFor('FP', 'rivendell')); assert.ok(!g.hasLeaderFor('FP', 'rivendell', false, true));
    clear(g, 'rivendell'); place(g, 'sauron', 'r', 'rivendell', 2); g.checkCapture('rivendell', 'SH'); assert.equal(g.chars.elrond.loc, 'dead');
  },
  'the Household of Elrond: Elven Elites lead beside him': () => {
    const g = game(), [e] = g.units.filter(u => u.nat === 'elves' && u.t === 'e'), r = g.units.find(u => u.nat === 'elves' && u.t === 'r');
    assert.equal(g.leadership([e, r], []), 0); assert.equal(g.leadership([e, r], ['elrond']), 3); assert.equal(g.level('elrond'), 0); assert.equal(g.combatLevel('elrond'), 3);
  },
  'Galadriel recruits in Lórien under siege': async () => {
    const g = game(); war(g, 'elves'); clear(g, 'lorien'); spare(g, 'elves', 'r'); spare(g, 'elves', 'l'); place(g, 'elves', 'r', 'lorien', 1, true); place(g, 'sauron', 'r', 'lorien', 3);
    const there = () => g.musterChoices('FP', null).filter(o => o.region === 'lorien').map(o => o.t);
    assert.deepEqual(there(), []); put(g, 'galadriel', 'lorien', true); assert.ok(there().includes('r'));
    await g.recruit('elves', 'r', 'lorien'); assert.equal(g.armyN(g.unitsAt('lorien', 'FP', true)), 2);
  },
  'Vilya keeps the die, out of the Hunt Box, and passes to the Shadow': async () => {
    const say = v => game({ action: label('Move the Fellowship'), vilya: q => q.options.findIndex(o => o.v === v) });
    for (const v of ['yes', 'no', 'mute']) {
      const g = say(v); g.turn = 1; put(g, 'elrond', 'rivendell'); const d = die(g, 'FP', 'C'); await g.takeAction('FP');
      assert.equal(d.used, v !== 'yes'); assert.equal(g.box.fp, v === 'yes' ? 0 : 1); assert.deepEqual(g.rings, v === 'yes' ? { FP: 2, SH: 1 } : { FP: 3, SH: 0 }); assert.equal(g.ringSet.vilya, v === 'yes' ? 'SH' : 'FP'); assert.equal(g.fel.progress, 1);
    }
    const w = game({ action: label('Move the Fellowship') }); w.turn = 1; put(w, 'elrond', 'rivendell'); die(w, 'FP', 'W'); await w.takeAction('FP'); // never a Will of the West
  },
  'Nenya removes an ordinary Eye for good': async () => {
    const g = game({ nenya: 0 }); put(g, 'galadriel', 'lorien'); g.fel.corruption = 0;
    g.hunt.pool = g.hunt.pool.filter(t => t.value === 'eye').slice(0, 1).concat({ id: 'x0', value: '0' }); next(g, t => t.value === 'eye');
    await g.huntTile({ successes: 2, source: 'roll' });
    assert.equal(g.fel.corruption, 0); assert.equal(g.hunt.removed.filter(t => t.value === 'eye').length, 1); assert.equal(g.hunt.eyesOut.length, 0); assert.equal(g.ringSet.nenya, 'SH');
  },
  'an ordinary use of a Ring names it': async () => {
    const g = game({ ringDie: 0, ringFace: 0, ringPick: label('Narya') }); die(g, 'FP', 'E'); await g.useRing('FP'); assert.equal(g.ringSet.narya, 'SH'); assert.deepEqual(g.rings, { FP: 2, SH: 1 });
    const h = game({ ringDie: 0, ringFace: 0 }); h.ringSet.narya = 'SH'; h.rings = { FP: 2, SH: 1 }; die(h, 'SH', 'E'); await h.useRing('SH'); assert.equal(h.ringSet.narya, 'gone');
  },

  // ---- the Balrog and Gothmog ----
  'the Balrog enters Moria, may bring a unit, and alarms Elves and Dwarves': async () => {
    const g = game({ balrogRecruit: label('Regular') }); const before = [g.nations.elves.steps, g.nations.dwarves.steps], n = g.armyN(g.unitsAt('moria', 'SH')); spare(g, 'sauron', 'r'); const m = g.armyN(g.unitsAt('moria', 'SH'));
    await g.enterLord('balrog'); assert.ok(n >= m); assert.equal(g.armyN(g.unitsAt('moria', 'SH')), m + 1); assert.deepEqual([g.nations.elves.steps, g.nations.dwarves.steps], before.map(x => x - 1)); assert.ok(!g.minionsEntered); assert.equal(g.level('balrog'), 0);
  },
  'awake he marches; asleep he stays': async () => {
    const g = game({ action: label('Wake'), armyUnits: q => q.items.map((_, i) => i), balrogDest: region('dimrill-dale') }); war(g, 'sauron'); place(g, 'sauron', 'r', 'moria', 2); put(g, 'balrog', 'moria');
    assert.ok(!g.movers().includes('balrog')); die(g, 'SH', 'B', { sp: 'balrog' }); assert.ok(!acts(g, 'SH').includes('balrogMove')); await g.takeAction('SH'); assert.ok(g.balrogAwake); assert.equal(g.level('balrog'), 2);
    assert.ok(g.movers().includes('balrog')); assert.ok(g.minionReach('balrog').includes('dimrill-dale') && !g.minionReach('balrog').includes('lorien'));
    die(g, 'SH', 'B', { sp: 'balrog' }); assert.ok(acts(g, 'SH').includes('balrogMove')); await g.balrogMove(); assert.equal(g.chars.balrog.loc, 'dimrill-dale');
  },
  'the Flame of Udûn adds 2 dice, up to 5': () => {
    const g = game(), us = place(g, 'sauron', 'r', 'moria', 2); put(g, 'balrog', 'moria');
    const side = { side: 'SH', region: 'moria', inside: false, u: new Set(us.map(u => u.id)), c: new Set(['balrog']), m: {} }; assert.equal(g.strength(side, {}), 4); side.c.clear(); assert.equal(g.strength(side, {}), 2);
  },
  'driving him back: Will of the West, or a Character die beside Gandalf': async () => {
    const g = game(); put(g, 'balrog', 'dimrill-dale'); g.balrogAwake = true; die(g, 'FP', 'C'); assert.ok(!acts(g, 'FP').includes('driveBack'));
    put(g, 'gandalf-grey', 'dimrill-dale'); assert.ok(acts(g, 'FP').includes('driveBack')); await g.lordsAction('FP', { act: 'driveBack' }); assert.equal(g.chars.balrog.loc, 'dead');
    const h = game(); put(h, 'balrog', 'moria'); h.balrogAwake = true; die(h, 'FP', 'W'); assert.ok(acts(h, 'FP').includes('driveBack')); await h.lordsAction('FP', { act: 'driveBack' }); assert.equal(h.chars.balrog.loc, 'moria'); assert.ok(!h.balrogAwake);
  },
  'Fire and Shadow: an Eye takes the Balrog and the Guide': async () => {
    const g = game({ guide: 0 }); put(g, 'balrog', 'moria'); g.fel.loc = 'moria'; next(g, t => t.value === 'eye'); await g.fireAndShadow();
    assert.equal(g.chars.balrog.loc, 'dead'); assert.equal(g.chars['gandalf-grey'].loc, 'dead'); assert.equal(g.fel.corruption, 0); assert.ok(!g.fel.revealed);
    const h = game(); put(h, 'balrog', 'moria'); for (const c of h.fellowship()) h.chars[c].loc = 'dead'; h.fel.guide = 'gollum'; next(h, t => t.value === 'eye'); await h.fireAndShadow(); assert.ok(h.inPlay('balrog'));
  },
  'a declared Fellowship goes round him if it can': () => {
    const g = game(); put(g, 'balrog', 'moria');
    assert.ok(g.declaredPastBalrog('hollin', 'moria', 3)); assert.ok(g.declaredPastBalrog('hollin', 'dimrill-dale', 2)); assert.ok(!g.declaredPastBalrog('hollin', 'dimrill-dale', 9)); assert.ok(!g.declaredPastBalrog('rivendell', 'hollin', 3)); assert.ok(g.declaredPastBalrog('moria', 'moria', 0));
  },
  'Gothmog comes before the Witch-king and flings troops into the fray': async () => {
    const g = game(); die(g, 'SH', 'M'); assert.ok(!acts(g, 'SH').includes('lord:gothmog')); war(g, 'sauron'); assert.ok(acts(g, 'SH').includes('lord:gothmog'));
    put(g, 'witch-king', 'barad-dur'); assert.ok(!g.lordEntry('gothmog')); g.chars['witch-king'].loc = 'out';
    await g.enterLord('gothmog'); if (!g.hasArmy('minas-morgul', 'SH')) place(g, 'sauron', 'r', 'minas-morgul', 1);
    const e = () => g.unitsAt('minas-morgul', 'SH').filter(u => u.t === 'e').length, n = g.armyN(g.unitsAt('minas-morgul', 'SH')), was = e();
    assert.ok(acts(g, 'SH').includes('fling:e')); await g.lordsAction('SH', { act: 'fling', t: 'e' }); assert.equal(e(), was + 1); assert.equal(g.armyN(g.unitsAt('minas-morgul', 'SH')), n);
    await g.lordsAction('SH', { act: 'fling', t: 'r' }); assert.equal(g.armyN(g.unitsAt('minas-morgul', 'SH')), n + 1);
  },

  // ---- Sméagol ----
  'his tile makes him the Guide with no damage, and leaves the game': async () => {
    const g = game(); next(g, g.isSmeagolTile); await g.huntTile({ successes: 3, source: 'roll' });
    assert.equal(g.fel.guide, 'smeagol'); assert.equal(g.fel.corruption, 0); assert.equal(g.hunt.pool.length, 17); assert.equal(g.level('smeagol'), 3); assert.deepEqual(g.guideCandidates(), ['smeagol']); assert.equal(g.fellowship().length, 8);
    next(g, g.isSmeagolTile); await g.huntTile({ successes: 3, source: 'roll' }); assert.equal(g.fel.corruption, 0); assert.equal(g.hunt.pool.length, 16);
  },
  'he can fall for the Ring-bearers, and We Shall Get It follows': async () => {
    const g = game({ huntDamage: label('Eliminate the Guide'), guide: 0 }); g.chars.smeagol.loc = 'fel'; g.fel.guide = 'smeagol'; await g.huntDamage(3);
    assert.equal(g.fel.corruption, 0); assert.ok(g.smeagolGone && g.tableHas('SH', GET_IT)); assert.notEqual(g.fel.guide, 'smeagol');
    next(g, g.isSmeagolTile); const n = g.hunt.pool.length; const t = g.drawTile(); assert.ok(!g.isSmeagolTile(t)); assert.ok(n - g.hunt.pool.length >= 2);
  },
  'he leaves when the Fellowship is declared in a Free Peoples Stronghold or City': async () => {
    const g = game({ guide: 0 }); g.chars.smeagol.loc = 'fel'; g.fel.guide = 'smeagol'; g.fel.loc = 'hollin'; g.fel.progress = 1; await g.declare('rivendell'); assert.ok(g.smeagolGone);
    const h = game(); h.chars.smeagol.loc = 'fel'; h.fel.guide = 'smeagol'; h.fel.progress = 1; await h.declare('hollin'); assert.equal(h.fel.guide, 'smeagol');
  },
  'separated, he goes nowhere': async () => {
    const g = game({ compDest: region('rivendell'), guide: 0 }); g.chars.smeagol.loc = 'fel'; g.fel.guide = 'smeagol'; await g.separateGroup(['smeagol', 'legolas'], 'rivendell', 2, {}); assert.equal(g.chars.smeagol.loc, 'removed'); assert.equal(g.chars.legolas.loc, 'rivendell');
  },
  'the last Companion? Then he is Gollum, without the card': async () => {
    const g = game(); for (const c of g.fellowship()) if (c !== 'boromir') g.chars[c].loc = 'dead'; g.chars.smeagol.loc = 'fel'; g.fel.guide = 'smeagol'; await g.companionCasualty('boromir');
    assert.equal(g.fel.guide, 'gollum'); assert.ok(!g.tableHas('SH', GET_IT));
  },
  'We Shall Get It swaps a tile, which goes back': async () => {
    const g = game({ getIt: 0, huntDamage: 0 }); for (const c of g.fellowship()) g.chars[c].loc = 'dead'; g.fel.guide = 'gollum'; g.table.SH.push(GET_IT); g.fel.revealed = true;
    g.hunt.pool = [{ id: 'a', value: '0' }, { id: 'b', value: '3' }]; next(g, t => t.id === 'a'); await g.huntTile({ successes: 1, source: 'roll' });
    assert.equal(g.fel.corruption, 3); assert.deepEqual(g.hunt.pool.map(t => t.id), ['a']); assert.ok(!g.tableHas('SH', GET_IT) && !g.discards.SH.includes(GET_IT));
  },

  'the computer never goes round in circles': async () => {
    for (const seed of [26, 92, 102, 162, 235]) { // games that once did, over A Balrog is Come!
      let n = 0; const ai = (g, side, q) => { if (++n > 6000) throw new Error(`seed ${seed}: stuck at ${q.kind}`); return aiAgent(g, side, q); };
      await new Game({ seed, lords: 1, agents: { FP: ai, SH: ai } }).run();
    }
  },
  'whole games replay exactly from their log': async () => {
    const seen = new Set();
    for (let seed = 1; seed <= 12; seed++) {
      const g = new Game({ seed, lords: 1, agents: { FP: aiAgent, SH: aiAgent } }); await g.run();
      const h = new Game({ seed, lords: 1, replay: g.log, agents: {} }); await h.run(); assert.equal(stateHash(h), stateHash(g)); assert.equal(h.over.winner, g.over.winner);
      for (const l of g.history) for (const k of ['Elrond enters', 'Galadriel enters', 'The Balrog enters', 'Gothmog enters', 'Balrog wakes', 'Sméagol joins', 'Vilya', 'Nenya', 'Fire and Shadow']) if (l.text.includes(k)) seen.add(k);
    }
    assert.ok(seen.size >= 8, [...seen].join()); assert.equal(Object.values(SPECIAL_DICE).every(d => d.faces.length === 6), true);
  },
};
let bad = 0;
for (const [name, run] of Object.entries(tests)) try { await run(); console.log('ok  ', name); } catch (e) { bad++; console.log('FAIL', name, '\n', e.stack.split('\n').slice(0, 6).join('\n')); }
console.log(bad ? `${bad} FAILED` : 'lords OK'); process.exit(bad ? 1 : 0);
