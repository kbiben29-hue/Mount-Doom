// Lords of Middle-earth (expansion, optional): the Keepers of the Elven Rings, the Balrog and Gothmog, and Sméagol.
// Rules and data adapted from the MIT-licensed wotr-server project. A game uses it when `Game({ lords: 1 })`; without that,
// nothing here runs. The other event cards are in js/lords-cards.js. Still to come: Gandalf's Narya, the other Witch-king and Mouth, the Council.
import { Game, REG, CH, CARDS, SIDENAME, FACE, rname, cname } from './engine.js';
import { CARD_FX } from './cards.js';

const P = Game.prototype;
const BACK = { label: '← Back', back: true };
const army = u => u.t === 'r' || u.t === 'e';

// ---------------- content ----------------
const person = (id, title, side, role, level, leadership, nationIcon) => { CH[id] = { id: `lords.character.${id}`, title, side, role, level, leadership, nationIcon, abilities: [] }; };
person('elrond', 'Elrond', 'FreePeoples', 'Companion', 0, 2, 'elves');
person('galadriel', 'Galadriel', 'FreePeoples', 'Companion', 0, 2, 'elves');
person('smeagol', 'Sméagol', 'FreePeoples', 'Companion', 0, 0, null);
person('balrog', 'The Balrog', 'Shadow', 'Minion', 0, 3, 'sauron');
person('gothmog', 'Gothmog', 'Shadow', 'Minion', 3, 1, 'sauron');
export const LORDS = ['elrond', 'galadriel', 'smeagol', 'balrog', 'gothmog'];
/** What each of them does, for the Nations drawer. */
export const LORDS_INFO = {
  elrond: 'Enters Rivendell for a Muster die once Sauron or the Elves are At War. Elven Elites with him also count as Leaders in battle. Adds the Vilya die. With his Ring, keep the Action die you just used.',
  galadriel: 'Enters Lórien for a Muster die once Sauron or the Elves are At War. You can recruit in Lórien even under siege. Adds the Nenya die. With her Ring, cancel an Eye Hunt tile for good and draw again.',
  smeagol: 'Joins as the Guide when his Hunt tile is drawn, with no Hunt damage. His Level matches the highest Companion in the Fellowship. He leaves if separated, lost, or if the Fellowship is declared in a Free Peoples City or Stronghold; the Shadow then gets We Shall Get It.',
  balrog: 'Enters Moria for a Muster die. Adds 2 to Combat Strength where he fights. If the Fellowship is seen passing his region, an extra Hunt tile is drawn, and an Eye takes both him and the Guide. Asleep until a Use Balrog die wakes him; driven back outside Moria, he falls.',
  gothmog: 'Enters Minas Morgul for a Muster die while Sauron is At War and before the Witch-king comes. With an army, a Muster die recruits a Sauron Regular there or upgrades one to an Elite. Adds his own die.',
};
// Hidden from loops over CARDS, because the AI weighs up the base game's cards that way.
const card = c => Object.defineProperty(CARDS, c.id, { value: c, enumerable: false });
card({
  id: 'sh.lords.17', title: 'A Balrog is Come!', side: 'SH', deck: 'character', type: 'C',
  text: 'Requires the Balrog in play. Wake him. If he is already awake, move him alone, or move or attack with an Army including him.',
  ct: 'Durin’s Bane', ctext: 'Requires the defending Army within 2 regions of Moria, or the Balrog in the battle. Before the Combat roll, make an extra attack with 3 dice, hitting on 4 or higher.', init: [2],
});
export const GET_IT = 'sh.lords.getit';
card({
  id: GET_IT, title: 'We Shall Get It', side: 'SH', deck: 'character', type: 'C', special: true,
  text: 'Came into play when Sméagol left. While Gollum is the Guide, the Shadow may discard this after a Hunt tile is drawn to draw another instead.', ct: 'No combat effect', ctext: '', init: ['–'],
});

