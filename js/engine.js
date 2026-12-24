// Mount Doom — War of the Ring (2nd Edition base game) rules engine.
// The engine runs the whole game as one async program. Every decision is a question
// sent to an "agent" (the AI or the human UI). Answers are logged, so a saved game is
// just the seed plus the answer log, and resuming replays it instantly.
import { DATA } from './data.js';

export const RULES_VERSION = 3;
export const LORDS_VERSION = 2; // of the Lords of Middle-earth expansion in new games: 1 had only its characters, 2 adds its event cards
export const REG = DATA.regions;
export const NAT0 = DATA.nations;
export const IDS = Object.keys(REG);
export const CH = {};
for (const c of DATA.chars) CH[c.id.replace('base.character.', '')] = c;
export const CARDS = {};
for (const c of DATA.cards) CARDS[c.id] = c;
export const other = s => (s === 'FP' ? 'SH' : 'FP');
export const sideOf = nat => NAT0[nat].side;
export const NATNAME = { dwarves: 'Dwarves', elves: 'Elves', gondor: 'Gondor', north: 'The North', rohan: 'Rohan', isengard: 'Isengard', sauron: 'Sauron', southrons: 'Southrons & Easterlings' };
export const SIDENAME = { FP: 'Free Peoples', SH: 'Shadow' };
export const FACE = { C: 'Character', A: 'Army', AM: 'Army/Muster', M: 'Muster', E: 'Event', W: 'Will of the West', Y: 'Eye', D: 'Card Draw', B: 'Use Balrog' };
export const FP_FACES = ['C', 'C', 'AM', 'M', 'E', 'W'];
export const SH_FACES = ['C', 'A', 'AM', 'M', 'E', 'Y'];
export const COMPANIONS = ['gandalf-grey', 'strider', 'boromir', 'legolas', 'gimli', 'merry', 'pippin'];
export const MINIONS = ['saruman', 'witch-king', 'mouth-of-sauron'];
export const rname = r => (REG[r] ? REG[r].name : r);
export const cname = c => (c === 'gollum' ? 'Gollum' : CH[c] ? CH[c].title : c);

// ---------- graph ----------
const DIST = {};
for (const a of IDS) {
  const d = { [a]: 0 }; const q = [a];
  while (q.length) { const x = q.shift(); for (const y of REG[x].adj) if (d[y] === undefined) { d[y] = d[x] + 1; q.push(y); } }
  DIST[a] = d;
}
export const dist = (a, b) => (DIST[a] && DIST[a][b] !== undefined ? DIST[a][b] : 99);
export function within(a, n) { return IDS.filter(r => dist(a, r) <= n); }

export class GameOver extends Error { constructor(winner, reason) { super(reason); this.winner = winner; this.reason = reason; } }

