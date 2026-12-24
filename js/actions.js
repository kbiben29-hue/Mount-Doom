// Action phase: action menu, Fellowship & Hunt, companions, armies, muster, characters.
import { Game, REG, IDS, CH, CARDS, NATNAME, SIDENAME, FACE, COMPANIONS, MINIONS, GameOver, other, sideOf, rname, cname, dist, within } from './engine.js';
import { CARD_FX } from './cards.js';

const SAURON_SH = ['barad-dur', 'dol-guldur', 'minas-morgul', 'morannon', 'moria', 'mount-gundabad'];
const BACK = { label: '← Back', back: true };
const P = Game.prototype;

// ---------------- action menu ----------------
P.actionOptions = function (side) {
  const o = [], F = this.fel, can = need => this.payable(side, need).length > 0;
  const add = (label, act, need, extra = {}) => { if (can(need)) o.push({ label, act, need, ...extra }); };
  if (side === 'FP') {
    if (F.mordor !== null || F.loc !== 'mordor') {
      if (!F.revealed) add(F.mordor !== null ? 'Move the Fellowship (Mordor Track)' : 'Move the Fellowship', 'moveFel', 'C');
      else add('Hide the Fellowship', 'hide', this.fel.guide === 'strider' ? 'any' : 'C');
    }
    if (F.mordor === null && this.fellowship().length) add('Separate Companions', 'separate', 'C');
    if (this.movableCompanions().length) add('Move Companions', 'moveComp', 'C');
    if (this.wwEntry('gandalf-white')) add('Bring in Gandalf the White', 'enter', 'W', { who: 'gandalf-white' });
    if (this.wwEntry('aragorn')) add('Crown Aragorn, Heir to Isildur', 'enter', 'W', { who: 'aragorn' });
    if (this.tableHas('SH', 'sh.character.21')) add('Remove The Palantír of Orthanc', 'rmPalantir', 'W');
    if (this.tableHas('SH', 'sh.strategy.03')) add("Remove Denethor's Folly", 'rmDenethor', ['gandalf-grey', 'gandalf-white', 'aragorn'].some(c => this.chars[c].loc === 'minas-tirith') ? 'any' : 'W');
  } else {
    if (this.movableNazgul().length) add('Move Nazgûl & Minions', 'moveNaz', 'C');
    for (const m of MINIONS) if (this.minionEntry(m)) add(`Bring in ${cname(m)}`, 'enter', 'M', { who: m });
    if (this.inPlay('saruman') && this.ctrl.orthanc === 'SH' && !this.besieged('orthanc') && this.voiceOptions().length) add('Voice of Saruman (muster)', 'voice', 'M');
    for (const id of ['fp.strategy.02', 'fp.strategy.03']) if (this.tableHas('FP', id) && this.hands.SH.some(c => CARDS[c].type === 'A') && this.hands.SH.some(c => CARDS[c].type === 'C')) add(`Remove ${CARDS[id].title}`, 'rmTable', 'any', { card: id });
  }
  if (this.lords) o.push(...this.lordsOptions(side));
  if (this.armyMoveSources(side, false).length) add('Move Armies (up to 2)', 'move', 'A');
  if (this.armyMoveSources(side, true).length) add('Move an Army with a Leader', 'move', 'C', { leader: true });
  if (this.attackSources(side, false).length) add('Attack', 'attack', 'A');
  if (this.attackSources(side, true).length) add('Attack with a Leader', 'attack', 'C', { leader: true });
  if (this.musterChoices(side, null).length) add('Recruit (Muster)', 'recruit', 'M');
  if (this.politicsNations(side, false).length) add('Diplomacy: advance a Nation', 'politics', 'M');
  if (side === 'FP' && this.ambassadorNations().length) add('Diplomacy (Companion ambassador)', 'politics', 'any', { amb: true });
  for (const id of this.hands[side]) {
    const c = CARDS[id], fx = CARD_FX[id];
    if (!fx || !fx.can(this, side)) continue;
    const need = this.cardNeed(side, c);
    if (need) o.push({ label: `Play ${c.title}`, act: 'card', card: id, need });
  }
  if (can('E')) {
    if (this.decks[side + 'c'].length) o.push({ label: 'Draw a Character card', act: 'draw', deck: 'character', need: 'E' });
    if (this.decks[side + 's'].length) o.push({ label: 'Draw a Strategy card', act: 'draw', deck: 'strategy', need: 'E' });
  }
  if (this.rings[side] > 0 && !this.ringUsed[side] && this.ringTargets(side).length) o.push({ label: `Use an Elven Ring (${this.rings[side]} left)`, act: 'ring' });
  if (this.unused(side).length < this.unused(other(side)).length) o.push({ label: 'Pass', act: 'pass' });
  o.push({ label: 'Skip — use a die for nothing', act: 'skip', need: 'any' });
  return o;
};
P.cardNeed = function (side, c) {
  const bonusE = (side === 'FP' && this.fel.guide === 'gandalf-grey') || (side === 'SH' && this.tableHas('SH', 'sh.character.21'));
  const typed = this.payable(side, c.type).filter(i => this.dice[side][i].f !== 'W');
  const ev = this.payable(side, 'E').filter(i => this.dice[side][i].f === 'E');
  if (bonusE && ev.length) return 'E';
  if (typed.length) return c.type;
  if (ev.length) return 'E';
  if (this.payable(side, 'any').some(i => this.dice[side][i].f === 'W')) return 'W';
  return null;
};

P.takeAction = async function (side) {
  while (true) {
    const opts = this.actionOptions(side);
    const o = await this.choose(side, 'action', `${SIDENAME[side]} — choose an action`, opts, { confirm: true });
    if (o.act === 'ring') { await this.useRing(side); if (!this.unused(side).length) return; continue; }
    if (o.act === 'pass') { this.msg(`${SIDENAME[side]} pass.`, side); return; }
    let di = this.payable(side, o.need)[0];
    const d = this.dice[side][di];
    d.used = true; if (this.lords) d.paid = d.f; this.emit('dice');
    const captain = side === 'SH' && d.f === 'C' && this.tableHas('SH', 'sh.lords.28');
    const res = await this.doAction(side, o, di);
    if (res === 'back') { d.used = false; this.emit('dice'); continue; }
    if (side === 'SH' && o.need === 'A' && d.f === 'M') this.messengerUsed = true;
    if (this.lords && side === 'FP') await this.offerVilya(d, o.act);
    if (captain && this.tableHas('SH', 'sh.lords.28')) { this.box.eyes++; this.msg('Captain of Despair: the Character die joins the Hunt as an Eye.', 'SH'); this.emit('hunt'); }
    return;
  }
};