// The special dice. * marks a result that costs the die for good if Gandalf the White (Free Peoples) or the Witch-king (Shadow) is in play.
export const SPECIAL_DICE = {
  vilya: { side: 'FP', who: 'elrond', name: 'Vilya', faces: ['A*', 'M', 'E', 'D', 'D', 'Y*'] },
  nenya: { side: 'FP', who: 'galadriel', name: 'Nenya', faces: ['C*', 'M', 'E', 'D', 'D', 'Y*'] },
  balrog: { side: 'SH', who: 'balrog', name: 'Balrog', faces: ['C*', 'B', 'B', 'M', 'D', 'Y*'] },
  gothmog: { side: 'SH', who: 'gothmog', name: 'Gothmog', faces: ['A*', 'A', 'M', 'M', 'D', 'Y*'] },
};
export const RING_NAME = { vilya: 'Vilya', nenya: 'Nenya', narya: 'Narya' };
const KEEPER = { vilya: 'elrond', nenya: 'galadriel' };
const HOME = { elrond: 'rivendell', galadriel: 'lorien' };
const isSmeagolTile = t => t.id.startsWith('lords.smeagol');

P.setupLords = function () {
  for (const c of LORDS) this.chars[c] = { loc: 'out', in: false };
  this.balrogAwake = false; this.smeagolGone = false; this.vilyaMute = 0;
  this.keptDice = { FP: [], SH: [] };                  // special dice to roll this turn
  this.rolledSpecial = { FP: [], SH: [] };             // their results: { k, face }
  this.usedSpecial = { FP: null, SH: null };           // the one each side is using
  this.lostDice = [];                                  // special dice out of the game
  this.ringSet = { vilya: 'FP', nenya: 'FP', narya: 'FP' }; // who holds each Ring: FP, SH or gone
  this.hunt.pool.push(...[1, 2].map(n => ({ id: `lords.smeagol.${n}`, value: '0', reveal: false, stop: false, name: 'Sméagol' })));
};
P.lordsState = function () { return [this.chars, this.balrogAwake, this.smeagolGone, this.ringSet, this.lostDice, this.hunt.pool.length]; };

// ---------------- special dice ----------------
P.recoverSpecial = function () {
  for (const [k, d] of Object.entries(SPECIAL_DICE)) {
    const u = this.usedSpecial[d.side], foe = d.side === 'FP' ? 'gandalf-white' : 'witch-king';
    const gone = this.chars[d.who].loc === 'dead' || (u && u.k === k && u.face.endsWith('*') && this.inPlay(foe)) || (k === 'gothmog' && this.inPlay('witch-king'));
    if (gone && !this.lostDice.includes(k)) { if (this.keptDice[d.side].includes(k)) this.msg(`The ${d.name} die leaves the game.`, d.side); this.lostDice.push(k); }
  }
  for (const s of ['FP', 'SH']) {
    this.keptDice[s] = Object.keys(SPECIAL_DICE).filter(k => SPECIAL_DICE[k].side === s && this.inPlay(SPECIAL_DICE[k].who) && !this.lostDice.includes(k));
    this.rolledSpecial[s] = []; this.usedSpecial[s] = null;
  }
};
P.rollSpecial = function () {
  for (const s of ['FP', 'SH']) {
    this.rolledSpecial[s] = this.keptDice[s].map(k => ({ k, face: SPECIAL_DICE[k].faces[this.die() - 1] }));
    if (this.rolledSpecial[s].length) this.msg(`${s === 'FP' ? 'Keepers' : 'Lesser Minions'} roll: ${this.rolledSpecial[s].map(specialLabel).join(', ')}.`, s);
  }
};
export const specialLabel = d => `${SPECIAL_DICE[d.k].name}: ${FACE[d.face[0]]}`;
/** Each side uses just one of its special dice, and an Eye must be taken. Whoever rolled more dice chooses first. */
P.pickSpecial = async function () {
  const n = { FP: this.dice.FP.length + this.rolledSpecial.FP.length, SH: this.dice.SH.length + this.box.eyes - this.allocated + this.rolledSpecial.SH.length };
  const eyes = this.box.eyes - this.allocated; // ordinary Eyes rolled
  for (const s of n.SH > n.FP ? ['SH', 'FP'] : ['FP', 'SH']) {
    const eyes = this.rolledSpecial[s].filter(d => d.face[0] === 'Y'), l = eyes.length ? eyes : this.rolledSpecial[s];
    const o = await this.choose(s, 'specialDie', eyes.length ? 'You rolled more than one Eye: use which die?' : 'Use which special die this turn?', l.map(d => ({ label: specialLabel(d), special: d })));
    if (!o) continue;
    const { k, face } = this.usedSpecial[s] = o.special;
    if (face[0] === 'Y') { this.box.eyes++; this.msg(`${SPECIAL_DICE[k].name} shows an Eye: it joins the Hunt.`, 'SH'); this.emit('hunt'); }
    else { this.dice[s].push({ f: face[0], used: false, sp: k, face }); if (l.length > 1) this.msg(`${SIDENAME[s]} use ${specialLabel(o.special)}.`, s); }
    this.emit('dice');
  }
  if (this.lords >= 2) await this.offerLore(eyes);
};

