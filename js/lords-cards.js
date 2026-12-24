// Lords of Middle-earth: the event cards added to the decks, in games with `lords: 2` or later (js/lords.js has the rest).
// Card texts and rules checked against the MIT-licensed wotr-server project.
import { Game, REG, IDS, CH, CARDS, SH_FACES, FACE, rname } from './engine.js';
import { CARD_FX, recruitable, shPart, fpPart, pickRegion, rec } from './cards.js';
import { SPECIAL_DICE, RING_NAME, GET_IT } from './lords.js';

const P = Game.prototype;
const BACK = { label: '← Back', back: true };
const CT = {
  westernesse: ['Blade of Westernesse', 'Requires a participating Hobbit. Use one hit of your Leader re-roll to eliminate a participating Minion.', [6]],
  gift: ['It Is a Gift', 'Requires the defending Army in the Fellowship’s region. Add 1 to your Combat roll and Leader re-roll.', [3]],
  withdrawal: ['Orderly Withdrawal', 'Requires a Leader or Companion in a field battle or sortie. Before casualties you may cancel one hit. If you do, at the end of the round you must stop attacking, or retreat if defending, if possible.', [6]],
  wall: ['Shield-wall', 'If the opponent scored two or more hits, cancel one.', [6]],
  position: ['Advantageous Position', 'Requires the defending Army inside a Free Peoples Nation. Subtract 1 from the Shadow’s Combat roll (a natural 6 still hits).', [3]],
  fear: ['Fear of Their Masters', 'Requires a participating Minion. Forfeit all your Leadership to add 2 to your Combat roll. Each natural 6 of the Free Peoples’ Combat roll or Leader re-roll scores one more hit on you.', [3]],
  words: ['Words of Power', 'Requires a participating Nazgûl. Cancel one Companion’s Leadership and abilities for this round.', [1]],
  servant: ['Servant of the Shadow', 'Requires a participating Minion. Forfeit a Minion’s Leadership; the Free Peoples roll that many fewer Combat dice, but at least one.', [3]],
  mumakil: ['Mûmakil', 'Requires a participating Southron Elite. Add 1 to your Combat roll. If you then score more hits than the opponent, score one more.', [3, 5]],
  bats: ['Swarm of Bats', 'Cancel the Free Peoples’ Combat card. If they played none, add 1 to your Leader re-roll.', [0]],
};
const FP = 'FP', SH = 'SH';
/** The cards by side and deck. They stay out of loops over CARDS, which mean the base game's. */
export const NEW_CARDS = { FP: { character: [], strategy: [] }, SH: { character: [], strategy: [] } };
export const LORE = 'sh.lords.26', GATES = 'sh.lords.27', CAPTAIN = 'sh.lords.28', NO_GOING_BACK = 'sh.lords.25';
function card(id, side, type, title, text, combat, can, play) {
  const [ct, ctext, init] = CT[combat], deck = type === 'C' ? 'character' : 'strategy';
  Object.defineProperty(CARDS, id, { value: { id, title, side, deck, type, text, ct, ctext, init }, enumerable: false });
  CARD_FX[id] = { can, play }; NEW_CARDS[side][deck].push(id);
}
P.lordsCards = (side, deck) => NEW_CARDS[side][deck];
/** Hits from an event: Nazgûl and characters outlive their army, unlike in battle. */
async function eventAttack(g, part, title) {
  const r = part.region, u = new Set(g.part(part).filter(x => x.t !== 'n').map(x => x.id));
  await g.extraAttack({ ...part, u, c: new Set() }, 3, 5, title);
  g.cleanup(r); g.checkCapture(r, part.side === SH ? FP : SH); g.emit('units');
}
const own = (g, side, r) => (side === SH ? shPart : fpPart)(g, r);

// ---------------- Free Peoples ----------------
card('fp.lords.25', FP, 'C', 'You Know the Way There', 'Add two more Sméagol tiles to the Hunt Pool.', 'westernesse', () => true, g => {
  g.hunt.pool.push(...[3, 4].map(n => ({ id: `lords.smeagol.${n}`, value: '0', reveal: false, stop: false, name: 'Sméagol' })));
  g.msg('Two more Sméagol tiles join the Hunt Pool.', FP); g.emit('hunt');
});
card('fp.lords.26', FP, 'C', 'Safe Paths in the Dark', 'Heal 1 Corruption. Discard We Shall Get It or We Won’t Go Back if either is in play.', 'gift',
  g => g.fel.corruption > 0 || g.tableHas(SH, GET_IT) || g.tableHas(SH, NO_GOING_BACK),
  async g => { if (g.fel.corruption > 0) await g.corrupt(-1); g.discardTable(SH, GET_IT); g.discardTable(SH, NO_GOING_BACK); });
