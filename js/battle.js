// Battles, sieges, sorties, combat cards.
import { Game, REG, IDS, CH, CARDS, NATNAME, SIDENAME, other, sideOf, rname, cname, dist } from './engine.js';

const P = Game.prototype;
const BACK = { label: '← Back', back: true };
const army = u => u.t === 'r' || u.t === 'e';
const TYPE = { r: 'Regular', e: 'Elite', l: 'Leader', n: 'Nazgûl' };

P.attackTargets = function (side, r, inside) {
  const out = [];
  if (inside) { // sortie from a besieged stronghold
    if (this.hasArmy(r, other(side), false)) out.push({ t: r, mode: 'sortie' });
    return out;
  }
  for (const t of REG[r].adj) if (this.hasArmy(t, other(side), false) && !(side === 'SH' && this.shadowBlocked(t))) out.push({ t, mode: 'field' });
  if (this.besieged(r) && this.siegeDefender(r) === other(side) && !(side === 'SH' && this.shadowBlocked(r))) out.push({ t: r, mode: 'siege' });
  return out;
};
P.attackSources = function (side, leader) {
  const out = [];
  for (const r of IDS) for (const inside of [false, true]) {
    const us = this.unitsAt(r, side, inside).filter(u => army(u) && this.atWar(u.nat));
    if (!us.length) continue;
    if (inside && !this.besieged(r)) continue;
    if (leader && !this.hasLeaderFor(side, r, inside)) continue;
    for (const tg of this.attackTargets(side, r, inside)) out.push({ r, inside, ...tg });
  }
  return out;
};
P.attackAction = async function (side, leader, filter = null, must = null) {
  let srcs = this.attackSources(side, leader); if (filter) srcs = srcs.filter(filter);
  const modeName = { field: '', siege: ' (siege)', sortie: ' (sortie)' };
  const o = await this.choose(side, 'attack', 'Attack with which Army, against what?', srcs.map(s => ({ label: s.r === s.t ? `${rname(s.r)}${modeName[s.mode]}` : `${rname(s.r)} → ${rname(s.t)}`, region: s.t, from: s.r, mode: s.mode, inside: s.inside })).concat([BACK]), { confirm: true });
  if (o.back) return 'back';
  const grp = await this.pickArmy(side, o.from, `Which units attack? (others stay as rear guard)`, { atWarOnly: true, inside: o.inside, kind: 'attackUnits' });
  if (!grp) return 'back';
  if (must && !grp.chars.includes(must)) grp.chars.push(must);
  await this.battle({ side, from: o.from, at: o.region, mode: o.mode, units: grp.units, chars: grp.chars });
};

P.part = function (Pp) { return this.units.filter(u => Pp.u.has(u.id) && u.loc === Pp.region && u.in === Pp.inside); };
P.partChars = function (Pp) { return [...Pp.c].filter(c => this.chars[c].loc === Pp.region); };
P.nazLead = function (Pp, B) { if (B && B.whiteRider) return 0; return this.part(Pp).filter(u => u.t === 'n').length + (this.partChars(Pp).includes('witch-king') ? 2 : 0); };