// ---------------- the Elven Rings ----------------
const held = (g, side) => Object.keys(g.ringSet).filter(r => g.ringSet[r] === side);
/** An ordinary use of a Ring: the Free Peoples say which one, and it passes on. */
P.passRing = async function (side) {
  const l = held(this, side), o = side === 'FP' ? await this.choose('FP', 'ringPick', 'Give the Shadow which Ring?', l.map(r => ({ label: `${RING_NAME[r]}${KEEPER[r] && this.inPlay(KEEPER[r]) ? ` (${cname(KEEPER[r])}’s power goes with it)` : ''}`, ring: r }))) : { ring: l[0] };
  if (o) this.ringSet[o.ring] = side === 'FP' ? 'SH' : 'gone';
};
P.keeperRing = function (r) { return !!this.lords && this.ringSet[r] === 'FP' && this.inPlay(KEEPER[r]); };
P.useKeeperRing = function (r) { this.ringSet[r] = 'SH'; this.rings.FP--; this.rings.SH++; this.msg(`${cname(KEEPER[r])} uses ${RING_NAME[r]}. The Shadow now holds it.`, 'FP'); };
/** Vilya: keep the die just used. */
P.offerVilya = async function (d, act) {
  if (!this.keeperRing('vilya') || !d.used || d.paid === 'W' || act === 'skip' || this.vilyaMute === this.turn) return;
  const o = await this.choose('FP', 'vilya', `Use Vilya to keep the ${FACE[d.f]} die you just used?`, [{ label: 'No', v: 'no' }, { label: 'Not this turn (stop asking)', v: 'mute' }, { label: 'Use Vilya, keep the die', v: 'yes' }], { confirm: true, face: d.f });
  if (o.v === 'mute') this.vilyaMute = this.turn;
  if (o.v !== 'yes') return;
  this.useKeeperRing('vilya'); d.used = false;
  if (act === 'moveFel' && this._boxed) this.box.fp--; // the die doesn't go to the Hunt Box
  this.emit('dice'); this.emit('hunt');
};
/** Nenya: cancel an ordinary Eye tile for good. Returns the tile to use. */
P.offerNenya = async function (t, harmless = false) {
  while (t && t.value === 'eye' && !t.id.startsWith('special') && this.keeperRing('nenya') && await this.yesno('FP', 'nenya', harmless ? 'This Eye does nothing. Use Nenya anyway, to remove it from the game and draw another tile?' : 'Use Nenya to remove this Eye from the game and draw another tile?', harmless ? { harmless } : {})) {
    this.useKeeperRing('nenya'); this.hunt.removed.push(t);
    t = this.drawTile(); if (t) this.showTile(t);
  }
  return t;
};
P.showTile = function (t) { this.msg(`New Hunt tile: ${t.name || t.value}${t.reveal ? ' (Reveal)' : ''}.`, 'SH'); this.emit('tile', { tile: t }); };