P.doAction = async function (side, o, di) {
  const face = this.dice[side][di].f;
  switch (o.act) {
    case 'skip': this.msg(`${SIDENAME[side]} use a ${FACE[face]} die for nothing.`, side); return;
    case 'moveFel': return this.moveFellowship();
    case 'hide': this.fel.revealed = false; this.fel.triedThisTurn = true; this.msg('The Fellowship hides.', 'FP'); this.emit('fellowship'); return;
    case 'separate': return this.separate({});
    case 'moveComp': return this.moveCompanions({});
    case 'moveNaz': return this.moveNazgul();
    case 'move': return this.moveArmies(side, o.leader ? 1 : 2, o.leader);
    case 'attack': return this.attackAction(side, o.leader);
    case 'recruit': return this.muster(side);
    case 'politics': return this.politicsAction(side, o.amb);
    case 'voice': return this.voiceOfSaruman();
    case 'enter': return this.enterCharacter(o.who);
    case 'draw': await this.draw(side, o.deck); this.msg(`${SIDENAME[side]} draw a ${o.deck} card.`, side); await this.enforceHand(side); return;
    case 'card': return this.playCard(side, o.card, face);
    case 'rmPalantir': this.discardTable('SH', 'sh.character.21'); return;
    case 'rmDenethor': this.discardTable('SH', 'sh.strategy.03'); return;
    case 'rmTable': {
      const a = await this.choose('SH', 'discard', 'Discard an Army Event card', this.hands.SH.filter(c => CARDS[c].type === 'A').map(c => ({ label: CARDS[c].title, card: c })));
      this.discardCard('SH', a.card);
      const b = await this.choose('SH', 'discard', 'Discard a Character Event card', this.hands.SH.filter(c => CARDS[c].type === 'C').map(c => ({ label: CARDS[c].title, card: c })));
      this.discardCard('SH', b.card); this.discardTable('FP', o.card); return;
    }
    default: if (this.lords) return this.lordsAction(side, o);
  }
};

P.playCard = async function (side, id, face) {
  const c = CARDS[id], fx = CARD_FX[id];
  this.hands[side].splice(this.hands[side].indexOf(id), 1);
  this.msg(`${SIDENAME[side]} play ${c.title}.`, side); this.emit('card', { side, id });
  this.emit('cardMotion', { side, id, from: 'hand', to: 'play', faceUp: true });
  const r = await fx.play(this, side);
  if (r === 'table') {
    this.table[side].push(id);
    this.emit('cardMotion', { side, id, from: 'play', to: 'table', faceUp: true });
    this.emit('hand');
  } else this.putInDiscard(side, id, 'play', true);
  if (face === 'E') {
    if (side === 'FP' && this.fel.guide === 'gandalf-grey' && this.decks[this.deckKey('FP', c.deck)].length && await this.yesno('FP', 'gandalfDraw', `Gandalf (Guide): draw a ${c.deck} card?`)) { await this.draw('FP', c.deck); await this.enforceHand('FP'); }
    if (side === 'SH' && this.tableHas('SH', 'sh.character.21')) {
      const decks = ['character', 'strategy'].filter(d => this.decks[this.deckKey('SH', d)].length);
      const d = await this.choose('SH', 'drawDeck', 'Palantír: draw from which deck?', decks.map(x => ({ label: `${x} deck`, deck: x })));
      if (d) { await this.draw('SH', d.deck); await this.enforceHand('SH'); }
    }
  }
};

// ---------------- Elven rings ----------------
P.ringTargets = function (side) { return this.dice[side].map((d, i) => i).filter(i => !this.dice[side][i].used && this.dice[side][i].f !== 'W' && !this.dice[side][i].sp); };
P.useRing = async function (side) {
  const ds = this.ringTargets(side);
  const d = await this.choose(side, 'ringDie', 'Elven Ring: change which die?', ds.map(i => ({ label: FACE[this.dice[side][i].f], die: i })).concat([BACK]));
  if (d.back) return;
  const faces = side === 'FP' ? ['C', 'AM', 'M', 'E', 'A'].filter(f => f !== this.dice.FP[d.die].f && f !== 'A') : ['C', 'A', 'AM', 'M', 'E', 'Y'].filter(f => f !== this.dice.SH[d.die].f);
  const f = await this.choose(side, 'ringFace', 'Change it to', faces.map(x => ({ label: FACE[x], face: x })));
  this.dice[side][d.die].f = f.face; this.ringUsed[side] = true; this.rings[side]--;
  if (side === 'FP') this.rings.SH++;
  if (this.lords) await this.passRing(side);
  this.msg(`${SIDENAME[side]} use an Elven Ring: a die becomes ${FACE[f.face]}.`, side);
  if (f.face === 'Y') { this.dice.SH[d.die].used = true; this.box.eyes++; }
  this.emit('dice');
};