function mulberry(a) { return function () { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

const SPECIAL = {
  'fp.character.01': { id: 'special.cloaks', name: 'Elven Cloaks', value: '0', reveal: false, stop: false },
  'fp.character.02': { id: 'special.rope', name: 'Elven Rope', value: '0', reveal: false, stop: false },
  'fp.character.03': { id: 'special.phial', name: 'Phial of Galadriel', value: '-2', reveal: false, stop: false },
  'fp.character.04': { id: 'special.smeagol', name: 'Sméagol Helps Nice Master', value: '-1', reveal: false, stop: false },
  'sh.character.01': { id: 'special.shelob', name: "Shelob's Lair", value: 'die', reveal: false, stop: true, sh: true },
  'sh.character.02': { id: 'special.mine', name: 'The Ring is Mine!', value: 'eye', reveal: true, stop: true, sh: true },
  'sh.character.03': { id: 'special.onon', name: 'On, On They Went', value: '3', reveal: false, stop: true, sh: true },
  'sh.character.04': { id: 'special.uss', name: 'Give it to Uss!', value: '1', reveal: true, stop: true, sh: true },
};
export { SPECIAL };

export class Game {
  constructor({ seed = (Math.random() * 2 ** 31) | 0, agents, replay = null, onEvent = null, observe = null, onTurnStep = null, rulesVersion = RULES_VERSION, skill = null, quiet = false, lords = 0 }) {
    this.lords = lords | 0; // the Lords of Middle-earth expansion (js/lords.js); the number is the version of it, for saves
    this.rulesVersion = rulesVersion;
    this.skill = skill; // AI difficulty per side, { FP, SH }: see skill.js
    this.seed = seed; this.rng = mulberry(seed); this.agents = agents; this.replay = replay;
    this.quiet = quiet; // after an undo: show nothing again until the first new question
    this.trail = []; // the answers since dice were last rolled or a card or Hunt tile drawn, which may still be undone
    this.log = []; this.onEvent = onEvent; this.observe = observe; this.onTurnStep = onTurnStep; this.history = []; this.over = null;
    this.setup();
  }

  // ---------- low level ----------
  r() { this.trail = []; return this.rng(); } // all dice, Hunt tiles and random picks come through here
  die() { return 1 + Math.floor(this.r() * 6); }
  shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(this.r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
  msg(text, side = null) { this.history.push({ t: this.turn, text, side }); this.emit('msg', { text, side }); }
  emit(type, data = {}) {
    // The local guide reconstructs its place during replay. UI effects still run only in live play.
    if (this.observe) this.observe(type, data, this);
    if (this.onEvent && this.live()) this.onEvent(type, data, this);
  }
  /** Every answer of this game, also while a saved log is still being replayed. */
  fullLog() { return (this.replaying() ? this.replay : this.log).slice(); }
  replaying() { return !!(this.replay && this.replay.length > this.log.length); }
  /** Is this moment new to the player? Not while replaying a log, nor while catching up after an undo. */
  live() { return !this.quiet && !this.replaying(); }
  /** The last answer `side` may take back, as { n, q, a } (keep the first n answers), or null. `skip(t)` passes over answers that don't count, such as the AI's. */
  undoPoint(side, skip = () => false) {
    const t = this.trail.findLast(x => !skip(x));
    return t && t.side === side ? t : null;
  }

  async ask(side, q) {
    const replaying = this.replaying();
    let a;
    if (replaying) a = this.replay[this.log.length];
    else { this.quiet = false; this.emit('ask', { side, q }); a = await this.agents[side](this, side, q); }
    this.trail.push({ n: this.log.length, side, q, a, h: this.history.length }); // h: where its log lines start
    this.log.push(a);
    if (!replaying) this.emit('answer');
    return a;
  }
  // choose one option. options: [{label, ...}]. Returns the option object (or null if none).
  async choose(side, kind, prompt, options, extra = {}) {
    if (!options.length) return null;
    if (options.length === 1 && !extra.confirm) return options[0];
    const i = await this.ask(side, { type: 'choose', kind, prompt, options, ...extra });
    return options[Math.max(0, Math.min(options.length - 1, i | 0))];
  }
  async yesno(side, kind, prompt, extra = {}) {
    const o = await this.choose(side, kind, prompt, [{ label: extra.yes || 'Yes', v: true }, { label: extra.no || 'No', v: false }], { confirm: true, ...extra });
    return o.v;
  }
  // choose a subset of items; returns the chosen items.
  async pickMany(side, kind, prompt, items, { min = 0, max = items.length, ...extra } = {}) {
    if (!items.length || max === 0) return [];
    if (min >= items.length) return items.slice();
    const idx = await this.ask(side, { type: 'many', kind, prompt, items, min, max, ...extra });
    const out = []; for (const i of idx || []) if (items[i] && !out.includes(items[i])) out.push(items[i]);
    return out.slice(0, max);
  }

  // ---------- setup ----------
  setup() {
    this.turn = 0; this.phase = 'setup';
    let uid = 0; this.units = [];
    for (const [loc, nats] of Object.entries(DATA.start)) for (const [nat, ks] of Object.entries(nats)) for (const [t, n] of Object.entries(ks))
      for (let i = 0; i < n; i++) this.units.push({ id: uid++, nat, t, loc, in: false });
    this.nations = {}; for (const [k, v] of Object.entries(NAT0)) this.nations[k] = { steps: v.steps, active: v.active };
    this.ctrl = {}; for (const r of IDS) if (REG[r].settlement) this.ctrl[r] = REG[r].owner;
    this.chars = {};
    for (const c of COMPANIONS) this.chars[c] = { loc: 'fel', in: false };
    for (const c of ['gandalf-white', 'aragorn', ...MINIONS]) this.chars[c] = { loc: 'out', in: false };
    this.fel = { loc: 'rivendell', progress: 0, corruption: 0, revealed: false, mordor: null, guide: 'gandalf-grey', specials: [], triedThisTurn: false, declaredTurn: 0 };
    const deck = (s, d) => this.shuffle(DATA.cards.filter(c => c.side === s && c.deck === d).map(c => (this.lords && c.id === 'sh.character.17' ? 'sh.lords.17' : c.id)).concat(this.lords >= 2 ? this.lordsCards(s, d) : []));
    this.decks = { FPc: deck('FP', 'character'), FPs: deck('FP', 'strategy'), SHc: deck('SH', 'character'), SHs: deck('SH', 'strategy') };
    this.hands = { FP: [], SH: [] }; this.discards = { FP: [], SH: [] }; this.table = { FP: [], SH: [] };
    this.publicDiscards = new Set();
    this.hunt = { pool: DATA.hunt.filter(t => t.pool === 'standard').map(t => ({ id: t.id, value: t.value, reveal: t.reveal, stop: t.stop, name: t.value === 'eye' ? 'Eye' : t.value })), eyesOut: [], numOut: [], removed: [] };
    this.box = { eyes: 0, fp: 0 }; this.lastFpBox = 0;
    this.dice = { FP: [], SH: [] };
    this.rings = { FP: 3, SH: 0 }; this.ringUsed = { FP: false, SH: false };
    this.minionsEntered = false; this.messengerUsed = false;
    if (this.lords) this.setupLords();
  }

  // ---------- queries ----------
  unitsAt(r, side = null, inside = null) { return this.units.filter(u => u.loc === r && (!side || sideOf(u.nat) === side) && (inside === null || u.in === inside)); }
  armyN(list) { return list.filter(u => u.t === 'r' || u.t === 'e').length; }
  hasArmy(r, side, inside = false) { return this.armyN(this.unitsAt(r, side, inside)) > 0; }
  charsAt(r, side = null, inside = null) {
    return Object.keys(this.chars).filter(c => this.chars[c].loc === r && (!side || CH[c].side === (side === 'FP' ? 'FreePeoples' : 'Shadow')) && (inside === null || this.chars[c].in === inside));
  }
  inPlay(c) { const l = this.chars[c].loc; return l !== 'out' && l !== 'dead' && l !== 'removed'; }
  fellowship() { return COMPANIONS.concat(['gandalf-white', 'aragorn', 'smeagol']).filter(c => this.chars[c] && this.chars[c].loc === 'fel'); }
  level(c) { if (c === 'gollum') return 0; if (this.lords && (c === 'smeagol' || c === 'balrog')) return this.lordsLevel(c); return CH[c].level || 0; }
  besieged(r) { return this.units.some(u => u.loc === r && u.in); }
  siegeDefender(r) { const u = this.units.find(x => x.loc === r && x.in); return u ? sideOf(u.nat) : null; }
  atWar(n) { return this.nations[n].steps === 0; }
  isStronghold(r) { return REG[r].settlement === 'Stronghold'; }
  unconquered(r, side) { return this.ctrl[r] === side; }
  fpNations() { return Object.keys(NAT0).filter(n => NAT0[n].side === 'FP'); }
  shNations() { return Object.keys(NAT0).filter(n => NAT0[n].side === 'SH'); }
  reserve(nat, t) { return this.units.filter(u => u.nat === nat && u.t === t && u.loc === 'reserve'); }
  vp(side) {
    let v = 0;
    for (const r of IDS) if (REG[r].settlement && REG[r].vp && REG[r].owner === other(side) && this.ctrl[r] === side) v += REG[r].vp;
    return v;
  }
  leadership(units, chars) {
    let l = 0;
    const saruman = this.inPlay('saruman');
    for (const u of units) { if (u.t === 'l' || u.t === 'n') l++; else if (u.t === 'e' && u.nat === 'isengard' && saruman) l++; }
    for (const c of chars) l += CH[c].leadership || 0;
    if (chars.includes('elrond')) l += units.filter(u => u.nat === 'elves' && u.t === 'e').length; // the Household of Elrond
    return l;
  }
  hasLeaderFor(side, r, inside = false, moving = false) {
    const us = this.unitsAt(r, side, inside), cs = this.charsAt(r, side, inside).filter(c => (c !== 'saruman' || r === 'orthanc') && !(moving && this.bound(c)));
    if (side === 'FP') return us.some(u => u.t === 'l') || cs.length > 0;
    return us.some(u => u.t === 'n') || cs.length > 0 || (this.inPlay('saruman') && us.some(u => u.t === 'e' && u.nat === 'isengard'));
  }
  canEnterMover(side, r) { // region free for an army of side to step into (not an enemy army outside)
    return !this.hasArmy(r, other(side), false);
  }
  freeRegion(side, r) { return !this.hasArmy(r, other(side), false) && !(REG[r].settlement && this.ctrl[r] === other(side)); }
  canNatEnter(nat, r) { return this.atWar(nat) || !REG[r].nation || REG[r].nation === nat; }
  tableHas(side, id) { return this.table[side].includes(id); }
  shadowBlocked(r) {
    if (this.tableHas('FP', 'fp.strategy.02') && ['lorien', 'rivendell', 'grey-havens'].includes(r)) return true;
    if (this.tableHas('FP', 'fp.strategy.03') && ['old-forest', 'the-shire', 'buckland'].includes(r)) return true;
    return false;
  }

  // ---------- politics ----------
  activate(n, why = '') {
    const N = this.nations[n]; if (N.active) return;
    if (n === 'rohan' && this.tableHas('SH', 'sh.character.22') && !['companion', 'declare-rohan', 'attack-rohan'].includes(why)) return;
    N.active = true; this.msg(`${NATNAME[n]} become active.`);
    if (n === 'rohan') this.discardTable('SH', 'sh.character.22');
    this.emit('politics');
  }
  advance(n, why = '') {
    const N = this.nations[n]; if (N.steps === 0) return false;
    if (!N.active && N.steps === 1) return false;
    N.steps--; this.msg(`${NATNAME[n]} advance on the Political Track${N.steps === 0 ? ' — now At War!' : ` (${N.steps} to war)`}.`);
    if (sideOf(n) === 'FP' && (why === 'attack' || why === 'companion')) this.discardTable('SH', 'sh.strategy.05');
    this.emit('politics'); return true;
  }
  entered(side, r) { // army of side entered region r
    const n = REG[r].nation;
    if (n && sideOf(n) !== side && !this.nations[n].active) this.activate(n, n === 'rohan' ? 'army' : 'army');
    this.checkCapture(r, side);
  }
  checkCapture(r, side) {
    if (!REG[r].settlement || this.ctrl[r] === side || REG[r].settlement === 'Fortification') return;
    if (!this.hasArmy(r, side, false) || this.unitsAt(r, other(side)).length) return;
    const prev = this.ctrl[r]; this.ctrl[r] = side;
    this.msg(`${SIDENAME[side]} capture ${rname(r)}!`, side); this.emit('capture', { r, side });
    const n = REG[r].nation;
    if (n && sideOf(n) !== side && prev) { this.activate(n, 'capture'); this.advance(n, 'capture'); }
    for (const c of this.charsAt(r, other(side))) if (c === 'saruman' || c === 'elrond' || c === 'galadriel') this.killChar(c);
  }

  // ---------- cards ----------
  deckKey(side, deck) { return side + (deck === 'character' ? 'c' : 's'); }
  async draw(side, deck, n = 1) {
    for (let i = 0; i < n; i++) {
      const d = this.decks[this.deckKey(side, deck)]; if (!d.length) break;
      const id = d.pop(); this.trail = [];
      this.hands[side].push(id);
      this.emit('cardMotion', { side, id, from: 'deck', to: 'hand' });
    }
    this.emit('hand');
  }
  async enforceHand(side) {
    while (this.hands[side].length > 6) {
      const o = await this.choose(side, 'discard', `Hand limit is 6 — discard a card`, this.hands[side].map(id => ({ label: CARDS[id].title, card: id })));
      this.discardCard(side, o.card);
    }
  }
  putInDiscard(side, id, from, faceUp) {
    this.discards[side].push(id);
    if (faceUp) this.publicDiscards.add(id);
    this.emit('cardMotion', { side, id, from, to: 'discard', faceUp });
    this.emit('hand');
  }
  discardCard(side, id, combat = false) {
    const h = this.hands[side]; const i = h.indexOf(id); if (i >= 0) h.splice(i, 1);
    this.putInDiscard(side, id, combat ? 'combat' : 'hand', combat);
  }
  discardTable(side, id, combat = false) {
    const i = this.table[side].indexOf(id); if (i < 0) return false;
    this.table[side].splice(i, 1);
    if (CARDS[id].special) { this.emit('hand'); this.msg(`${CARDS[id].title} leaves the game.`); return true; }
    this.putInDiscard(side, id, combat ? 'tableCombat' : 'table', true);
    this.msg(`${CARDS[id].title} is discarded from the table.`);
    return true;
  }

  // ---------- units ----------
  async recruit(nat, t, r, n = 1) {
    let done = 0;
    for (let i = 0; i < n; i++) {
      const u = this.reserve(nat, t)[0]; if (!u) break;
      u.loc = r; u.in = this.besieged(r) && this.siegeDefender(r) === sideOf(nat); done++;
    }
    if (done) { this.msg(`${NATNAME[nat]} recruit ${done} ${{ r: 'Regular', e: 'Elite', l: 'Leader', n: 'Nazgûl' }[t]}${done > 1 ? 's' : ''} in ${rname(r)}.`, sideOf(nat)); this.emit('units', { r }); }
    return done;
  }
  removeUnit(u) {
    u.loc = sideOf(u.nat) === 'SH' ? 'reserve' : 'dead'; u.in = false;
  }
  downgrade(u) { // elite -> regular of same nation (FP: casualties first, then reserve)
    const pool = sideOf(u.nat) === 'FP' ? this.units.filter(x => x.nat === u.nat && x.t === 'r' && x.loc === 'dead').concat(this.reserve(u.nat, 'r')) : this.reserve(u.nat, 'r');
    const rep = pool[0];
    const loc = u.loc, inn = u.in; this.removeUnit(u);
    if (rep) { rep.loc = loc; rep.in = inn; return true; }
    return false;
  }
  killChar(c) {
    if (!this.inPlay(c)) return;
    this.chars[c].loc = (c === 'gandalf-grey') ? 'dead' : 'dead'; this.chars[c].in = false;
    this.msg(`${cname(c)} is eliminated.`, CH[c].side === 'Shadow' ? 'SH' : 'FP'); this.emit('units');
    if (this.lords >= 2) this.checkLordsTable();
    if (c === 'saruman') { this.discardTable('SH', 'sh.character.21'); this.discardTable('SH', 'sh.character.22'); }
  }
  // Remove leaders / characters left without army units (after battles/moves).
  cleanup(r) {
    for (const side of ['FP', 'SH']) for (const inside of [false, true]) {
      const us = this.unitsAt(r, side, inside);
      if (this.armyN(us) > 0) continue;
      if (side === 'FP') for (const u of us) if (u.t === 'l') this.removeUnit(u);
    }
    if (this.besieged(r)) { // siege lifted if no besiegers
      const d = this.siegeDefender(r);
      if (!this.hasArmy(r, other(d), false)) { for (const u of this.unitsAt(r, d, true)) u.in = false; for (const c of this.charsAt(r, d, true)) this.chars[c].in = false; }
    }
  }
  async stacking(r, side) {
    for (const inside of [false, true]) {
      const lim = inside ? 5 : 10;
      let us = this.unitsAt(r, side, inside).filter(u => u.t === 'r' || u.t === 'e');
      while (us.length > lim) {
        const o = await this.choose(side, 'stack', `Too many units in ${rname(r)} (limit ${lim}) — remove one`, us.map(u => ({ label: `${NATNAME[u.nat]} ${u.t === 'e' ? 'Elite' : 'Regular'}`, unit: u.id, region: r })));
        this.removeUnit(this.units[o.unit]); us = this.unitsAt(r, side, inside).filter(u => u.t === 'r' || u.t === 'e');
      }
    }
    this.cleanup(r);
  }
  describeArmy(r, side, inside = null) {
    const us = this.unitsAt(r, side, inside), parts = {};
    for (const u of us) { const k = u.nat; parts[k] = parts[k] || { r: 0, e: 0, l: 0, n: 0 }; parts[k][u.t]++; }
    const s = Object.entries(parts).map(([n, c]) => `${NATNAME[n]} ${[c.r && c.r + 'R', c.e && c.e + 'E', c.l && c.l + 'L', c.n && c.n + 'N'].filter(Boolean).join(' ')}`);
    const cs = this.charsAt(r, side, inside).map(c => cname(c) + (c === 'balrog' && !this.balrogAwake ? ' (asleep)' : ''));
    return s.concat(cs).join(', ');
  }

  // ---------- turn ----------
  async run() {
    try {
      while (true) {
        this.turn++;
        await this.phaseRecover();
        await this.phaseFellowship();
        await this.phaseHuntAlloc();
        this.phaseRoll();
        if (this.onTurnStep && this.live()) await this.onTurnStep('roll');
        if (this.lords) await this.pickSpecial();
        await this.phaseActions();
        this.phaseVictory();
        this.msg(`Turn ${this.turn} is over.`);
        if (this.onTurnStep && this.live()) await this.onTurnStep('end');
      }
    } catch (e) {
      if (e instanceof GameOver) { this.over = e; this.msg(`${SIDENAME[e.winner]} win — ${e.reason}`); this.emit('over', { winner: e.winner, reason: e.reason }); return e; }
      throw e;
    }
  }
  diceCount(side) {
    if (side === 'FP') return Math.min(6, 4 + (this.inPlay('aragorn') ? 1 : 0) + (this.inPlay('gandalf-white') ? 1 : 0));
    return Math.min(10, 7 + MINIONS.filter(m => this.inPlay(m)).length);
  }
  async phaseRecover() {
    this.phase = 'recover';
    this.msg(`— Turn ${this.turn} —`);
    this.lastFpBox = this.box.fp; this.box = { eyes: 0, fp: 0 };
    this.dice = { FP: [], SH: [] }; this.ringUsed = { FP: false, SH: false }; this.messengerUsed = false;
    this.fel.triedThisTurn = false;
    if (this.lords) this.recoverSpecial();
    for (const s of ['FP', 'SH']) { await this.draw(s, 'character'); await this.draw(s, 'strategy'); }
    await this.enforceHand('FP'); await this.enforceHand('SH');
    this.emit('phase');
  }
  async phaseFellowship() {
    this.phase = 'fellowship'; this.emit('phase');
    const F = this.fel;
    let declared = false;
    while (true) {
      const opts = [];
      if (!declared && F.mordor === null && !F.revealed && F.progress > 0) opts.push({ label: 'Declare the Fellowship', act: 'declare' });
      if (F.mordor === null && ['morannon', 'minas-morgul'].includes(F.loc)) opts.push({ label: 'Enter Mordor', act: 'mordor' });
      const cands = this.guideCandidates();
      if (cands.length > 1) opts.push({ label: 'Change the Guide', act: 'guide' });
      opts.push({ label: 'Done', act: 'done' });
      if (opts.length === 1) break;
      const o = await this.choose('FP', 'fellowshipPhase', 'Fellowship phase', opts, { confirm: true });
      if (o.act === 'done') break;
      if (o.act === 'guide') { await this.pickGuide(true); break; }
      if (o.act === 'mordor') { this.enterMordor(); continue; }
      if (o.act === 'declare') {
        const targets = within(F.loc, F.progress).map(r => ({ label: rname(r), region: r }));
        const t = await this.choose('FP', 'declare', 'Declare the Fellowship in which region?', targets, { confirm: true });
        declared = true; await this.declare(t.region);
      }
    }
  }
  async declare(r) {
    const F = this.fel, from = F.loc, fire = this.declaredPastBalrog(from, r, F.progress), gates = this.lords >= 2 && this.declaredPastStronghold(from, r, F.progress);
    F.loc = r; F.progress = 0; F.declaredTurn = this.turn;
    this.msg(`The Fellowship is declared in ${rname(r)}.`, 'FP'); this.emit('fellowship');
    this.discardTable('FP', 'fp.strategy.01');
    if (REG[r].settlement && ['City', 'Stronghold'].includes(REG[r].settlement) && REG[r].owner === 'FP' && this.ctrl[r] === 'FP') {
      if (F.corruption > 0) { F.corruption--; this.msg('The Fellowship rests: heal 1 Corruption.', 'FP'); }
      const n = REG[r].nation; if (n) this.activate(n, (r === 'edoras' || r === 'helms-deep') ? 'declare-rohan' : 'declare');
      this.discardTable('SH', 'sh.character.15'); this.discardTable('SH', 'sh.character.16');
      if (this.lords && this.chars.smeagol.loc === 'fel') { this.smeagolLeaves(); await this.afterFellowshipChange(); }
    }
    if (this.lords >= 2 && this.isStronghold(r) && REG[r].owner === 'FP' && this.ctrl[r] === 'FP') this.discardTable('SH', 'sh.lords.28');
    if (fire) await this.fireAndShadow();
    if (gates) await this.offerGates(true);
    if (this.tableHas('SH', 'sh.character.17') && (from === 'moria' || r === 'moria' || (dist(from, 'moria') + dist('moria', r) === dist(from, r)))) {
      if (await this.yesno('SH', 'balrog', 'Discard Balrog of Moria for an extra Hunt tile?')) { this.discardTable('SH', 'sh.character.17'); await this.huntTile({ source: 'balrog', ignoreReveal: ['City', 'Stronghold'].includes(REG[r].settlement) && REG[r].owner === 'FP' }); }
    }
  }
  enterMordor() {
    const F = this.fel; F.mordor = 0; F.mordorFrom = F.loc; F.loc = 'mordor';
    this.hunt.pool.push(...this.hunt.eyesOut); this.hunt.eyesOut = [];
    this.hunt.pool.push(...F.specials); F.specials = [];
    this.msg('The Fellowship enters Mordor!', 'FP'); this.emit('fellowship');
  }
  guideCandidates() {
    const f = this.fellowship(); if (!f.length) return ['gollum'];
    if (f.includes('smeagol')) return ['smeagol']; // while he is there he always leads
    const m = Math.max(...f.map(c => this.level(c))); return f.filter(c => this.level(c) === m);
  }
  async pickGuide(force = false) {
    const c = this.guideCandidates();
    if (!force && c.includes(this.fel.guide)) return;
    const o = await this.choose('FP', 'guide', 'Choose the Guide of the Fellowship', c.map(x => ({ label: cname(x), char: x })));
    if (this.fel.guide !== o.char) { this.fel.guide = o.char; this.msg(`${cname(o.char)} is now the Guide.`, 'FP'); }
    this.emit('fellowship');
  }
  async phaseHuntAlloc() {
    this.phase = 'hunt'; this.emit('phase');
    const n = this.diceCount('SH');
    const max = Math.min(n, Math.max(1, this.fellowship().length));
    const min = this.lastFpBox > 0 ? 1 : 0;
    const opts = []; for (let i = min; i <= max; i++) opts.push({ label: `${i} ${i === 1 ? 'die' : 'dice'}`, n: i });
    const o = await this.choose('SH', 'huntAlloc', 'Put how many Action dice in the Hunt Box?', opts, { confirm: true });
    this.box.eyes = o.n; this.allocated = o.n;
    if (o.n) this.msg(`Shadow puts ${o.n} ${o.n === 1 ? 'die' : 'dice'} in the Hunt Box.`, 'SH');
  }
  phaseRoll() {
    this.phase = 'roll';
    const fp = this.diceCount('FP'), sh = this.diceCount('SH') - this.allocated;
    for (let i = 0; i < fp; i++) this.dice.FP.push({ f: FP_FACES[this.die() - 1], used: false });
    let eyes = 0;
    for (let i = 0; i < sh; i++) { const f = SH_FACES[this.die() - 1]; if (f === 'Y') eyes++; else this.dice.SH.push({ f, used: false }); }
    this.box.eyes += eyes;
    this.msg(`Free Peoples roll: ${this.dice.FP.map(d => FACE[d.f]).join(', ')}.`, 'FP');
    this.msg(`Shadow roll: ${this.dice.SH.map(d => FACE[d.f]).join(', ')}${eyes ? ` + ${eyes} Eye${eyes > 1 ? 's' : ''} to the Hunt Box` : ''}.`, 'SH');
    if (this.lords) this.rollSpecial();
    this.emit('dice');
  }
  unused(side) { return this.dice[side].filter(d => !d.used); }
  async phaseActions() {
    this.phase = 'actions'; this.emit('phase');
    let cur = 'FP';
    while (this.unused('FP').length || this.unused('SH').length) {
      if (!this.unused(cur).length) { cur = other(cur); continue; }
      this.active = cur;
      await this.takeAction(cur);
      this.emit('actionComplete', { side: cur });
      cur = other(cur);
    }
    this.active = null;
    if (this.fel.mordor !== null && !this.fel.triedThisTurn) { this.msg('The Fellowship lingers in Mordor: +1 Corruption.', 'SH'); await this.corrupt(1); }
  }
  phaseVictory() {
    this.phase = 'victory'; this.emit('phase');
    if (this.vp('SH') >= 10) throw new GameOver('SH', 'Military victory: the Shadow holds 10 Victory Points.');
    if (this.vp('FP') >= 4) throw new GameOver('FP', 'Military victory: the Free Peoples hold 4 Victory Points.');
  }

  // ---------- dice payment ----------
  // need: 'C','A','M','E','W','any'. Returns usable dice indexes.
  payable(side, need) {
    const out = [];
    this.dice[side].forEach((d, i) => {
      if (d.used) return;
      const f = d.f;
      let ok = false;
      if (need === 'any') ok = true;
      else if (f === 'W') ok = need !== 'D' && need !== 'B'; // WotW pays anything for FP
      else if (need === 'C') ok = f === 'C';
      else if (need === 'A') ok = f === 'A' || f === 'AM' || (side === 'SH' && f === 'M' && this.messengerOk());
      else if (need === 'M') ok = f === 'M' || f === 'AM';
      else if (need === 'E') ok = f === 'E';
      else if (need === 'W' || need === 'D' || need === 'B') ok = f === need;
      if (ok) out.push(i);
    });
    // prefer the most specific die
    const rank = f => ({ C: 0, A: 0, M: 0, E: 0, AM: 1, W: 3 }[f] ?? 0);
    return out.sort((a, b) => rank(this.dice[side][a].f) - rank(this.dice[side][b].f));
  }
  messengerOk() { return this.inPlay('mouth-of-sauron') && !this.messengerUsed; }
  spend(side, i, need) {
    const d = this.dice[side][i]; d.used = true;
    if (side === 'SH' && need === 'A' && d.f === 'M') this.messengerUsed = true;
    this.emit('dice');
    return d;
  }
}