// ---------------- who is where ----------------
/** Characters who can fight where they are but never leave. */
P.bound = function (c) { return c === 'elrond' || c === 'galadriel' || (c === 'balrog' && !this.balrogAwake); };
/** Level for Combat card effects. */
P.combatLevel = function (c) { return c === 'elrond' || c === 'galadriel' ? 3 : this.level(c); };
P.lordsLevel = function (c) {
  if (c === 'balrog') return this.balrogAwake ? 2 : 0;
  if (c === 'smeagol') return Math.max(0, ...this.fellowship().filter(x => x !== 'smeagol').map(x => this.level(x)));
  return CH[c].level;
};
/** Regions a Minion on foot can reach: past enemy armies, but not into Strongholds the Free Peoples hold, nor in or out of a besieged one of his own. */
P.minionReach = function (c) {
  const r = this.chars[c].loc; if (this.chars[c].in) return [];
  const shut = y => (this.isStronghold(y) && this.ctrl[y] === 'FP' && this.siegeDefender(y) !== 'FP') || this.siegeDefender(y) === 'SH';
  const seen = { [r]: 0 }, q = [r], n = this.level(c);
  while (q.length) { const x = q.shift(); if (seen[x] < n) for (const y of REG[x].adj) if (seen[y] === undefined && !shut(y)) { seen[y] = seen[x] + 1; q.push(y); } }
  return Object.keys(seen).filter(x => x !== r);
};

// ---------------- entering ----------------
P.lordEntry = function (c) {
  if (this.chars[c].loc !== 'out') return false;
  if (HOME[c]) return (this.atWar('sauron') || this.atWar('elves')) && this.ctrl[HOME[c]] === 'FP';
  if (c === 'balrog') return true;
  return c === 'gothmog' && this.atWar('sauron') && this.ctrl['minas-morgul'] === 'SH' && !this.inPlay('witch-king');
};
P.enterLord = async function (c) {
  const r = HOME[c] || (c === 'balrog' ? 'moria' : 'minas-morgul'), side = HOME[c] ? 'FP' : 'SH';
  this.chars[c].loc = r; this.chars[c].in = this.siegeDefender(r) === side;
  this.msg(`${cname(c)} enters play in ${rname(r)}!`, side); this.emit('units');
  if (c !== 'balrog') return;
  if (this.ctrl.moria === 'SH' && !this.chars[c].in) {
    const o = await this.choose('SH', 'balrogRecruit', 'Recruit a Sauron unit in Moria with him?', [['e', 'Elite'], ['r', 'Regular']].filter(([t]) => this.reserve('sauron', t).length).map(([t, n]) => ({ label: `Recruit a ${n}`, t })).concat([{ label: 'No', none: true }]));
    if (o.t) { await this.recruit('sauron', o.t, 'moria'); await this.stacking('moria', 'SH'); }
  }
  for (const n of ['elves', 'dwarves']) this.advance(n, 'companion');
};