// ---------------- Fellowship & Hunt ----------------
P.moveFellowship = async function (byCard = false) {
  const F = this.fel; F.triedThisTurn = true;
  const lastBattle = this.tableHas('FP', 'fp.strategy.01') || byCard; this._boxed = !lastBattle;
  if (F.mordor !== null) return this.trackHunt('mordor', async () => {
    this.msg('The Fellowship moves on the Mordor Track.', 'FP');
    const res = await this.resolveHuntDraw({ source: 'mordor' });
    if (!lastBattle) this.box.fp++;
    if (res && res.stop) { this.msg('The Fellowship is stopped this step.', 'SH'); this.emit('fellowship'); return; }
    F.mordor++; this.emit('fellowship');
    this.msg(`The Fellowship reaches step ${F.mordor} of the Mordor Track.`, 'FP');
    if (F.mordor >= 5) throw new GameOver('FP', 'The Ring is destroyed in the fires of Mount Doom!');
  });
  F.progress++; this.msg('The Fellowship moves (Progress +1).', 'FP'); this.emit('fellowship');
  await this.huntRoll({ trigger: byCard ? 'played-movement' : 'movement' });
  if (!lastBattle) this.box.fp++;
  this.emit('hunt');
};
P.huntRerolls = function () {
  const r = this.fel.loc; if (!REG[r]) return 0;
  let n = 0;
  if (this.isStronghold(r) && this.ctrl[r] === 'SH') n++;
  if (this.hasArmy(r, 'SH')) n++;
  if (this.unitsAt(r, 'SH').some(u => u.t === 'n') || this.chars['witch-king'].loc === r) n++;
  return n;
};
// Mark the whole Hunt so the guide can report the final outcome, including nested tile draws.
P.trackHunt = async function (trigger, resolve) {
  this.emit('huntStart', { trigger });
  try { return await resolve(); }
  finally { this.emit('huntEnd'); }
};
P.huntRoll = async function ({ bonusExtra = 0, trigger }) {
  const n = Math.min(5, this.box.eyes); if (!n) return;
  await this.trackHunt(trigger, async () => {
    let bonus = this.box.fp + bonusExtra;
    if (this.tableHas('SH', 'sh.character.16') && await this.yesno('SH', 'crebain', 'Discard Flocks of Crebain for +1 to this Hunt roll?')) { this.discardTable('SH', 'sh.character.16'); bonus++; }
    const hit = v => v !== 1 && (v === 6 || v + bonus >= 6);
    const first = Array.from({ length: n }, () => this.die());
    const rr = Math.min(this.huntRerolls(), first.filter(v => !hit(v)).length);
    let txt = `Hunt roll (${n} ${n > 1 ? 'dice' : 'die'}${bonus ? `, +${bonus}` : ''}): ${first.join(' ')}`;
    let k = rr;
    const rerolls = [];
    const rolls = first.map(v => {
      if (hit(v) || k-- <= 0) return v;
      const result = this.die(); rerolls.push(result); return result;
    });
    if (rr) txt += ` → re-roll ${rr}: ${rolls.join(' ')}`;
    const s = rolls.filter(hit).length;
    this.msg(`${txt} — ${s ? `${s} success${s > 1 ? 'es' : ''}!` : 'no success.'}`, 'SH');
    this.emit('roll', { kind: 'hunt', rolls, hits: s, first, rerolls, bonus });
    if (s) await this.huntTile({ successes: s, source: 'roll' });
  });
};
P.drawTile = function () {
  const H = this.hunt;
  if (!H.pool.length) { H.pool.push(...H.numOut); H.numOut = []; }
  if (!H.pool.length) return null;
  const i = Math.floor(this.r() * H.pool.length);
  const t = H.pool.splice(i, 1)[0];
  if (this.lords && this.isSmeagolTile(t) && !this.smeagolTile(t)) return this.drawTile();
  return t;
};
// Sméagol's tiles leave the game as soon as they are drawn.
P.putBackTile = function (t) { if (!this.isSmeagolTile(t)) this.hunt.pool.push(t); };
P.retireTile = function (t) {
  if (this.isSmeagolTile(t)) return;
  if (t.id.startsWith('special')) this.hunt.removed.push(t);
  else if (t.value === 'eye') this.hunt.eyesOut.push(t); else this.hunt.numOut.push(t);
};
// source: 'roll' | 'mordor' | 'balrog' | 'card' | 'extra'
P.huntTile = function (options) {
  return this.trackHunt(options.trigger || options.source, () => this.resolveHuntDraw(options));
};
P.resolveHuntDraw = async function ({ successes = 0, source = 'roll', ignoreReveal = false, cardOpts = null }) {
  if (this.tableHas('FP', 'fp.character.08') && ['roll', 'mordor', 'extra', 'balrog', 'fire', 'gates'].includes(source) && await this.yesno('FP', 'staff', "Discard Wizard's Staff to prevent this Hunt tile draw?")) { this.discardTable('FP', 'fp.character.08'); return null; }
  let t = this.drawTile(); if (!t) return null;
  this.msg(`Hunt tile drawn: ${tileName(t)}.`, 'SH'); this.emit('tile', { tile: t });
  if (this.lords) { t = await this.offerGetIt(t); t = await this.offerNenya(t, source === 'gates'); if (!t) return null; }
  if (this.tableHas('FP', 'fp.character.05') && !this.isSmeagolTile(t) && await this.yesno('FP', 'mithril', `Discard Mithril Coat and Sting to draw a replacement for ${tileName(t)}?`, source === 'gates' && t.value === 'eye' ? { harmless: true } : {})) {
    this.discardTable('FP', 'fp.character.05');
    const t2 = this.drawTile(); this.putBackTile(t);
    if (!t2) return null; t = t2; this.msg(`Replacement tile: ${tileName(t)}.`, 'SH'); this.emit('tile', { tile: t });
    if (this.lords) { t = await this.offerNenya(t, source === 'gates'); if (!t) return null; }
  }
  if (this.lords >= 2 && this.isSmeagolTile(t)) await this.offerNoGoingBack();
  const res = await this.resolveTile(t, { successes, source, ignoreReveal, cardOpts });
  this.retireTile(t); this.emit('hunt');
  return res;
};
export function tileName(t) { return t.name || (t.value === 'eye' ? 'Eye' : t.value) + (t.reveal ? ' (Reveal)' : ''); }
P.resolveTile = async function (t, { successes, source, ignoreReveal, cardOpts }) {
  const F = this.fel; const onTrack = F.mordor !== null;
  if (source === 'card' && (t.value === 'eye' || (t.id.startsWith('special') && !t.sh))) { this.msg('The tile has no effect.'); return {}; }
  if ((source === 'balrog' || source === 'gates') && t.value === 'eye') { this.msg('The Eye has no effect.'); return {}; }
  if (source === 'fire' && t.value === 'eye') { await this.fireEye(); return {}; }
  let dmg;
  if (t.value === 'eye') dmg = onTrack ? this.box.eyes + this.box.fp : successes;
  else if (t.value === 'die') { dmg = this.die(); this.msg(`Shelob's Lair: rolled ${dmg}.`, 'SH'); }
  else dmg = parseInt(t.value, 10);
  if (cardOpts && cardOpts.breaking) return { dmg };
  let reveal = t.reveal && !ignoreReveal;
  if (reveal && F.guide === 'gollum' && !t.id.startsWith('special') && t.value !== 'eye') reveal = false;
  await this.huntDamage(dmg, { noReduce: cardOpts && cardOpts.noReduce, randomFirst: cardOpts && cardOpts.randomFirst, allowGollumReveal: !reveal });
  if (reveal) await this.reveal();
  else if (this._gollumRevealed) { this._gollumRevealed = false; await this.reveal(); }
  return { stop: onTrack && t.stop, dmg };
};
P.corrupt = async function (n) {
  const F = this.fel;
  F.corruption = Math.max(0, F.corruption + n); this.emit('fellowship');
  if (n > 0) this.msg(`The Ring-bearers gain ${n} Corruption (now ${F.corruption}).`, 'SH');
  else if (n < 0) this.msg(`The Ring-bearers heal (Corruption ${F.corruption}).`, 'FP');
  if (F.corruption >= 12) throw new GameOver('SH', 'The Ring-bearers are corrupted — the Ring returns to Sauron!');
};
P.huntDamage = async function (dmg, { noReduce = false, randomFirst = false, allowGollumReveal = false } = {}) {
  const F = this.fel;
  if (dmg < 0) { await this.corrupt(dmg); return; }
  if (dmg === 0) return;
  if (!noReduce) {
    for (const id of ['fp.character.06', 'fp.character.07']) if (dmg > 0 && this.tableHas('FP', id) && await this.yesno('FP', 'reduce', `Discard ${CARDS[id].title} to reduce Hunt damage by 1?`)) { this.discardTable('FP', id); dmg--; }
  }
  if (randomFirst && this.fellowship().length && dmg > 0) {
    const c = this.randomCompanion(); dmg = Math.max(0, dmg - this.level(c)); await this.companionCasualty(c);
  } else if (dmg > 0) {
    const opts = [{ label: `Take ${dmg} Corruption`, v: 'ring' }];
    const g = F.guide;
    if (!noReduce) {
      if ((g === 'merry' || g === 'pippin') && F.mordor === null) opts.push({ label: `${cname(g)} (Guide) leaves the Fellowship: −1 damage`, v: 'hobbit' });
      if (g === 'gollum' && allowGollumReveal && !F.revealed && F.mordor === null) opts.push({ label: 'Gollum reveals the Fellowship: −1 damage', v: 'gollum' });
    }
    if ((!noReduce || this.rulesVersion < 3) && this.fellowship().length) {
      if (g !== 'gollum') opts.push({ label: `Eliminate the Guide (${cname(g)}, −${this.level(g)})`, v: 'guide' });
      opts.push({ label: 'Eliminate a random Companion', v: 'random' });
    }
    const o = await this.choose('FP', 'huntDamage', `Hunt damage ${dmg}: how will the Fellowship take it?`, opts, { confirm: opts.length > 1 });
    if (o.v === 'hobbit') { dmg--; await this.separateGroup([g], F.loc, F.progress, {}); }
    else if (o.v === 'gollum') { dmg--; this._gollumRevealed = true; }
    else if (o.v === 'guide') { dmg = Math.max(0, dmg - this.level(g)); await this.companionCasualty(g); }
    else if (o.v === 'random') { const c = this.randomCompanion(); dmg = Math.max(0, dmg - this.level(c)); await this.companionCasualty(c); }
  }
  if (dmg > 0) await this.corrupt(dmg);
};
P.randomCompanion = function () { const f = this.fellowship(); return f[Math.floor(this.r() * f.length)]; };
P.companionCasualty = async function (c) {
  const F = this.fel;
  this.msg(`${cname(c)} falls defending the Ring-bearers.`, 'SH');
  if (c === 'smeagol') this.smeagolLeaves();
  else if ((c === 'merry' || c === 'pippin') && F.mordor === null) {
    this.chars[c].loc = REG[F.loc] ? F.loc : 'dead'; this.chars[c].in = false; this.msg(`…but ${cname(c)} survives, separated from the Fellowship.`, 'FP');
  } else { this.chars[c].loc = 'fel'; this.killChar(c); }
  if (this.tableHas('SH', 'sh.character.15') && (this.hands.FP.some(x => CARDS[x].type === 'C') || this.table.FP.length) && await this.yesno('SH', 'worn', 'Worn with Sorrow and Toil: make Free Peoples discard a Character card?')) {
    const hc = this.hands.FP.filter(x => CARDS[x].type === 'C');
    if (hc.length) { const x = hc[Math.floor(this.r() * hc.length)]; this.discardCard('FP', x); this.msg(`Free Peoples discard ${CARDS[x].title}.`); }
    else { const o = await this.choose('SH', 'tableDiscard', 'Discard which Free Peoples table card?', this.table.FP.map(x => ({ label: CARDS[x].title, card: x }))); this.discardTable('FP', o.card); }
  }
  await this.afterFellowshipChange();
};
P.afterFellowshipChange = async function () {
  if (this.lords && this.fellowship().length === 1) this.smeagolLeaves(false); // alone with the Ring he is Gollum again
  const f = this.fellowship();
  if (!f.includes('gandalf-grey')) this.discardTable('FP', 'fp.character.08');
  if (!f.includes('boromir')) this.discardTable('FP', 'fp.character.07');
  if (!f.includes('gimli') && !f.includes('legolas')) this.discardTable('FP', 'fp.character.06');
  if (!f.length) { if (this.fel.guide !== 'gollum') { this.fel.guide = 'gollum'; this.msg('Gollum becomes the Guide.', 'FP'); } }
  else await this.pickGuide(false);
  if (this.lords >= 2) this.checkLordsTable();
  this.emit('fellowship');
};
// Pick only steps that can still reach the chosen destination within the movement budget.
P.revealRoute = async function (from, to, progress) {
  const route = [from];
  while (route.at(-1) !== to) {
    const remaining = progress - route.length;
    const options = REG[route.at(-1)].adj
      .filter(r => !route.includes(r) && dist(r, to) <= remaining)
      .sort((a, b) => dist(a, to) - dist(b, to))
      .map(r => ({ label: rname(r), region: r }));
    // A visited region cannot be used to complete the chosen path.
    const legal = options.filter(o => {
      const seen = new Set([...route, o.region]);
      let frontier = [o.region];
      for (let steps = 0; frontier.length && steps <= remaining; steps++) {
        if (frontier.includes(to)) return true;
        frontier = frontier.flatMap(r => REG[r].adj.filter(next => {
          if (seen.has(next)) return false;
          seen.add(next);
          return true;
        }));
      }
      return false;
    });
    const step = await this.choose('FP', 'revealRoute', `Trace the route to ${rname(to)} from ${rname(route.at(-1))}`, legal);
    route.push(step.region);
  }
  return route;
};
P.reveal = async function () {
  const F = this.fel;
  if (F.revealed) return;
  F.revealed = true; this.discardTable('FP', 'fp.strategy.01');
  this.msg('The Fellowship is revealed!', 'SH');
  if (F.mordor !== null) { this.emit('fellowship'); return; }
  const from = F.loc;
  const opts = within(from, F.progress).filter(r => !(['City', 'Stronghold'].includes(REG[r].settlement) && REG[r].owner === 'FP' && this.ctrl[r] === 'FP') || r === from && F.progress === 0)
    .map(r => ({ label: rname(r), region: r }));
  if (!opts.length) opts.push({ label: rname(from), region: from });
  const o = await this.choose('FP', 'revealMove', `The Fellowship is revealed — place it within ${F.progress} region${F.progress === 1 ? '' : 's'} of ${rname(from)}`, opts, { confirm: opts.length > 1 });
  const stronghold = r => this.isStronghold(r) && this.ctrl[r] === 'SH';
  const balrog = this.tableHas('SH', 'sh.character.17');
  const flame = this.lords ? this.chars.balrog.loc : null;
  const routeMatters = this.rulesVersion >= 2 && IDS.some(r =>
    (stronghold(r) || r === flame || (balrog && r === 'moria')) && dist(from, r) + dist(r, o.region) <= F.progress);
  const route = routeMatters ? await this.revealRoute(from, o.region, F.progress) : [from, o.region];
  F.loc = o.region; F.progress = 0; this.emit('fellowship');
  if (o.region !== from) this.msg(`The Fellowship is seen in ${rname(o.region)}.`, 'SH');
  if (flame && route.includes(flame)) await this.fireAndShadow();
  const exposed = this.rulesVersion >= 2 ? [...new Set(route)].filter(stronghold) : [o.region].filter(stronghold);
  for (const r of exposed) {
    this.msg(`The Fellowship is exposed at ${rname(r)} — an extra Hunt tile!`, 'SH');
    await this.huntTile({ source: 'extra' });
  }
  if (this.lords >= 2) await this.offerGates(exposed.length > 0);
  if (balrog && route.includes('moria') && await this.yesno('SH', 'balrog', 'Discard Balrog of Moria for an extra Hunt tile?')) { this.discardTable('SH', 'sh.character.17'); await this.huntTile({ source: 'balrog' }); }
};