P.battle = async function ({ side, from, at, mode, units, chars, rounds = 1, noFpCardFirst = false, fpDiceMinus = 0, mustContinue = false, special = null }) {
  const def = other(side);
  const B = { mode, at, from, rounds, noFpCardFirst, fpDiceMinus, mustContinue, special };
  B.A = { side, region: from, inside: mode === 'sortie', u: new Set(units.map(u => u.id)), c: new Set(chars) };
  const dIn = mode === 'siege';
  B.D = { side: def, region: at, inside: dIn, u: new Set(this.unitsAt(at, def, dIn).map(u => u.id)), c: new Set(this.charsAt(at, def, dIn)) };
  const nats = new Set(this.part(B.D).map(u => u.nat));
  this.msg(`${SIDENAME[side]} attack ${rname(at)}${mode === 'siege' ? ' (siege)' : mode === 'sortie' ? ' (sortie)' : ''}!`, side);
  this._battle = B; this.emit('battle', { B });
  if (side === 'SH' || def === 'SH') {
    const fp = side === 'FP' ? B.A : B.D, sh = side === 'FP' ? B.D : B.A;
    if (this.partChars(fp).includes('gandalf-white') && this.nazLead(sh) > 0 && await this.yesno('FP', 'whiteRider', 'The White Rider: Gandalf forfeits his Leadership to cancel all Nazgûl Leadership this battle?')) { B.whiteRider = true; B.gwForfeit = true; }
  }
  let round = 0, result = null;
  while (true) {
    round++; B.round = round;
    if (B.mode === 'field' && this.isStronghold(at) && this.ctrl[at] === def && !this.besieged(at) && this.armyN(this.part(B.D))) {
      const s = await this.yesno(def, 'shelter', `Retreat into the Stronghold of ${rname(at)} (siege) instead of fighting in the field?`, { yes: 'Withdraw into the Stronghold', no: 'Fight in the field' });
      if (s) { result = 'shelter'; break; }
    }
    const res = await this.combatRound(B);
    if (res === 'scouted') { result = 'retreat'; break; }
    if (res === 'shelter') { result = 'shelter'; break; }
    const aAlive = this.armyN(this.part(B.A)) > 0, dAlive = this.armyN(this.part(B.D)) > 0;
    if (!dAlive) { result = 'won'; break; }
    if (!aAlive) { result = 'lost'; break; }
    if (B.A.m.withdraw) break;
    if (B.D.m.withdraw) {
      const o = await this.choose(def, 'withdrawTo', 'Orderly Withdrawal: retreat to', slipAway(this, B, B.D));
      if (o) { if (o.shelter) result = 'shelter'; else { this.retreatTo(B.D, o.region); result = 'retreat'; } break; }
    }
    if (B.mode === 'siege') {
      if (round < B.rounds) continue;
      const el = this.part(B.A).filter(u => u.t === 'e');
      if (!el.length) break;
      const o = await this.choose(side, 'siegeContinue', 'Continue the siege by reducing an Elite?', [{ label: 'End the assault', stop: true }, ...el.map(u => ({ label: `Reduce a ${NATNAME[u.nat]} Elite and fight on`, unit: u.id }))], { confirm: true });
      if (o.stop) break;
      const u = this.units[o.unit]; const loc = u.loc; this.downgrade(u);
      const rep = this.units.find(x => x.loc === loc && !x.in && x.nat === u.nat && x.t === 'r' && !B.A.u.has(x.id)); if (rep) B.A.u.add(rep.id);
      continue;
    }
    if (!(B.mustContinue && round === 1)) {
      const cont = await this.yesno(side, 'continue', `Continue the battle in ${rname(at)}?`, { yes: 'Attack again', no: 'Stop' });
      if (!cont) break;
    }
    const dests = this.retreatDests(def, at);
    if (dests.length) {
      const o = await this.choose(def, 'retreat', 'Defender: stay and fight, or retreat?', [{ label: 'Stay and fight', stay: true }, ...dests.map(r => ({ label: `Retreat to ${rname(r)}`, region: r }))], { confirm: true });
      if (!o.stay) { this.retreatTo(B.D, o.region); result = 'retreat'; break; }
    }
  }
  // politics: the attacked nations activate and advance once
  for (const n of nats) {
    if (sideOf(n) === 'FP') this.activate(n, n === 'rohan' && (at === 'edoras' || at === 'helms-deep') ? 'attack-rohan' : 'attack');
    this.advance(n, 'attack');
  }
  if (result === 'shelter') {
    const D = B.D; const us = this.part(D).filter(army);
    for (const u of this.part(D)) u.in = true; for (const c of this.partChars(D)) this.chars[c].in = true;
    this.msg(`The defenders withdraw into ${rname(at)}.`, def);
    const garrison = this.unitsAt(at, def, true).filter(army);
    while (garrison.length > 5) { const u = garrison.pop(); this.removeUnit(u); }
    if (B.mode === 'field' && this.armyN(this.part(B.A))) {
      if (await this.yesno(side, 'advance', `Advance into ${rname(at)} and lay siege?`)) await this.advanceInto(B);
      else { for (const u of this.unitsAt(at, def, true)) u.in = false; for (const c of this.charsAt(at, def, true)) this.chars[c].in = false; }
    }
  } else if ((result === 'won' || result === 'retreat') && B.mode === 'field' && this.armyN(this.part(B.A)) && from !== at && !this.hasArmy(at, def, false)) {
    if (await this.yesno(side, 'advance', `Victory! Advance into ${rname(at)}?`)) await this.advanceInto(B);
  } else if (result === 'won' && B.mode === 'siege') {
    this.checkCapture(at, side);
  }
  if (result === 'won') this.msg(`${SIDENAME[side]} win the battle of ${rname(at)}.`, side);
  else if (result === 'lost') this.msg(`${SIDENAME[side]}'s attacking army is destroyed.`, def);
  this.cleanup(from); this.cleanup(at);
  if (at !== from) this.checkCapture(at, side);
  await this.stacking(at, side); await this.stacking(at, def);
  this.emit('units'); this.emit('battleEnd', { B, result });
};
P.retreatDests = function (side, r) {
  return REG[r].adj.filter(t => this.freeRegion(side, t) && !(side === 'SH' && this.shadowBlocked(t)));
};
P.retreatTo = function (Pp, r) {
  for (const u of this.part(Pp)) { u.loc = r; u.in = false; }
  for (const c of this.partChars(Pp)) { if (c === 'saruman' || this.bound(c)) continue; this.chars[c].loc = r; this.chars[c].in = false; }
  this.msg(`${SIDENAME[Pp.side]} retreat from ${rname(Pp.region)} to ${rname(r)}.`, Pp.side);
  const from = Pp.region; Pp.region = r; this.cleanup(from); this.entered(Pp.side, r); this.emit('units');
};
P.advanceInto = async function (B) {
  const A = B.A;
  const items = this.part(A).map(u => ({ label: `${NATNAME[u.nat]} ${TYPE[u.t]}`, unit: u.id, t: u.t })).concat(this.partChars(A).filter(c => c !== 'saruman' && !this.bound(c)).map(c => ({ label: cname(c), char: c })));
  const pick = await this.pickMany(A.side, 'advanceUnits', `Which units advance into ${rname(B.at)}?`, items, { min: 1, all: true });
  const grp = { units: pick.filter(i => i.unit !== undefined).map(i => this.units[i.unit]), chars: pick.filter(i => i.char).map(i => i.char) };
  if (!grp.units.some(army)) return;
  this.moveGroup(A.side, grp, A.region, B.at);
  await this.stacking(B.at, A.side);
};