card('fp.lords.27', FP, 'C', 'Wind from the West', 'Discard one Shadow card from the table. If there is none, look at the Shadow’s hand and discard one card from it.', 'withdrawal',
  g => g.table.SH.length + g.hands.SH.length > 0,
  async g => {
    const onTable = g.table.SH.length > 0, ids = onTable ? g.table.SH : g.hands.SH;
    if (!onTable) g.trail = []; // having seen their hand, there is no going back
    const o = await g.choose(FP, 'wind', onTable ? 'Discard which Shadow card from the table?' : 'The Shadow’s hand: discard which card?', ids.map(id => ({ label: `Discard ${CARDS[id].title}`, card: id })), { confirm: true });
    if (onTable) g.discardTable(SH, o.card); else { g.discardCard(SH, o.card); g.msg(`${CARDS[o.card].title} is discarded from the Shadow’s hand.`, FP); }
  });
card('fp.lords.28', FP, 'C', 'Three Rings for the Elven-Kings', 'Roll three dice. For each 5 or 6 take back a used Elven Ring of your choice: first those out of play, then those the Shadow holds.', 'withdrawal',
  g => Object.values(g.ringSet).some(s => s !== FP),
  async g => {
    const roll = [g.die(), g.die(), g.die()]; let n = roll.filter(v => v >= 5).length;
    g.msg(`Three Rings for the Elven-Kings: rolled ${roll.join(' ')}.`, FP); g.emit('roll', { kind: 'extra', rolls: roll });
    while (n-- > 0) {
      const from = s => Object.keys(g.ringSet).filter(r => g.ringSet[r] === s), l = from('gone').length ? from('gone') : from(SH);
      const o = await g.choose(FP, 'ringBack', 'Take back which Ring?', l.map(r => ({ label: RING_NAME[r], ring: r }))); if (!o) break;
      if (g.ringSet[o.ring] === SH) g.rings.SH--;
      g.ringSet[o.ring] = FP; g.rings.FP++; g.msg(`The Free Peoples take back ${RING_NAME[o.ring]}.`, FP);
    }
    g.emit('dice');
  });
const COAST = ['pelargir', 'lossarnach', 'lamedon'];
card('fp.lords.s25', FP, 'M', 'Every Little Is a Gain', 'Recruit a Gondor Regular in each of Pelargir, Lossarnach and Lamedon. Then draw a Strategy card.', 'wall',
  g => g.decks.FPs.length > 0 || COAST.some(r => recruitable(g, FP, r)),
  async g => {
    let l = COAST.filter(r => recruitable(g, FP, r)); const n = g.reserve('gondor', 'r').length;
    if (n < l.length) l = (await g.pickMany(FP, 'coast', `Only ${n} Gondor Regular${n === 1 ? ' is' : 's are'} left: recruit where?`, l.map(r => ({ label: rname(r), region: r })), { min: n, max: n })).map(o => o.region);
    for (const r of l) { await g.recruit('gondor', 'r', r); await g.stacking(r, FP); }
    await g.draw(FP, 'strategy'); await g.enforceHand(FP);
  });
const northward = r => REG[r].nation === 'north' || REG[r].adj.some(a => REG[a].nation === 'north');
const rangerTargets = g => IDS.filter(r => northward(r) && (g.hasArmy(r, SH) || g.hasArmy(r, SH, true)));
card('fp.lords.s26', FP, 'A', 'Rangers of the North', 'Roll three dice against a Shadow Army in or next to the North; each 5 or 6 hits. Then recruit a North unit and a North Leader in a free region of the North next to it.', 'position',
  g => rangerTargets(g).length > 0,
  async g => {
    const at = await pickRegion(g, FP, 'cardTarget', 'The Rangers attack the Army in…', rangerTargets(g));
    await eventAttack(g, own(g, SH, at), 'Rangers of the North');
    const to = REG[at].adj.filter(r => REG[r].nation === 'north' && recruitable(g, FP, r) && !g.besieged(r));
    if (!to.length || !['r', 'e'].some(t => g.reserve('north', t).length)) return;
    const r = await pickRegion(g, FP, 'rangers', 'Recruit a unit and a Leader in…', to);
    await g.recruit('north', 'l', r); await rec(g, FP, 'north', r); g.cleanup(r);
  });

// ---------------- Shadow ----------------
card(NO_GOING_BACK, SH, 'C', 'We Won’t Go Back', 'Play on the table if Sméagol is the Guide; discard it when he no longer is. When a Sméagol tile is drawn in the Hunt, you may discard a Character card from your hand, or this card, to add 2 Corruption.', 'fear',
  g => g.fel.guide === 'smeagol', () => 'table');