// ---------------- Companions ----------------
P.compRange = function (group) {
  const m = Math.max(...group.map(c => this.level(c)));
  if (group.includes('gandalf-white') && (group.length === 1 || (group.length === 2 && group.some(c => c === 'merry' || c === 'pippin')))) return 4;
  return m;
};
// regions a group can reach from r with up to n steps (stops at Shadow strongholds)
P.compReach = function (r, n, { siegeOk = false } = {}) {
  const seen = { [r]: 0 }, q = [r], out = [];
  while (q.length) {
    const x = q.shift(); const d = seen[x];
    if (x !== r) out.push(x);
    if (d >= n) continue;
    if (x !== r && this.isStronghold(x) && this.ctrl[x] === 'SH') continue;
    for (const y of REG[x].adj) if (seen[y] === undefined) { seen[y] = d + 1; q.push(y); }
  }
  return out.filter(x => siegeOk || !(this.besieged(x) && this.siegeDefender(x) === 'FP'));
};
P.movableCompanions = function () { return Object.keys(this.chars).filter(c => CH[c].side === 'FreePeoples' && REG[this.chars[c].loc] && !this.chars[c].in && !this.bound(c)); };
P.separate = async function ({ extra = 0, asLevel = null, siegeOk = false, back = true }) {
  const f = this.fellowship();
  const grp = await this.pickMany('FP', 'separate', 'Separate which Companions from the Fellowship?', f.map(c => ({ label: cname(c), char: c })), { min: 1, max: f.length, back });
  if (!grp.length) return 'back';
  const g = grp.map(x => x.char);
  const range = this.fel.progress + (asLevel || this.compRange(g)) + extra;
  await this.separateGroup(g, this.fel.loc, range, { siegeOk });
};
P.separateGroup = async function (g, from, range, { siegeOk = false }) {
  if (g.includes('smeagol')) { // he slinks off rather than going anywhere
    this.smeagolLeaves(); g = g.filter(c => c !== 'smeagol');
    if (!g.length) return this.afterFellowshipChange();
  }
  const start = REG[from] ? from : (this.fel.mordorFrom || 'rivendell');
  const dests = [start, ...this.compReach(start, range, { siegeOk })].filter((x, i, a) => a.indexOf(x) === i);
  const opts = dests.map(r => ({ label: rname(r), region: r }));
  const o = await this.choose('FP', 'compDest', `Where do ${g.map(cname).join(', ')} go?`, opts, { confirm: true });
  for (const c of g) { this.chars[c].loc = o.region; this.chars[c].in = this.besieged(o.region) && this.siegeDefender(o.region) === 'FP'; }
  this.msg(`${g.map(cname).join(', ')} leave${g.length === 1 ? 's' : ''} the Fellowship for ${rname(o.region)}.`, 'FP');
  this.companionArrive(g, o.region);
  await this.afterFellowshipChange(); this.emit('units');
};
P.companionArrive = function (g, r) {
  if (!['City', 'Stronghold'].includes(REG[r].settlement) || this.ctrl[r] !== 'FP') return;
  const n = REG[r].nation; if (!n || this.nations[n].active) return;
  if (g.some(c => CH[c].nationIcon === n || CH[c].nationIcon === 'free-peoples')) this.activate(n, 'companion');
};
P.moveCompanions = async function ({ extra = 0, asLevel = null, siegeOk = false, one = false }) {
  const moved = new Set(); let any = false;
  while (true) {
    const avail = this.movableCompanions().filter(c => !moved.has(c));
    if (!avail.length) break;
    const opts = avail.map(c => ({ label: `${cname(c)} (${rname(this.chars[c].loc)})`, char: c, region: this.chars[c].loc }));
    opts.push(any ? { label: 'Done', done: true } : BACK);
    const o = await this.choose('FP', 'compPick', 'Move which Companion?', opts, { confirm: true });
    if (o.back) return 'back';
    if (o.done) break;
    const r = this.chars[o.char].loc;
    let grp = [o.char];
    const mates = avail.filter(c => c !== o.char && this.chars[c].loc === r);
    if (mates.length) { const add = await this.pickMany('FP', 'compGroup', `Move others from ${rname(r)} together with ${cname(o.char)}?`, mates.map(c => ({ label: cname(c), char: c })), { min: 0 }); grp = grp.concat(add.map(x => x.char)); }
    const range = (asLevel || this.compRange(grp)) + extra;
    const dests = this.compReach(r, range, { siegeOk });
    if (!dests.length) {
      for (const c of grp) moved.add(c);
      continue;
    }
    const d = await this.choose('FP', 'compDest', `Move ${grp.map(cname).join(', ')} to`, dests.map(x => ({ label: rname(x), region: x })), { confirm: true });
    for (const c of grp) { this.chars[c].loc = d.region; this.chars[c].in = this.besieged(d.region) && this.siegeDefender(d.region) === 'FP'; moved.add(c); }
    this.msg(`${grp.map(cname).join(', ')} move${grp.length === 1 ? 's' : ''} to ${rname(d.region)}.`, 'FP');
    this.companionArrive(grp, d.region); any = true; this.emit('units');
    if (one) break;
  }
};