// ---------------- casualties ----------------
P.takeHits = async function (Pp, hits, why = '') {
  hits = Math.max(0, hits); if (!hits) return;
  const side = Pp.side;
  this.msg(`${SIDENAME[side]} take ${hits} hit${hits > 1 ? 's' : ''}${why ? ` (${why})` : ''}.`, other(side));
  let auto = false;
  while (hits > 0) {
    const us = this.part(Pp).filter(army); if (!us.length) break;
    const opts = [];
    const seen = new Set();
    for (const u of us) {
      const k = u.nat + u.t; if (seen.has(k)) continue; seen.add(k);
      if (u.t === 'r') opts.push({ label: `Remove ${NATNAME[u.nat]} Regular`, unit: u.id, cost: 1 });
      else { opts.push({ label: `Reduce ${NATNAME[u.nat]} Elite to Regular`, unit: u.id, cost: 1, down: true }); if (hits >= 2) opts.push({ label: `Remove ${NATNAME[u.nat]} Elite (2 hits)`, unit: u.id, cost: 2 }); }
    }
    let o;
    if (auto) o = bestCasualty(this, opts, hits);
    else {
      o = await this.choose(side, 'casualty', `Assign ${hits} hit${hits > 1 ? 's' : ''} in ${rname(Pp.region)}`, opts.length > 1 ? [{ label: 'Auto-assign', auto: true }, ...opts] : opts);
      if (o.auto) { auto = true; continue; }
    }
    const u = this.units[o.unit];
    if (o.down) { const loc = u.loc, inn = u.in; this.downgrade(u); const rep = this.units.find(x => x.loc === loc && x.in === inn && x.nat === u.nat && x.t === 'r' && !Pp.u.has(x.id)); if (rep) Pp.u.add(rep.id); }
    else this.removeUnit(u);
    hits -= o.cost;
  }
  if (!this.armyN(this.part(Pp))) {
    for (const u of this.part(Pp)) this.removeUnit(u);
    for (const c of this.partChars(Pp)) this.killChar(c);
  }
  this.emit('units');
};
export function bestCasualty(g, opts, hits) {
  // keep dice: reduce elites first (1 hit), then regulars; remove elite with 2 hits only if no other.
  return opts.find(o => o.down) || opts.find(o => o.cost === 1) || opts[0];
}

