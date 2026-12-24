// The AI's choices for the Lords of Middle-earth expansion (js/lords.js).
import { dist } from './engine.js';
import { shadowMove } from './campaign.js';

// How much each kind of special-die result is worth to a side.
const USE = { FP: { C: 4, M: 3.5, A: 3, E: 2.6, D: 2.5 }, SH: { A: 4, M: 3.8, C: 3, D: 2.4, B: 1 } };
const best = (l, f) => { let b = 0, s = -Infinity; l.forEach((o, i) => { const v = f(o, i); if (v > s) { s = v; b = i; } }); return b; };
const balrogMarch = g => (g.balrogAwake && g.balrogMoves().length ? shadowMove(g, [g.chars.balrog.loc]) : null);
/** The best attack his army can make, or null. */
function balrogFight(g, attackScore) {
  let b = null;
  for (const a of g.balrogAttacks()) { const s = attackScore(g, 'SH', { from: a.r, region: a.t, mode: a.mode, inside: a.inside }); if (s > 0.5 && (!b || s > b)) b = s; }
  return b;
}

/** Score of an action from the expansion; undefined for the rest. */
export function scoreLords(g, side, o, { attackScore }) {
  switch (o.act) {
    case 'lord': return o.who === 'balrog' ? 7.8 : 9.4; // the Balrog hurries the Elves and Dwarves towards war
    case 'fling': return o.t === 'e' ? 6.2 : 6;
    case 'driveBack': return g.chars.balrog.loc === 'moria' ? 0.2 : 6.5;
    case 'wake': return g.unitsAt(g.chars.balrog.loc, 'SH', false).length >= 3 ? 5 : 2;
    case 'balrogAttack': { const s = balrogFight(g, attackScore); return s ? Math.min(9.2, 5.2 + s) : -1; }
    case 'balrogMove': { const m = balrogMarch(g); return m ? Math.min(7.2, 3.2 + m.s / 2) : -1; }
    case 'balrogWalk': return 0.05;
    case 'card': if (o.card === 'sh.lords.17') return !g.balrogAwake || balrogMarch(g) || balrogFight(g, attackScore) ? 4.6 : 0.3;
  }
}

/** The answer to a question from the expansion; undefined for the rest. */
export function decideLords(g, side, q, { corrCost, tileCost, attackScore }) {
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
      const eye = track ? g.box.eyes + g.box.fp : Math.max(1, g.box.eyes / 3);
      return yes(corrCost(F.corruption + eye) - corrCost(F.corruption + tileCost(g, eye)) > 1.2 || F.corruption + eye >= 11);
    }
    case 'ringPick': return best(O, o => ({ narya: 3, nenya: g.inPlay('galadriel') ? 1 : 2, vilya: g.inPlay('elrond') ? 0.5 : 1.5 }[o.ring]));
    case 'getIt': return yes(!(q.tile.value === 'eye' || q.tile.value === 'die' || q.tile.reveal || +q.tile.value >= 2));
    case 'balrogRecruit': return 0;
    case 'balrogDest': { const m = balrogMarch(g), i = m ? O.findIndex(o => o.region === m.to) : -1; return i >= 0 ? i : O.length - 1; }
    case 'balrogWalk': return best(O, o => (o.back ? -99 : -dist(o.region, 'lorien')));
    case 'balrogCard': { // only what it will go through with: backing out would bring the same question again
      const act = balrogFight(g, attackScore) ? 'balrogAttack' : balrogMarch(g) ? 'balrogMove' : null;
      return O.findIndex(o => (act ? o.act === act : o.none));
    }
  }
}