// ---------------- Nazgûl & Minions ----------------
P.nazgulDest = function () { return IDS.filter(r => !(this.isStronghold(r) && this.ctrl[r] === 'FP' && !(this.besieged(r) && this.siegeDefender(r) === 'FP'))); };
P.movableNazgul = function () {
  const out = [];
  for (const r of IDS) if (this.unitsAt(r, 'SH').some(u => u.t === 'n')) out.push({ r, who: 'naz' });
  for (const m of this.movers()) if (REG[this.chars[m].loc]) out.push({ r: this.chars[m].loc, who: m });
  return out;
};
P.movers = function (nazOnly = false) {
  if (nazOnly) return ['witch-king'];
  return ['witch-king', 'mouth-of-sauron', ...(this.lords ? ['balrog', 'gothmog'].filter(m => REG[this.chars[m].loc] && !this.bound(m) && this.minionReach(m).length) : [])];
};
P.moveNazgul = async function ({ nazOnly = false } = {}) {
  const moved = new Set(); let any = false;
  while (true) {
    const opts = [];
    for (const r of IDS) {
      const n = this.unitsAt(r, 'SH').filter(u => u.t === 'n' && !moved.has(u.id));
      if (n.length) opts.push({ label: `${n.length} Nazgûl in ${rname(r)}`, region: r, who: 'naz' });
    }
    for (const m of this.movers(nazOnly)) if (REG[this.chars[m].loc] && !moved.has(m)) opts.push({ label: `${cname(m)} (${rname(this.chars[m].loc)})`, region: this.chars[m].loc, who: m });
    if (!opts.length) break;
    opts.push(any ? { label: 'Done', done: true } : BACK);
    const o = await this.choose('SH', 'nazPick', 'Move which Nazgûl / Minion?', opts, { confirm: true });
    if (o.back) return 'back';
    if (o.done) break;
    if (o.who === 'naz') {
      const n = this.unitsAt(o.region, 'SH').filter(u => u.t === 'n' && !moved.has(u.id));
      let k = n.length;
      if (k > 1) { const c = await this.choose('SH', 'nazCount', 'How many Nazgûl?', n.map((_, i) => ({ label: `${i + 1}`, k: i + 1 })), { confirm: true }); k = c.k; }
      const d = await this.choose('SH', 'nazDest', 'Fly them to', this.nazgulDest().filter(x => x !== o.region).map(x => ({ label: rname(x), region: x })), { confirm: true });
      for (const u of n.slice(0, k)) { u.loc = d.region; u.in = false; moved.add(u.id); }
      this.msg(`${k} Nazgûl fly from ${rname(o.region)} to ${rname(d.region)}.`, 'SH');
    } else {
      const dests = o.who === 'witch-king' ? this.nazgulDest() : o.who === 'mouth-of-sauron' ? this.mouthReach(o.region) : this.minionReach(o.who);
      const d = await this.choose('SH', 'nazDest', `Move ${cname(o.who)} to`, dests.filter(x => x !== o.region).map(x => ({ label: rname(x), region: x })), { confirm: true });
      this.chars[o.who].loc = d.region; this.chars[o.who].in = false; moved.add(o.who);
      this.msg(`${cname(o.who)} moves to ${rname(d.region)}.`, 'SH');
    }
    any = true; this.cleanup(o.region); this.emit('units');
  }
};
P.mouthReach = function (r) {
  const seen = { [r]: 0 }, q = [r], out = [];
  while (q.length) {
    const x = q.shift();
    if (x !== r) out.push(x);
    if (seen[x] >= 3) continue;
    for (const y of REG[x].adj) if (seen[y] === undefined && !(this.isStronghold(y) && this.ctrl[y] === 'FP' && !this.besieged(y))) { seen[y] = seen[x] + 1; q.push(y); }
  }
  return out;
};

