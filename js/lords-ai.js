// The AI's choices for the Lords of Middle-earth expansion (js/lords.js).
import { CARDS, dist } from './engine.js';
import { shadowMove } from './campaign.js';
import { LORE, GATES, CAPTAIN, NO_GOING_BACK } from './lords-cards.js';
import { GET_IT } from './lords.js';

// How much each kind of special-die result is worth to a side.
const USE = { FP: { C: 4, M: 3.5, A: 3, E: 2.6, D: 2.5 }, SH: { A: 4, M: 3.8, C: 3, D: 2.4, B: 1 } };
const best = (l, f) => { let b = 0, s = -Infinity; l.forEach((o, i) => { const v = f(o, i); if (v > s) { s = v; b = i; } }); return b; };
const balrogMarch = g => (g.balrogAwake && g.balrogMoves().length ? shadowMove(g, [g.chars.balrog.loc]) : null);
/** The best attack his army can make, or null. */
const balrogFight = (g, attackScore) => bestFight(g, g.balrogAttacks(), attackScore);
function bestFight(g, sources, attackScore) {
  let b = null;
  for (const a of sources) { const s = attackScore(g, 'SH', { from: a.r, region: a.t, mode: a.mode, inside: a.inside }); if (s > 0.5 && (!b || s > b)) b = s; }
  return b;
}

const guldurFight = (g, attackScore) => bestFight(g, g.attackSources('SH', false).filter(s => s.r === 'dol-guldur'), attackScore);
// How much the Free Peoples gain by clearing each Shadow card off the table.
const nuisance = (g, id) => ({ [GATES]: g.fel.mordor === null ? 4 : 0, [CAPTAIN]: g.fel.mordor === null ? 4 : 6, [NO_GOING_BACK]: 4, [LORE]: 1.5, [GET_IT]: g.fel.guide === 'gollum' ? 3 : 1, 'sh.character.21': 3.5, 'sh.strategy.03': 3, 'sh.character.15': 2.5, 'sh.character.16': 2, 'sh.character.22': 3 }[id] ?? 2.5);
/** What one of the expansion's cards is worth as an event; undefined for A Balrog is Come!, which is scored as an action. */
export function lordsCardValue(g, id, { recruitGain, attackScore, felDist }) {
  const F = g.fel, track = F.mordor !== null, late = g.smeagolGone || F.guide === 'gollum';
  switch (id) {
    case 'fp.lords.25': return late || g.tableHas('SH', NO_GOING_BACK) ? 0.3 : 6.4;
    case 'fp.lords.26': return (F.corruption >= 3 ? 7 : F.corruption >= 2 ? 5 : 1.5) + (g.tableHas('SH', NO_GOING_BACK) || g.tableHas('SH', GET_IT) ? 1.5 : 0);
    case 'fp.lords.27': return g.table.SH.length ? 1.5 + Math.max(...g.table.SH.map(c => nuisance(g, c))) : 4.6;
    case 'fp.lords.28': return 1.5 + 1.2 * (3 - g.rings.FP);
    case 'fp.lords.s25': return 5.5 + Math.min(3, 4 * recruitGain(g, 'pelargir', 'r', 1));
    case 'fp.lords.s26': return 5;
    case NO_GOING_BACK: return 6.5;
    case LORE: return ['elrond', 'galadriel'].some(c => g.inPlay(c)) ? 4.4 : 2.2;
    case GATES: return track ? 0.2 : 5.6;
    case CAPTAIN: return track ? 8 : 5.8;
    case 'sh.lords.s25': { // a move or an attack with recruits thrown in
      const n = g.unitsAt('dol-guldur', 'SH').filter(u => u.t === 'n').length, m = shadowMove(g, ['dol-guldur']), a = guldurFight(g, attackScore);
      return Math.min(9.3, Math.max(3, a ? 5.2 + a : 0, m ? 3.2 + m.s / 2 : 0) + 0.8 * Math.min(4, Math.max(1, n)));
    }
    case 'sh.lords.s26': return 5.8;
  }
}