// ---------------- actions ----------------
P.gandalfNear = function () { return ['gandalf-grey', 'gandalf-white'].some(c => this.chars[c].loc === this.chars.balrog.loc); };
P.balrogMoves = function () { const c = this.chars.balrog, us = REG[c.loc] && !c.in ? this.unitsAt(c.loc, 'SH', false).filter(army) : []; return us.length ? this.armyDests('SH', c.loc, us) : []; };
P.balrogAttacks = function () { const c = this.chars.balrog; return this.attackSources('SH', false).filter(s => s.r === c.loc && s.inside === c.in); };
P.lordsOptions = function (side) {
  const o = [], add = (label, act, need, extra = {}) => { if (this.payable(side, need).length) o.push({ label, act, need, ...extra }); };
  const shows = f => this.dice[side].some(d => !d.used && d.f === f);
  if (shows('D')) for (const deck of ['character', 'strategy']) if (this.decks[this.deckKey(side, deck)].length) add(`Draw a ${deck === 'character' ? 'Character' : 'Strategy'} card`, 'draw', 'D', { deck });
  for (const c of side === 'FP' ? ['elrond', 'galadriel'] : ['balrog', 'gothmog']) if (this.lordEntry(c)) add(`Bring in ${cname(c)}`, 'lord', 'M', { who: c });
  if (side === 'FP') {
    if (this.inPlay('balrog') && this.balrogAwake) add(`Drive back the Balrog${this.chars.balrog.loc === 'moria' ? '' : ' (eliminates him)'}`, 'driveBack', this.gandalfNear() ? 'C' : 'W');
    if (this.lords >= 2) o.push(...this.lordsRemovals());
    return o;
  }
  if (this.inPlay('balrog') && shows('B')) {
    if (!this.balrogAwake) add('Wake the Balrog', 'wake', 'B');
    else {
      if (this.balrogMoves().length) add('Move an Army with the Balrog', 'balrogMove', 'B');
      if (this.balrogAttacks().length) add('Attack with the Balrog', 'balrogAttack', 'B');
      if (this.minionReach('balrog').length) add('Move the Balrog alone', 'balrogWalk', 'B');
    }
  }
  const go = this.chars.gothmog;
  if (REG[go.loc] && !go.in && this.hasArmy(go.loc, 'SH', false)) {
    if (this.reserve('sauron', 'r').length) add(`Gothmog: recruit a Regular in ${rname(go.loc)}`, 'fling', 'M', { t: 'r' });
    if (this.reserve('sauron', 'e').length && this.unitsAt(go.loc, 'SH', false).some(u => u.nat === 'sauron' && u.t === 'r')) add(`Gothmog: upgrade a Regular in ${rname(go.loc)} to an Elite`, 'fling', 'M', { t: 'e' });
  }
  return o;
};
P.lordsAction = async function (side, o) {
  switch (o.act) {
    case 'lord': return this.enterLord(o.who);
    case 'rmLore': case 'rmLoreRing': case 'rmGates': return this.lordsRemove(o.act);
    case 'wake': return this.wakeBalrog();
    case 'balrogMove': return this.balrogMove();
    case 'balrogAttack': return this.attackAction('SH', false, s => s.r === this.chars.balrog.loc && s.inside === this.chars.balrog.in, 'balrog');
    case 'balrogWalk': return this.balrogWalk();
    case 'driveBack':
      this.balrogAwake = false;
      if (this.chars.balrog.loc === 'moria') { this.msg('The Balrog is driven back into the deeps of Moria.', 'FP'); this.emit('units'); } else this.killChar('balrog');
      return;
    case 'fling': {
      const r = this.chars.gothmog.loc;
      if (o.t === 'r') { await this.recruit('sauron', 'r', r); await this.stacking(r, 'SH'); return; }
      const u = this.unitsAt(r, 'SH', false).find(x => x.nat === 'sauron' && x.t === 'r'), e = this.reserve('sauron', 'e')[0];
      this.removeUnit(u); e.loc = r; e.in = false;
      this.msg(`Gothmog turns a Regular into an Elite in ${rname(r)}.`, 'SH'); this.emit('units');
    }
  }
};
P.wakeBalrog = function () { this.balrogAwake = true; this.msg('The Balrog wakes!', 'SH'); this.emit('units'); };
P.balrogMove = async function () {
  const r = this.chars.balrog.loc, grp = await this.pickArmy('SH', r, 'Which units move with the Balrog?', { kind: 'armyUnits' });
  if (!grp) return 'back';
  if (!grp.chars.includes('balrog')) grp.chars.push('balrog');
  const dests = this.armyDests('SH', r, grp.units); if (!dests.length) return 'back';
  const d = await this.choose('SH', 'balrogDest', 'Move the Balrog’s Army to', dests.map(t => ({ label: rname(t), region: t })).concat([BACK]), { confirm: true });
  if (d.back) return 'back';
  this.moveGroup('SH', grp, r, d.region); await this.stacking(d.region, 'SH');
};
P.balrogWalk = async function () {
  const d = await this.choose('SH', 'balrogWalk', 'Move the Balrog to', this.minionReach('balrog').map(t => ({ label: rname(t), region: t })).concat([BACK]), { confirm: true });
  if (d.back) return 'back';
  this.chars.balrog.loc = d.region; this.msg(`The Balrog moves to ${rname(d.region)}.`, 'SH'); this.emit('units');
};
CARD_FX['sh.lords.17'] = {
  can: g => g.inPlay('balrog') && (!g.balrogAwake || g.balrogMoves().length > 0 || g.balrogAttacks().length > 0 || g.minionReach('balrog').length > 0),
  play: async g => {
    if (!g.balrogAwake) return g.wakeBalrog();
    while (true) {
      const o = await g.choose('SH', 'balrogCard', 'A Balrog is Come!', [
        g.balrogAttacks().length && { label: 'Attack with the Balrog’s Army', act: 'balrogAttack' }, g.balrogMoves().length && { label: 'Move an Army with the Balrog', act: 'balrogMove' },
        g.minionReach('balrog').length && { label: 'Move the Balrog alone', act: 'balrogWalk' }, { label: 'Nothing', none: true }].filter(Boolean), { confirm: true });
      if (o.none || await g.lordsAction('SH', o) !== 'back') return;
    }
  },
};