// ---------------- Armies ----------------
P.armyMoveSources = function (side, leader) {
  return IDS.filter(r => {
    const us = this.unitsAt(r, side, false).filter(u => u.t === 'r' || u.t === 'e');
    if (!us.length) return false;
    if (leader && !this.hasLeaderFor(side, r, false, true)) return false;
    return this.armyDests(side, r, us).length > 0;
  });
};
P.armyDests = function (side, r, units) {
  return REG[r].adj.filter(t => this.canEnterMover(side, t) && !(side === 'SH' && this.shadowBlocked(t)) && units.every(u => this.canNatEnter(u.nat, t)));
};
// choose units (army units + leaders + characters) to move from r. Returns {units:[], chars:[]}
P.pickArmy = async function (side, r, prompt, { exclude = new Set(), atWarOnly = false, inside = false, kind = 'armyUnits' } = {}) {
  const us = this.unitsAt(r, side, inside).filter(u => !exclude.has(u.id) && (!atWarOnly || this.atWar(u.nat) || u.t === 'n'));
  const cs = this.charsAt(r, side, inside).filter(c => !exclude.has(c) && c !== 'saruman' && (kind === 'attackUnits' || !this.bound(c)));
  const items = us.map(u => ({ label: `${NATNAME[u.nat]} ${{ r: 'Regular', e: 'Elite', l: 'Leader', n: 'Nazgûl' }[u.t]}`, unit: u.id, t: u.t, nat: u.nat }))
    .concat(cs.map(c => ({ label: cname(c), char: c })));
  const army = items.filter(i => i.t === 'r' || i.t === 'e');
  if (!army.length) return null;
  const pick = await this.pickMany(side, kind, prompt, items, { min: 1, all: true, region: r });
  if (!pick.some(i => i.t === 'r' || i.t === 'e')) return null;
  return { units: pick.filter(i => i.unit !== undefined).map(i => this.units[i.unit]), chars: pick.filter(i => i.char).map(i => i.char) };
};
P.moveArmies = async function (side, n, leader, opts = {}) {
  const moved = new Set(); let count = 0;
  while (count < n) {
    const srcs = this.armyMoveSources(side, leader).filter(r => this.unitsAt(r, side, false).some(u => (u.t === 'r' || u.t === 'e') && !moved.has(u.id)));
    if (!srcs.length) break;
    const o = await this.choose(side, 'armySrc', count ? 'Move a second Army?' : 'Move which Army?', srcs.map(r => ({ label: `${rname(r)}: ${this.describeArmy(r, side, false)}`, region: r })).concat([count ? { label: 'Done', done: true } : BACK]), { confirm: true });
    if (o.back) return 'back';
    if (o.done) break;
    const r = o.region;
    const grp = await this.pickArmy(side, r, `Which units move from ${rname(r)}?`, { exclude: moved });
    if (!grp) continue;
    const dests = this.armyDests(side, r, grp.units);
    if (!dests.length) continue;
    const d = await this.choose(side, 'armyDest', `Move to`, dests.map(t => ({ label: rname(t), region: t, from: r })), { confirm: true });
    this.moveGroup(side, grp, r, d.region, moved);
    await this.stacking(d.region, side);
    count++;
  }
  if (!count) return 'back';
};
P.moveGroup = function (side, grp, from, to, moved = new Set()) {
  for (const u of grp.units) { u.loc = to; u.in = false; moved.add(u.id); }
  for (const c of grp.chars) { this.chars[c].loc = to; this.chars[c].in = false; moved.add(c); }
  this.msg(`${SIDENAME[side]} move an Army from ${rname(from)} to ${rname(to)}.`, side);
  this.emit('move', { from, to, side });
  this.cleanup(from);
  this.entered(side, to);
  if (side === 'FP') this.companionArrive(grp.chars, to);
  this.emit('units');
};