card(LORE, SH, 'C', 'The Lore of the Elven Rings', 'Play on the table. If a Keeper’s die shows an Eye, you may change one die of your Action roll before the first action. The Free Peoples can discard this for a Will of the West, or any die and an Elven Ring.', 'fear', () => true, () => 'table');
card(GATES, SH, 'C', 'The Gates Are Closed', 'Play on the table. If the Fellowship is declared or revealed at, or on a road through, a Shadow Stronghold, you may discard this for an extra Hunt tile; an Eye has no effect and Reveal is ignored. The Free Peoples can discard this for a Will of the West, or a Character die if Gandalf the Grey or Gollum is the Guide.', 'words', () => true, () => 'table');
card(CAPTAIN, SH, 'C', 'Captain of Despair', 'Play on the table if the Witch-king is in play and Gollum is not the Guide. From your next action, each Character die you use joins the Hunt Box as an Eye. Discard if the Fellowship is declared in a Free Peoples Stronghold or the conditions no longer hold.', 'servant',
  g => g.inPlay('witch-king') && g.fel.guide !== 'gollum', () => 'table');
const DG = 'dol-guldur';
const wraithLead = g => g.unitsAt(DG, SH).filter(u => u.t === 'n').length + (g.chars['witch-king'].loc === DG ? CH['witch-king'].leadership : 0);
card('sh.lords.s25', SH, 'A', 'Shadow of Dol Guldur', 'Requires a Nazgûl in Dol Guldur. Recruit a Sauron Regular there for each point of Nazgûl Leadership, up to 5. You may then move or attack with that Army.', 'mumakil',
  g => wraithLead(g) > 0,
  async g => {
    if (recruitable(g, SH, DG)) {
      const inside = g.siegeDefender(DG) === SH, room = (inside ? 5 : 10) - g.armyN(g.unitsAt(DG, SH, inside));
      await g.recruit('sauron', 'r', DG, Math.max(0, Math.min(5, room, wraithLead(g))));
    }
    const here = s => s.r === DG;
    while (true) {
      const units = g.unitsAt(DG, SH, false).filter(u => u.t === 'r' || u.t === 'e');
      const dests = units.length ? g.armyDests(SH, DG, units.slice(0, 1)) : [], fights = g.attackSources(SH, false).some(here);
      if (!dests.length && !fights) return;
      const o = await g.choose(SH, 'guldur', 'Shadow of Dol Guldur: then…', [{ label: 'Nothing more', none: true }, dests.length && { label: 'Move the Army', act: 'move' }, fights && { label: 'Attack with the Army', act: 'attack' }].filter(Boolean), { confirm: true });
      if (o.none) return;
      if (o.act === 'attack') { if (await g.attackAction(SH, false, here) !== 'back') return; continue; }
      const grp = await g.pickArmy(SH, DG, 'Which units move from Dol Guldur?'); if (!grp) continue;
      const to = g.armyDests(SH, DG, grp.units); if (!to.length) continue;
      const d = await g.choose(SH, 'armyDest', 'Move to', to.map(t => ({ label: rname(t), region: t, from: DG })).concat([BACK]), { confirm: true });
      if (d.back) continue;
      g.moveGroup(SH, grp, DG, d.region); await g.stacking(d.region, SH); return;
    }
  });
const sauronHold = r => REG[r].nation === 'sauron' && REG[r].settlement === 'Stronghold';
const madTargets = g => IDS.filter(r => (sauronHold(r) || REG[r].adj.some(sauronHold)) && (g.hasArmy(r, FP) || g.hasArmy(r, FP, true)));
card('sh.lords.s26', SH, 'A', 'Madness and Horror', 'Requires Sauron At War. Roll three dice against a Free Peoples Army in or next to a Sauron Stronghold; each 5 or 6 hits. Then recruit two Sauron Regulars in a free region next to it, or in the same region if it is besieged in that Stronghold.', 'bats',
  g => g.atWar('sauron') && madTargets(g).length > 0,
  async g => {
    const at = await pickRegion(g, SH, 'cardTarget', 'Madness and Horror strike the Army in…', madTargets(g)), part = own(g, FP, at), siege = part.inside && sauronHold(at);
    await eventAttack(g, part, 'Madness and Horror');
    const to = siege ? [at] : REG[at].adj.filter(r => recruitable(g, SH, r) && !g.besieged(r));
    if (!to.length || !g.reserve('sauron', 'r').length) return;
    const r = await pickRegion(g, SH, 'cardTarget', 'Recruit two Regulars in…', to);
    await g.recruit('sauron', 'r', r, 2); await g.stacking(r, SH); g.checkCapture(r, SH);
  });