// ---------------- combat round ----------------
P.strength = function (Pp, B) {
  let s = this.armyN(this.part(Pp));
  if (Pp.side === 'FP') for (const c of this.partChars(Pp)) if (CH[c].abilities.includes('combat-strength-plus-one') && Pp.m.words !== c) s++;
  if (this.lords && Pp.side === 'SH' && this.partChars(Pp).includes('balrog')) s += 2; // the Flame of Udûn
  return s;
};
P.leadOf = function (Pp, B) {
  let units = this.part(Pp), chars = this.partChars(Pp).filter(c => Pp.m.words !== c && !(c === 'gandalf-white' && B.gwForfeit));
  if (B.whiteRider && Pp.side === 'SH') { units = units.filter(u => u.t !== 'n'); chars = chars.filter(c => c !== 'witch-king'); }
  if (Pp.side === 'SH') chars = chars.filter(c => c !== 'saruman' || Pp.region === 'orthanc');
  return Math.max(0, this.leadership(units, chars) - Pp.m.lfo);
};
P.pickCombatCard = async function (B, Pp) {
  const side = Pp.side;
  if (side === 'FP' && this.tableHas('SH', 'sh.strategy.03') && B.at === 'minas-tirith') return null;
  if (side === 'FP' && B.noFpCardFirst && B.round === 1 && !this.partChars(Pp).length) return null;
  const opts = [];
  for (const id of this.hands[side]) { const fx = CFX[CARDS[id].ct]; if (fx && fx.can(this, B, Pp)) opts.push({ label: `${CARDS[id].ct} (${CARDS[id].title})`, card: id }); }
  if (side === 'SH' && this.tableHas('SH', 'sh.character.17') && CFX['Durin’s Bane'].can(this, B, Pp)) opts.push({ label: "Durin's Bane (discard Balrog of Moria)", card: 'sh.character.17', table: true });
  if (!opts.length) return null;
  const o = await this.choose(side, 'combatCard', `Combat round ${B.round}: play a Combat card?`, [{ label: 'No card', none: true }, ...opts], { confirm: true, combat: true });
  if (o.none) return null;
  if (o.table) this.discardTable('SH', o.card, true); else this.discardCard(side, o.card, true);
  this.msg(`${SIDENAME[side]} play combat card: ${CARDS[o.card].ct}.`, side); this.emit('card', { side, id: o.card, combat: true });
  return o.card;
};