// ---------------- Muster ----------------
P.musterSettlements = function (side) {
  return IDS.filter(r => REG[r].settlement && REG[r].settlement !== 'Fortification' && REG[r].nation && sideOf(REG[r].nation) === side && this.atWar(REG[r].nation)
    && this.ctrl[r] === side && ((!this.hasArmy(r, other(side), false) && !(this.besieged(r))) || (r === 'lorien' && side === 'FP' && this.lords > 0 && this.inPlay('galadriel') && this.siegeDefender(r) === 'FP')));
};
P.musterChoices = function (side, first) {
  const out = [];
  for (const r of this.musterSettlements(side)) {
    if (first && first.region === r) continue;
    const n = REG[r].nation;
    const types = ['r', ...(first ? [] : ['e']), ...(side === 'FP' ? ['l'] : []), ...(side === 'SH' && this.isStronghold(r) && n === 'sauron' ? ['n'] : [])];
    for (const t of types) {
      if (!this.reserve(n, t).length) continue;
      if (t === 'l' && !this.hasArmy(r, 'FP', this.besieged(r)) && !(first && first.region === r)) continue;
      out.push({ label: `${{ r: 'Regular', e: 'Elite', l: 'Leader', n: 'Nazgûl' }[t]} in ${rname(r)}`, region: r, t, nat: n });
    }
  }
  return out;
};
P.muster = async function (side) {
  const a = await this.choose(side, 'muster', 'Recruit: one Elite, or two Regulars/Leaders/Nazgûl in different Settlements', this.musterChoices(side, null).concat([BACK]), { confirm: true });
  if (a.back) return 'back';
  await this.recruit(a.nat, a.t, a.region);
  if (a.t !== 'e') {
    const b = this.musterChoices(side, a);
    if (b.length) {
      const o = await this.choose(side, 'muster2', 'Recruit a second figure?', b.concat([{ label: 'No — done', done: true }]), { confirm: true });
      if (!o.done) await this.recruit(o.nat, o.t, o.region);
    }
  }
  for (const r of IDS) if (this.unitsAt(r, side).length) await this.stacking(r, side);
};