/** Score of an action from the expansion; undefined for the rest. */
export function scoreLords(g, side, o, { attackScore, felDist }) {
  switch (o.act) {
    case 'lord': return o.who === 'balrog' ? 7.8 : 9.4; // the Balrog hurries the Elves and Dwarves towards war
    case 'fling': return o.t === 'e' ? 6.2 : 6;
    case 'driveBack': return g.chars.balrog.loc === 'moria' ? 0.2 : 6.5;
    case 'wake': return g.unitsAt(g.chars.balrog.loc, 'SH', false).length >= 3 ? 5 : 2;
    case 'rmLore': return 1.2;
    case 'rmLoreRing': return 0.05;
    case 'rmGates': return g.fel.mordor !== null ? 0.05 : felDist(g, g.fel.loc) - g.fel.progress <= 1 ? 6 : 1.5; // the way into Mordor leads through a Stronghold
    case 'balrogAttack': { const s = balrogFight(g, attackScore); return s ? Math.min(9.2, 5.2 + s) : -1; }
    case 'balrogMove': { const m = balrogMarch(g); return m ? Math.min(7.2, 3.2 + m.s / 2) : -1; }
    case 'balrogWalk': return 0.05;
    case 'card': if (o.card === 'sh.lords.17') return !g.balrogAwake || balrogMarch(g) || balrogFight(g, attackScore) ? 4.6 : 0.3;
  }
}

/** The answer to a question from the expansion; undefined for the rest. */
export function decideLords(g, side, q, { corrCost, tileCost, attackScore, cardValue, recruitGain, P }) {
  const O = q.options, yes = v => O.findIndex(o => o.v === !!v), F = g.fel, track = F.mordor !== null;
  switch (q.kind) {
    case 'specialDie': return best(O, o => {
      const f = o.special.face[0];
      if (f === 'B') return g.balrogAwake && (g.balrogAttacks().length || balrogMarch(g)) ? 4.2 : USE.SH.B;
      return USE[side][f] ?? 0;
    });
    // A Ring spent is one the Shadow can use, so Vilya is for another step of the Fellowship or another muster.
    case 'vilya': return O.findIndex(o => o.v === (q.face === 'C' && !F.revealed && !track ? 'yes' : q.face === 'M' && g.vp('SH') >= 4 ? 'yes' : 'no'));
    case 'nenya': {
      if (q.harmless) return yes(false);
      const eye = track ? g.box.eyes + g.box.fp : Math.max(1, g.box.eyes / 3);
      return yes(corrCost(F.corruption + eye) - corrCost(F.corruption + tileCost(g, eye)) > 1.2 || F.corruption + eye >= 11);
    }
    case 'ringPick': return best(O, o => ({ narya: 3, nenya: g.inPlay('galadriel') ? 1 : 2, vilya: g.inPlay('elrond') ? 0.5 : 1.5 }[o.ring]));
    case 'getIt': return yes(!(q.tile.value === 'eye' || q.tile.value === 'die' || q.tile.reveal || +q.tile.value >= 2));
    case 'balrogRecruit': return 0;
    case 'wind': return best(O, o => (g.table.SH.includes(o.card) ? nuisance(g, o.card) : Math.max(cardValue(g, 'SH', o.card), 3)));
    case 'ringBack': return best(O, o => ({ nenya: g.inPlay('galadriel') ? 3 : 1, vilya: g.inPlay('elrond') ? 2.5 : 1.5, narya: 2 }[o.ring]));
    case 'rangers': return best(O, o => recruitGain(g, o.region, 'r', 1));
    case 'noGoingBack': return best(O, o => (o.none ? -99 : o.card === NO_GOING_BACK ? -7 : -cardValue(g, side, o.card))); // 2 Corruption is worth any card
    case 'gates': return yes(true);
    case 'loreDie': case 'loreFace': {
      const worth = f => (f[0] === 'Y' ? (track ? 4.2 : g.box.eyes < 2 ? 4 : g.box.eyes < 4 ? 2.6 : 1.4) : { AM: 4, A: 3.8, M: 3.6, C: 3.2, E: 2.6 }[f.replace('*', '')] ?? 1.2);
      return best(O, o => (o.back ? -99 : o.none ? -3 : (q.kind === 'loreDie' ? -1 : 1) * worth(o.pip.face)));
    }
    case 'guldur': { // only what it will go through with, as below
      const m = guldurFight(g, attackScore) ? null : O.some(o => o.act === 'move') && shadowMove(g, ['dol-guldur']);
      if (m) P.move = m;
      return Math.max(0, O.findIndex(o => (m ? o.act === 'move' : guldurFight(g, attackScore) ? o.act === 'attack' : o.none)));
    }
    case 'balrogDest': { const m = balrogMarch(g), i = m ? O.findIndex(o => o.region === m.to) : -1; return i >= 0 ? i : O.length - 1; }
    case 'balrogWalk': return best(O, o => (o.back ? -99 : -dist(o.region, 'lorien')));
    case 'balrogCard': { // only what it will go through with: backing out would bring the same question again
      const act = balrogFight(g, attackScore) ? 'balrogAttack' : balrogMarch(g) ? 'balrogMove' : null;
      return O.findIndex(o => (act ? o.act === act : o.none));
    }
  }
}