P.combatRound = async function (B) {
  const A = B.A, D = B.D;
  for (const Pp of [A, D]) Pp.m = { plus: 0, rrPlus: 0, max: 5, minus: 0, lfo: 0, noRR: false, words: null, conv: 0, addHits: 0, cancel: 0, card: null, preHits: 0, kill: [] };
  A.m.card = await this.pickCombatCard(B, A); D.m.card = await this.pickCombatCard(B, D);
  const fp = A.side === 'FP' ? A : D, sh = A.side === 'FP' ? D : A;
  const title = Pp => Pp.m.card && CARDS[Pp.m.card].ct;
  if (title(fp) === 'Daring Defiance' && sh.m.card) { this.msg('Daring Defiance cancels the Shadow combat card!', 'FP'); sh.m.card = null; for (const c of this.partChars(fp)) fp.m.lfo += CH[c].leadership || 0; }
  if (title(sh) === 'Swarm of Bats') { if (fp.m.card) { this.msg('Swarm of Bats cancels the Free Peoples combat card!', 'SH'); fp.m.card = null; } else sh.m.rrPlus++; }
  if (fp.m.card && title(fp) === 'Daring Defiance') fp.m.card = null;
  const order = [A, D].filter(p => p.m.card).sort((x, y) => CARDS[x.m.card].init[0] - CARDS[y.m.card].init[0]);
  const run = async (phase, Pp) => { const fx = CFX[title(Pp)]; if (fx && fx[phase]) return fx[phase](this, B, Pp, Pp === A ? D : A); };
  for (const Pp of order) { const r = await run('pre', Pp); if (r) return r; if (!this.armyN(this.part(A)) || !this.armyN(this.part(D))) return 'ended'; }
  if (B.fpDiceMinus && fp) fp.m.minus += 0; // handled in dice count
  // combat rolls
  const thr = Pp => {
    if (B.mode === 'siege') return Pp === A ? 6 : 5;
    if (B.mode === 'sortie') return 5;
    if (Pp === A && B.round === 1 && (REG[B.at].settlement === 'Fortification' || (REG[B.at].settlement === 'City' && this.ctrl[B.at] === D.side))) return 6;
    return 5;
  };
  const rolls = {};
  for (const Pp of [A, D]) {
    const E = Pp === A ? D : A;
    let n = Math.min(5, Pp.m.max, this.strength(Pp, B));
    if (Pp.side === 'SH' && B.fpDiceMinus) n -= this.armyN(this.unitsAt(B.at, 'FP', true));
    if (E.m.minus) n -= E.m.minus;
    n = Math.max(n > 0 || this.strength(Pp, B) > 0 ? 1 : 0, n);
    const t = thr(Pp), plus = Pp.m.plus;
    const r = []; for (let i = 0; i < n; i++) r.push(this.die());
    rolls[Pp.side] = { r, t, plus, hit: v => v !== 1 && (v === 6 || v + plus >= t) };
  }
  for (const Pp of [A, D]) { const R = rolls[Pp.side]; R.hits = R.r.filter(R.hit).length; }
  B.rolls = rolls;
  if (title(fp) === 'Confusion') { const ones = rolls.SH.r.filter(v => v === 1).length; rolls.FP.hits += ones; rolls.SH.lock = ones; }
  this.msg(`Combat: ${SIDENAME[A.side]} roll ${rolls[A.side].r.join(' ') || '—'} (hit ${rolls[A.side].t}+${rolls[A.side].plus ? `, ${rolls[A.side].plus > 0 ? '+' : ''}${rolls[A.side].plus}` : ''}); ${SIDENAME[D.side]} roll ${rolls[D.side].r.join(' ') || '—'} (hit ${rolls[D.side].t}+${rolls[D.side].plus ? `, ${rolls[D.side].plus > 0 ? '+' : ''}${rolls[D.side].plus}` : ''}).`);
  this.emit('roll', { kind: 'combat', rolls });
  for (const Pp of order) await run('mid', Pp);
  // leader re-rolls
  for (const Pp of [A, D]) {
    const R = rolls[Pp.side];
    R.misses = R.r.length - R.r.filter(R.hit).length - (Pp.m.conv || 0) - (R.lock || 0);
    R.hits += Pp.m.conv || 0;
    const L = Pp.m.noRR ? 0 : this.leadOf(Pp, B);
    const k = Math.max(0, Math.min(L, R.misses));
    R.rr = []; R.rrHits = 0;
    if (k) {
      // Older saves reproduce the original roll modifiers during replay.
      const p2 = Pp.m.rrPlus + (this.rulesVersion < 3 ? Pp.m.plus : 0);
      for (let i = 0; i < k; i++) R.rr.push(this.die());
      R.rrHits = R.rr.filter(v => v !== 1 && (v === 6 || v + p2 >= R.t)).length;
      R.hits += R.rrHits;
    }
  }
  if (rolls[A.side].rr.length || rolls[D.side].rr.length) this.msg(`Leader re-rolls: ${SIDENAME[A.side]} ${rolls[A.side].rr.join(' ') || '—'}; ${SIDENAME[D.side]} ${rolls[D.side].rr.join(' ') || '—'}.`);
  B.rolls = rolls;
  for (const Pp of order) await run('post', Pp);
  for (const Pp of order) await run('cancel', Pp);
  const hA = Math.max(0, rolls[A.side].hits + A.m.addHits - D.m.cancel), hD = Math.max(0, rolls[D.side].hits + D.m.addHits - A.m.cancel);
  await this.takeHits(D, hA); await this.takeHits(A, hD);
  for (const Pp of order) if (this.armyN(this.part(Pp))) await run('after', Pp);
  // Witch-king, the Sorcerer
  if (B.round === 1 && sh.m.card && this.partChars(sh).includes('witch-king')) {
    const deck = CARDS[sh.m.card].deck;
    if (this.decks[this.deckKey('SH', deck)].length && await this.yesno('SH', 'sorcerer', `The Witch-king, Sorcerer: draw a ${deck} card?`)) { await this.draw('SH', deck); await this.enforceHand('SH'); }
  }
  this.emit('units');
  return null;
};
// extra attack: roll n dice hitting on thr+ against target participants
P.extraAttack = async function (target, n, thr, why) {
  n = Math.max(0, Math.min(5, n)); if (!n) return 0;
  const r = []; for (let i = 0; i < n; i++) r.push(this.die());
  const h = r.filter(v => v !== 1 && v >= thr).length;
  this.msg(`${why}: rolled ${r.join(' ')} — ${h} hit${h === 1 ? '' : 's'}.`);
  this.emit('roll', { kind: 'extra', rolls: r });
  await this.takeHits(target, h, why);
  return h;
};
const inFPNation = r => REG[r].nation && sideOf(REG[r].nation) === 'FP';
const rohanish = r => REG[r].nation === 'rohan' || r === 'fangorn' || r === 'orthanc';
const hasComp = (g, Pp) => g.partChars(Pp).some(c => CH[c].role === 'Companion');
const hasFPLeader = (g, Pp) => g.part(Pp).some(u => u.t === 'l') || hasComp(g, Pp);
const defRegion = B => B.at;
/** Where a defender can go to leave a battle. */
function slipAway(g, B, Pp) {
  const opts = g.retreatDests(Pp.side, B.at).map(r => ({ label: `Retreat to ${rname(r)}`, region: r }));
  if (B.mode === 'field' && g.isStronghold(B.at) && g.ctrl[B.at] === Pp.side && !g.besieged(B.at)) opts.unshift({ label: 'Withdraw into the Stronghold', shelter: true });
  return opts;
}
const minions = (g, Pp) => g.partChars(Pp).filter(c => CH[c].role === 'Minion');
/** The Leadership a Minion could give up in this battle. */
export const minionLead = (B, c) => (B.whiteRider && c === 'witch-king' ? 0 : CH[c].leadership || 0);
async function forfeitNaz(g, B, Pp, n) { Pp.m.lfo += n; }

const fellowshipBattleBonus = (g, B, Pp) => { Pp.m.plus++; Pp.m.rrPlus++; };