// ---------------- Fire and Shadow ----------------
/** Can the Fellowship get from a to b in at most n steps without entering a region where `shut(region)`? */
function slipsPast(a, b, n, shut) {
  if (shut(a) || shut(b)) return false;
  const seen = { [a]: 0 }, q = [a];
  while (q.length) { const x = q.shift(); if (x === b) return seen[x] <= n; for (const y of REG[x].adj) if (!shut(y) && seen[y] === undefined) { seen[y] = seen[x] + 1; q.push(y); } }
  return false;
}
/** Declared: it takes a road that avoids the Balrog whenever its progress allows one. */
P.declaredPastBalrog = function (from, to, n) { const b = this.lords && this.chars.balrog.loc; return !!REG[b] && !slipsPast(from, to, n, r => r === b); };
/** The same for Shadow Strongholds, which The Gates Are Closed watches over. */
P.declaredPastStronghold = function (from, to, n) { return !slipsPast(from, to, n, r => this.isStronghold(r) && this.ctrl[r] === 'SH'); };
P.fireAndShadow = async function () { this.msg('Fire and Shadow: the Fellowship passes the Balrog. An extra Hunt tile!', 'SH'); await this.huntTile({ source: 'fire', ignoreReveal: true }); };
P.fireEye = async function () {
  if (this.fel.guide === 'gollum') { this.msg('The Eye has no effect while Gollum is the Guide.'); return; }
  const guide = this.fel.guide; this.killChar('balrog'); await this.companionCasualty(guide);
};

// ---------------- Sméagol ----------------
/** A Sméagol tile was drawn. True: use it (0 damage). False: it is out of the game, draw another. */
P.smeagolTile = function (t) {
  this.hunt.removed.push(t);
  if (this.smeagolGone || this.fel.guide === 'gollum') { this.msg('A Sméagol tile comes too late: another tile is drawn.'); return false; }
  if (this.chars.smeagol.loc !== 'fel') { this.chars.smeagol.loc = 'fel'; this.fel.guide = 'smeagol'; this.msg('Sméagol joins the Fellowship as its Guide.', 'FP'); this.emit('fellowship'); }
  return true;
};
P.isSmeagolTile = t => isSmeagolTile(t);
P.smeagolLeaves = function (card = true) {
  if (this.chars.smeagol.loc !== 'fel') return;
  this.chars.smeagol.loc = 'removed'; this.smeagolGone = true; if (this.lords >= 2) this.discardTable('SH', 'sh.lords.25'); this.msg('Sméagol leaves the Fellowship.', 'SH');
  if (card) { this.table.SH.push(GET_IT); this.msg('We Shall Get It enters play.', 'SH'); this.emit('hand'); }
};
/** We Shall Get It: the Shadow swaps the tile while Gollum is the Guide. */
P.offerGetIt = async function (t) {
  if (this.fel.guide !== 'gollum' || !this.tableHas('SH', GET_IT) || !await this.yesno('SH', 'getIt', `Discard We Shall Get It to draw another tile instead of ${t.name || t.value}?`, { tile: { value: t.value, reveal: t.reveal } })) return t;
  this.discardTable('SH', GET_IT);
  const t2 = this.drawTile(); this.putBackTile(t);
  if (t2) this.showTile(t2);
  return t2;
};