// ---------------- Politics ----------------
P.politicsNations = function (side, amb) {
  const tp = side === 'FP' && this.tableHas('SH', 'sh.strategy.05') && !amb;
  return Object.keys(this.nations).filter(n => sideOf(n) === side && this.nations[n].steps > 0 && (this.nations[n].active || this.nations[n].steps > 1) && !(tp && !this.nations[n].active));
};
P.ambassadorNations = function () {
  const out = [], at = c => this.chars[c].loc;
  if (at('gimli') === 'erebor' && this.ctrl.erebor === 'FP') out.push('dwarves');
  if (['rivendell', 'lorien', 'grey-havens', 'woodland-realm'].includes(at('legolas')) && this.ctrl[at('legolas')] === 'FP') out.push('elves');
  if (['minas-tirith', 'dol-amroth', 'pelargir'].includes(at('boromir')) && this.ctrl[at('boromir')] === 'FP') out.push('gondor');
  return out.filter(n => this.politicsNations('FP', true).includes(n));
};
P.politicsAction = async function (side, amb) {
  const ns = amb ? this.ambassadorNations() : this.politicsNations(side, false);
  const o = await this.choose(side, 'politics', 'Advance which Nation on the Political Track?', ns.map(n => ({ label: `${NATNAME[n]} (${this.nations[n].steps} to war${this.nations[n].active ? '' : ', passive'})`, nat: n })).concat([BACK]), { confirm: true });
  if (o.back) return 'back';
  this.advance(o.nat, amb ? 'companion' : 'muster');
};

// ---------------- Characters ----------------
P.wwEntry = function (who) {
  if (!this.payable('FP', 'W').some(i => this.dice.FP[i].f === 'W')) return false;
  if (who === 'gandalf-white') {
    if (this.inPlay('gandalf-white') || this.chars['gandalf-white'].loc === 'dead' || !this.minionsEntered) return false;
    const g = this.chars['gandalf-grey'].loc;
    if (g === 'fel' || g === 'out') return false;
    if (g === 'dead') return this.gwPlaces().length > 0;
    return true;
  }
  if (who === 'aragorn') {
    if (this.inPlay('aragorn')) return false;
    const s = this.chars.strider.loc;
    return ['minas-tirith', 'dol-amroth', 'pelargir'].includes(s) && this.ctrl[s] === 'FP';
  }
  return false;
};
P.gwPlaces = function () { return ['fangorn', 'rivendell', 'lorien', 'grey-havens', 'woodland-realm'].filter(r => r === 'fangorn' || this.ctrl[r] === 'FP'); };
P.minionEntry = function (m) {
  if (this.chars[m].loc !== 'out') return false;
  if (!this.payable('SH', 'M').length) return false;
  if (m === 'saruman') return this.atWar('isengard') && this.ctrl.orthanc === 'SH';
  if (m === 'witch-king') return this.atWar('sauron') && this.fpNations().some(n => this.atWar(n)) && this.wkPlaces().length > 0;
  if (m === 'mouth-of-sauron') return (this.fel.mordor !== null || this.fpNations().some(n => this.atWar(n))) && SAURON_SH.some(r => this.ctrl[r] === 'SH');
};
P.wkPlaces = function () { return IDS.filter(r => this.units.some(u => u.loc === r && u.nat === 'sauron' && (u.t === 'r' || u.t === 'e'))); };
P.enterCharacter = async function (who) {
  if (who === 'gandalf-white') {
    const g = this.chars['gandalf-grey'].loc;
    let place = g;
    if (g === 'dead') { const o = await this.choose('FP', 'gwPlace', 'Where does Gandalf the White appear?', this.gwPlaces().map(r => ({ label: rname(r), region: r })), { confirm: true }); place = o.region; }
    this.chars['gandalf-white'].loc = place; this.chars['gandalf-white'].in = this.chars['gandalf-grey'].in;
    if (g !== 'dead') this.chars['gandalf-grey'].loc = 'removed';
    this.msg(`Gandalf the White returns in ${rname(place)}!`, 'FP');
  } else if (who === 'aragorn') {
    const s = this.chars.strider.loc;
    this.chars.aragorn.loc = s; this.chars.aragorn.in = this.chars.strider.in; this.chars.strider.loc = 'removed';
    this.msg(`Aragorn is crowned in ${rname(s)}!`, 'FP');
  } else {
    let place;
    if (who === 'saruman') place = 'orthanc';
    else if (who === 'witch-king') place = (await this.choose('SH', 'wkPlace', 'Where does the Witch-king appear?', this.wkPlaces().map(r => ({ label: rname(r), region: r })), { confirm: true })).region;
    else place = (await this.choose('SH', 'mouthPlace', 'Where does the Mouth of Sauron appear?', SAURON_SH.filter(r => this.ctrl[r] === 'SH').map(r => ({ label: rname(r), region: r })), { confirm: true })).region;
    this.chars[who].loc = place; this.chars[who].in = this.besieged(place) && this.siegeDefender(place) === 'SH';
    this.minionsEntered = true;
    this.msg(`${cname(who)} enters play in ${rname(place)}!`, 'SH');
    if (who === 'witch-king') for (const n of this.fpNations()) this.activate(n, 'witch-king');
  }
  this.emit('units');
};
P.voiceOptions = function () {
  const o = [];
  const sets = ['north-dunland', 'south-dunland', 'orthanc'].filter(r => this.ctrl[r] === 'SH' && !this.hasArmy(r, 'FP', false) && !this.besieged(r));
  if (sets.length && this.reserve('isengard', 'r').length) o.push({ label: `Recruit 1 Isengard Regular in each of ${sets.map(rname).join(', ')}`, v: 'recruit', sets });
  if (this.unitsAt('orthanc', 'SH').filter(u => u.nat === 'isengard' && u.t === 'r').length && this.reserve('isengard', 'e').length) o.push({ label: 'Upgrade up to 2 Regulars in Orthanc to Elites', v: 'upgrade' });
  return o;
};
P.voiceOfSaruman = async function () {
  const o = await this.choose('SH', 'voice', 'Voice of Saruman', this.voiceOptions().concat([BACK]), { confirm: true });
  if (o.back) return 'back';
  if (o.v === 'recruit') { for (const r of o.sets) await this.recruit('isengard', 'r', r); }
  else {
    const rs = this.unitsAt('orthanc', 'SH').filter(u => u.nat === 'isengard' && u.t === 'r').slice(0, 2);
    for (const u of rs) { const e = this.reserve('isengard', 'e')[0]; if (!e) break; e.loc = u.loc; e.in = u.in; this.removeUnit(u); }
    this.msg('Saruman breeds Uruk-hai in Orthanc.', 'SH');
  }
  for (const r of ['north-dunland', 'south-dunland', 'orthanc']) await this.stacking(r, 'SH');
  this.emit('units');
};