// ---------------- while they lie on the table ----------------
/** Discard the cards whose conditions no longer hold. */
P.checkLordsTable = function () {
  if (this.fel.guide === 'gollum' || !this.inPlay('witch-king')) this.discardTable(SH, CAPTAIN);
  if (this.fel.guide !== 'smeagol') this.discardTable(SH, NO_GOING_BACK);
};
/** We Won't Go Back: a Sméagol tile was drawn. */
P.offerNoGoingBack = async function () {
  if (!this.tableHas(SH, NO_GOING_BACK) || this.fel.guide !== 'smeagol') return;
  const l = this.hands.SH.filter(id => CARDS[id].deck === 'character');
  const o = await this.choose(SH, 'noGoingBack', 'Sméagol’s tile was drawn. Discard a card to add 2 Corruption?', [{ label: 'No, keep them', none: true }, { label: 'Discard We Won’t Go Back', card: NO_GOING_BACK }, ...l.map(id => ({ label: `Discard ${CARDS[id].title}`, card: id }))], { confirm: true });
  if (o.none) return;
  if (o.card === NO_GOING_BACK) this.discardTable(SH, o.card); else { this.discardCard(SH, o.card); this.msg('The Shadow discards a Character card: We Won’t Go Back!', SH); }
  await this.corrupt(2);
};
/** The Gates Are Closed. `exposed`: the Fellowship was at, or passed through, a Shadow Stronghold. */
P.offerGates = async function (exposed) {
  if (!exposed || !this.tableHas(SH, GATES) || !await this.yesno(SH, 'gates', 'Discard The Gates Are Closed for an extra Hunt tile?')) return;
  this.discardTable(SH, GATES); await this.huntTile({ source: 'gates', ignoreReveal: true });
};
/** Lore of the Elven Rings: a Keeper's die showed an Eye, so the Shadow may change one die it rolled. `eyes`: ordinary Eyes rolled. */
P.offerLore = async function (eyes) {
  if (!this.tableHas(SH, LORE) || !this.rolledSpecial.FP.some(d => d.face[0] === 'Y')) return;
  const dice = this.dice.SH.map(d => ({ d, k: d.sp, face: d.sp ? d.face : d.f })), u = this.usedSpecial.SH;
  if (eyes > 0) dice.push({ face: 'Y' });
  if (u && u.face[0] === 'Y') dice.push({ k: u.k, face: u.face });
  if (!dice.length) return;
  const name = x => (x.k ? `${SPECIAL_DICE[x.k].name}: ` : '') + FACE[x.face.replace('*', '')];
  while (true) {
    const a = await this.choose(SH, 'loreDie', 'The Lore of the Elven Rings: change which die?', [{ label: 'Keep them all', none: true }, ...dice.map(x => ({ label: name(x), pip: { k: x.k, face: x.face }, x: dice.indexOf(x) }))], { confirm: true });
    if (a.none) return;
    const x = dice[a.x], faces = [...new Set(x.k ? SPECIAL_DICE[x.k].faces : SH_FACES)].filter(f => f !== x.face);
    const b = await this.choose(SH, 'loreFace', 'Change it to', faces.map(f => ({ label: FACE[f.replace('*', '')] + (f === 'Y' || f === 'Y*' ? ' (to the Hunt Box)' : ''), pip: { k: x.k, face: f }, face: f })).concat([BACK]), { confirm: true });
    if (b.back) continue;
    const eye = b.face[0] === 'Y';
    if (x.d) this.dice.SH.splice(this.dice.SH.indexOf(x.d), 1); else this.box.eyes--;
    if (eye) this.box.eyes++; else this.dice.SH.push(x.k ? { f: b.face[0], used: false, sp: x.k, face: b.face } : { f: b.face, used: false });
    if (x.k) u.face = b.face;
    this.msg(`The Lore of the Elven Rings: ${name(x)} becomes ${FACE[b.face.replace('*', '')]}.`, SH);
    this.emit('dice'); this.emit('hunt'); return;
  }
};
/** What the Free Peoples can do about the cards on the table. */
P.lordsRemovals = function () {
  const o = [], add = (label, act, need) => { if (this.payable(FP, need).length) o.push({ label, act, need }); };
  if (this.tableHas(SH, LORE)) {
    add('Remove The Lore of the Elven Rings', 'rmLore', 'W');
    if (this.rings.FP > 0 && !this.ringUsed.FP) add('Remove The Lore of the Elven Rings with an Elven Ring', 'rmLoreRing', 'any');
  }
  if (this.tableHas(SH, GATES)) add('Remove The Gates Are Closed', 'rmGates', ['gandalf-grey', 'gollum'].includes(this.fel.guide) ? 'C' : 'W');
  return o;
};
P.lordsRemove = async function (act) {
  if (act === 'rmLoreRing') { this.ringUsed.FP = true; this.rings.FP--; this.rings.SH++; await this.passRing(FP); }
  this.discardTable(SH, act === 'rmGates' ? GATES : LORE);
};