function boostBothArmies(g, Pp, E, bonus) {
  for (const participant of [Pp, E]) {
    participant.m.plus += bonus;
    if (g.rulesVersion >= 3) participant.m.rrPlus += bonus;
  }
}

// Combat effects keyed by combat title.
export const CFX = {
  'It Is a Gift': { can: (g, B) => REG[g.fel.loc] && defRegion(B) === g.fel.loc, pre: fellowshipBattleBonus },
  'One for the Dark Lord': { can: (g, B) => REG[g.fel.loc] && defRegion(B) === g.fel.loc, pre: fellowshipBattleBonus },
  'Blade of Westernesse': {
    can: (g, B, Pp) => g.partChars(Pp).some(c => c === 'merry' || c === 'pippin'),
    post: async (g, B, Pp, E) => { const R = B.rolls[Pp.side]; const ms = g.partChars(E).filter(c => CH[c].role === 'Minion'); if (R.rrHits >= 1 && ms.length) { const o = await g.choose(Pp.side, 'killMinion', 'Blade of Westernesse: slay which Minion?', ms.map(c => ({ label: cname(c), char: c }))); R.hits--; g.killChar(o.char); } },
  },
  'Mighty Attack': { can: (g, B, Pp) => hasComp(g, Pp), mid: (g, B, Pp) => { const R = B.rolls[Pp.side]; if (R.r.length - R.r.filter(R.hit).length > 0) { Pp.m.conv = 1; Pp.m.lfo += 1; } } },
  'Servant of the Secret Fire': { can: (g, B, Pp) => g.partChars(Pp).some(c => c.startsWith('gandalf')), pre: (g, B, Pp) => { Pp.m.plus++; } },
  'Andúril': {
    can: (g, B, Pp) => g.partChars(Pp).some(c => c === 'strider' || c === 'aragorn'),
    mid: (g, B, Pp) => { const R = B.rolls[Pp.side]; const k = g.partChars(Pp).includes('aragorn') ? 2 : 1; const miss = R.r.length - R.r.filter(R.hit).length; Pp.m.conv = Math.min(k, miss); Pp.m.lfo += g.partChars(Pp).includes('aragorn') ? 2 : 1; },
  },
  'Heroic Death': {
    can: (g, B, Pp) => hasFPLeader(g, Pp),
    cancel: async (g, B, Pp, E) => {
      const inc = B.rolls[E.side].hits + E.m.addHits; if (inc <= 0) return;
      const opts = [{ label: 'No sacrifice', none: true }];
      const l = g.part(Pp).find(u => u.t === 'l'); if (l) opts.push({ label: 'Sacrifice a Leader (cancel 1 hit)', unit: l.id, n: 1 });
      for (const c of g.partChars(Pp)) if (CH[c].role === 'Companion' && g.combatLevel(c) > 0) opts.push({ label: `Sacrifice ${cname(c)} (cancel ${g.combatLevel(c)})`, char: c, n: g.combatLevel(c) });
      const o = await g.choose(Pp.side, 'heroicDeath', `Heroic Death: ${inc} hits incoming`, opts, { confirm: true });
      if (o.none) return; Pp.m.cancel += o.n; if (o.char) g.killChar(o.char); else g.removeUnit(g.units[o.unit]);
    },
  },
  'Daring Defiance': { can: (g, B, Pp) => hasComp(g, Pp) },
  'Fateful Strike': {
    can: (g, B, Pp) => hasFPLeader(g, Pp),
    post: async (g, B, Pp, E) => {
      const R = B.rolls[Pp.side]; if (R.rrHits < 1) return;
      const ms = R.rrHits >= 2 ? g.partChars(E).filter(c => CH[c].role === 'Minion') : [];
      const nz = g.part(E).filter(u => u.t === 'n');
      const opts = nz.length ? [{ label: 'Slay a Nazgûl', unit: nz[0].id }] : [];
      for (const c of ms) opts.push({ label: `Slay ${cname(c)}`, char: c });
      const o = await g.choose(Pp.side, 'killMinion', 'Fateful Strike', opts); if (!o) return;
      if (o.char) g.killChar(o.char); else g.removeUnit(g.units[o.unit]);
    },
  },
  'Sudden Strike': { can: (g, B, Pp) => hasFPLeader(g, Pp), pre: async (g, B, Pp, E) => { const h = await g.extraAttack(E, g.leadOf(Pp, B), 5, 'Sudden Strike'); Pp.m.preHits += h; } },
  'Brave Stand': { can: (g, B, Pp) => hasComp(g, Pp), pre: (g, B, Pp) => { Pp.m.minus += g.partChars(Pp).filter(c => CH[c].role === 'Companion').length; } },
  'Ents’ Rage': { can: (g, B) => rohanish(defRegion(B)), pre: (g, B, Pp) => { Pp.m.plus += 2; } },
  'Huorn-dark': { can: (g, B) => rohanish(defRegion(B)), pre: (g, B, Pp, E) => { E.m.max = Math.min(E.m.max, 2); } },
  'Nameless Wood': { can: (g, B) => rohanish(defRegion(B)), post: (g, B, Pp) => { if (B.rolls[Pp.side].hits > 0) Pp.m.addHits += 2; } },
  'Daylight': { can: () => true, pre: (g, B, Pp, E) => { E.m.max = Math.min(E.m.max, 3); } },
  'No Quarter': { can: () => true, post: (g, B, Pp) => { if (B.rolls[Pp.side].hits > 0) Pp.m.addHits += 1; } },
  'Advantageous Position': { can: (g, B) => inFPNation(defRegion(B)), pre: (g, B, Pp, E) => { E.m.plus -= 1; } },
  'Scouts': {
    can: (g, B, Pp) => Pp === B.D && B.mode === 'field',
    pre: async (g, B, Pp) => {
      const o = await g.choose(Pp.side, 'retreat', 'Scouts: slip away before the battle', slipAway(g, B, Pp)); if (!o) return;
      if (o.shelter) return 'shelter';
      g.retreatTo(Pp, o.region); return 'scouted';
    },
  },
  'Shield-wall': { can: () => true, cancel: (g, B, Pp, E) => { if (B.rolls[E.side].hits + E.m.addHits >= 2) Pp.m.cancel += 1; } },
  'Confusion': { can: () => true },
  'Charge': { can: (g, B, Pp) => g.part(Pp).some(u => u.t === 'e'), pre: async (g, B, Pp, E) => { const h = await g.extraAttack(E, g.part(Pp).filter(u => u.t === 'e').length, 5, 'Charge'); Pp.m.preHits += h; } },
  'Valour': { can: (g, B, Pp) => g.part(Pp).some(u => u.t === 'e'), pre: (g, B, Pp) => { Pp.m.plus++; } },
  'Cruel as Death': { can: (g, B, Pp) => g.nazLead(Pp, B) >= 2, pre: (g, B, Pp) => { Pp.m.lfo += 2; Pp.m.plus++; } },
  'They Are Terrible': { can: (g, B, Pp) => g.nazLead(Pp, B) >= 1, mid: (g, B, Pp) => { Pp.m.lfo += 1; Pp.m.rrPlus++; } },
  'Dread and Despair': {
    can: (g, B, Pp) => g.nazLead(Pp, B) >= 1,
    pre: async (g, B, Pp, E) => { const max = g.nazLead(Pp, B); const o = await g.choose(Pp.side, 'dread', 'Dread and Despair: forfeit how much Nazgûl Leadership?', Array.from({ length: max }, (_, i) => ({ label: `${i + 1}`, n: i + 1 })), { confirm: max > 1 }); Pp.m.lfo += o.n; Pp.m.minus += o.n; },
  },
  'Foul Stench': { can: (g, B, Pp) => g.nazLead(Pp, B) >= 1, pre: (g, B, Pp, E) => { if (g.nazLead(Pp, B) >= g.leadOf(E, B)) E.m.noRR = true; } },
  'Black Breath': {
    can: (g, B, Pp) => g.part(Pp).some(u => u.t === 'n') || g.partChars(Pp).includes('witch-king'),
    post: async (g, B, Pp, E) => {
      const R = B.rolls[Pp.side]; if (R.rrHits < 1) return;
      const opts = []; const l = g.part(E).find(u => u.t === 'l'); if (l) opts.push({ label: 'Slay a Free Peoples Leader', unit: l.id });
      for (const c of g.partChars(E)) if (CH[c].role === 'Companion' && g.combatLevel(c) <= R.rrHits) opts.push({ label: `Slay ${cname(c)}`, char: c });
      const o = await g.choose(Pp.side, 'killMinion', 'Black Breath', opts); if (!o) return;
      if (o.char) g.killChar(o.char); else g.removeUnit(g.units[o.unit]);
    },
  },
  'Words of Power': {
    can: (g, B, Pp) => g.part(Pp).some(u => u.t === 'n') || g.partChars(Pp).includes('witch-king'),
    pre: async (g, B, Pp, E) => { const cs = g.partChars(E).filter(c => CH[c].role === 'Companion'); const o = await g.choose(Pp.side, 'words', 'Words of Power: silence which Companion?', cs.map(c => ({ label: cname(c), char: c }))); if (o) E.m.words = o.char; },
  },
  'Durin’s Bane': { can: (g, B, Pp) => dist(defRegion(B), 'moria') <= 2 || (Pp.side === 'SH' && g.partChars(Pp).includes('balrog')), pre: async (g, B, Pp, E) => { const h = await g.extraAttack(E, 3, 4, "Durin's Bane"); Pp.m.preHits += h; } },
  'Devilry of Orthanc': { can: (g, B, Pp) => g.part(Pp).some(u => u.nat === 'isengard' && army(u)) && B.mode === 'siege', pre: (g, B, Pp) => { Pp.m.plus++; } },
  'Deadly Strife': { can: () => true, pre: (g, B, Pp, E) => boostBothArmies(g, Pp, E, 2) },
  'Desperate Battle': { can: () => true, pre: (g, B, Pp, E) => boostBothArmies(g, Pp, E, 1) },
  'Relentless Assault': {
    can: (g, B, Pp) => g.armyN(g.part(Pp)) > 1,
    pre: async (g, B, Pp) => { const max = Math.min(2, g.armyN(g.part(Pp)) - 1); const o = await g.choose(Pp.side, 'relentless', 'Relentless Assault: take how many hits on your own army for +1 each?', Array.from({ length: max + 1 }, (_, i) => ({ label: `${i}`, n: i })), { confirm: true }); if (o.n) { await g.takeHits(Pp, o.n, 'Relentless Assault'); Pp.m.plus += o.n; } },
  },
  'Onslaught': {
    can: () => true,
    after: async (g, B, Pp, E) => { if (!g.armyN(g.part(E))) return; const max = Math.min(4, g.armyN(g.part(Pp)) - 1); if (max <= 0) return; const o = await g.choose(Pp.side, 'onslaught', 'Onslaught: sacrifice how many hits for extra dice (4+)?', Array.from({ length: max + 1 }, (_, i) => ({ label: `${i}`, n: i })), { confirm: true }); if (o.n) { await g.takeHits(Pp, o.n, 'Onslaught'); await g.extraAttack(E, o.n, 4, 'Onslaught'); } },
  },
  'Great Host': { can: () => true, after: async (g, B, Pp, E) => { const a = g.armyN(g.part(Pp)), b = g.armyN(g.part(E)); if (b && a >= 2 * b) await g.takeHits(E, 1, 'Great Host'); } },
  'Mûmakil': {
    can: (g, B, Pp) => g.part(Pp).some(u => u.nat === 'southrons' && u.t === 'e'),
    pre: (g, B, Pp) => { Pp.m.plus++; },
    post: (g, B, Pp, E) => { if (B.rolls[Pp.side].hits + Pp.m.preHits > B.rolls[E.side].hits + E.m.preHits) Pp.m.addHits++; },
  },
  'Swarm of Bats': { can: () => true },
  // Lords of Middle-earth
  'Orderly Withdrawal': {
    can: (g, B, Pp) => B.mode !== 'siege' && hasFPLeader(g, Pp),
    cancel: async (g, B, Pp, E) => {
      const hits = B.rolls[E.side].hits + E.m.addHits - Pp.m.cancel; if (hits <= 0) return;
      const o = await g.choose(Pp.side, 'withdraw', `Orderly Withdrawal: ${hits} hit${hits > 1 ? 's' : ''} incoming`, [{ label: 'Take them all and fight on', v: false }, { label: `Cancel one hit, then ${Pp === B.A ? 'stop attacking' : 'retreat'}`, v: true }], { confirm: true });
      if (o.v) { Pp.m.cancel++; Pp.m.withdraw = true; }
    },
  },
  'Fear of Their Masters': {
    can: (g, B, Pp) => minions(g, Pp).length > 0,
    pre: (g, B, Pp) => { if (!B.whiteRider) { Pp.m.lfo += g.leadOf(Pp, B); Pp.m.plus += 2; } }, // Leadership already cancelled can't be given up
    post: (g, B, Pp, E) => { const R = B.rolls[E.side]; E.m.addHits += [...R.r, ...R.rr].filter(v => v === 6).length; },
  },
  'Servant of the Shadow': {
    can: (g, B, Pp) => minions(g, Pp).some(c => minionLead(B, c) > 0),
    pre: async (g, B, Pp) => {
      const o = await g.choose(Pp.side, 'servant', 'Servant of the Shadow: whose Leadership is given up?', minions(g, Pp).filter(c => minionLead(B, c) > 0).map(c => ({ label: `${cname(c)} (${minionLead(B, c)} fewer dice for the Free Peoples)`, char: c, n: minionLead(B, c) })));
      Pp.m.lfo += o.n; Pp.m.minus += o.n;
    },
  },
  'We Come to Kill': { can: (g, B, Pp) => g.part(Pp).some(u => u.t === 'e'), after: async (g, B, Pp, E) => { if (g.armyN(g.part(E))) await g.extraAttack(E, g.part(Pp).filter(u => u.t === 'e').length, 5, 'We Come to Kill'); } },
};
