// Heuristic AI that can play either side.
import { REG, IDS, CH, CARDS, other, sideOf, dist, within } from './engine.js';
import { CARD_FX } from './cards.js';
import { shadowMove, shadowAttackScore, shadowMusterScore, nazgulPlan, marching, pressOn, cardArmyScore, cardDestScore } from './campaign.js';

const army = u => u.t === 'r' || u.t === 'e';
const SH_STRONG = ['barad-dur', 'dol-guldur', 'minas-morgul', 'morannon', 'moria', 'mount-gundabad', 'orthanc', 'umbar'];
const MORDOR_GATES = ['minas-morgul', 'morannon'];
const HOME = { strider: 'minas-tirith', boromir: 'minas-tirith', gimli: 'erebor', legolas: 'woodland-realm', 'gandalf-grey': 'fangorn', merry: 'edoras', pippin: 'minas-tirith', 'gandalf-white': 'edoras', aragorn: 'minas-tirith' };

function pow(g, r, side, inside = null) {
  const us = g.unitsAt(r, side, inside);
  const n = g.armyN(us); if (!n) return 0;
  const e = us.filter(u => u.t === 'e').length;
  const l = Math.min(2, g.leadership(us, g.charsAt(r, side, inside)));
  return n + e * 0.5 + l * 0.4;
}
function felDist(g, r) { return Math.min(...MORDOR_GATES.map(m => dist(r, m))); }
function danger(g, r) { // how dangerous region r is for the Fellowship to be known in
  let d = 0;
  if (g.isStronghold(r) && g.ctrl[r] === 'SH') d += 3;
  if (g.hasArmy(r, 'SH')) d += 1.5;
  if (g.unitsAt(r, 'SH').some(u => u.t === 'n') || g.chars['witch-king'].loc === r) d += 1.5;
  return d;
}
function rand(g) { if (!g._airng) { let a = (g.seed * 7919 + 13) | 0; g._airng = () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; } return g._airng(); }
function plan(g, side) { g._ai = g._ai || { FP: {}, SH: {} }; return g._ai[side]; }

// ---------- strategic evaluations ----------
function shTargets(g) { return IDS.filter(r => REG[r].settlement && ['City', 'Stronghold'].includes(REG[r].settlement) && REG[r].owner === 'FP' && g.ctrl[r] === 'FP'); }
function bestMove(g, side, allowed = null, justArrived = null) {
  if (side === 'SH') return shadowMove(g, allowed, justArrived);
  let best = null;
  for (const r of g.armyMoveSources(side, false)) {
    if (allowed && !allowed.includes(r)) continue;
    const us = g.unitsAt(r, side, false).filter(army);
    if (!us.length) continue;
    const myP = pow(g, r, side, false);
    for (const d of g.armyDests(side, r, us)) {
      const s = fpMoveScore(g, r, d, myP, us);
      if (s > 0 && (!best || s > best.s)) best = { from: r, to: d, s };
    }
  }
  return best;
}
function fpMoveScore(g, r, d, myP, us) {
  if (us.length + g.armyN(g.unitsAt(d, 'FP', false)) > 10) return -1;
  // reinforce threatened friendly strongholds / cities
  const threatAt = x => Math.max(0, ...REG[x].adj.map(a => pow(g, a, 'SH', false)));
  const isHold = x => ['City', 'Stronghold'].includes(REG[x].settlement) && g.ctrl[x] === 'FP';
  let s = -1;
  if (isHold(d) && threatAt(d) > pow(g, d, 'FP') && !isHold(r)) s = 4 + threatAt(d) - pow(g, d, 'FP');
  if (isHold(r) && threatAt(r) > 0) return -1;
  // capture empty shadow settlements
  if (REG[d].settlement && g.ctrl[d] === 'SH' && !g.unitsAt(d, 'SH').length && threatAt(d) < myP) s = Math.max(s, 5 + (REG[d].vp || 0) * 3);
  // flee from overwhelming threat in the open
  if (!isHold(r) && threatAt(r) > myP * 1.5 && isHold(d)) s = Math.max(s, 5);
  return s;
}
function attackScore(g, side, o) {
  if (side === 'SH') return shadowAttackScore(g, o);
  const fromInside = !!o.inside;
  const my = g.unitsAt(o.from, side, fromInside).filter(u => army(u) && g.atWar(u.nat));
  const mp = g.armyN(my) + my.filter(u => u.t === 'e').length * 0.5 + Math.min(2, g.leadership(g.unitsAt(o.from, side, fromInside), g.charsAt(o.from, side, fromInside))) * 0.4;
  const dIn = o.mode === 'siege';
  const ep = pow(g, o.region, other(side), dIn);
  if (!ep) return -1;
  let s;
  if (o.mode === 'siege') s = mp - ep * 1.6;
  else if (REG[o.region].settlement === 'City' || REG[o.region].settlement === 'Fortification') s = mp - ep * 1.25;
  else s = mp - ep;
  s -= 1.5;
  if (REG[o.region].settlement && g.ctrl[o.region] !== side) s += (REG[o.region].vp || 0) * 1.2;
  return s;
}
function bestAttack(g, side, leader) {
  let best = null;
  for (const a of g.attackSources(side, leader)) {
    const o = { from: a.r, region: a.t, mode: a.mode, inside: a.inside };
    if (side === 'SH' && g.shadowBlocked(a.t)) continue;
    const s = attackScore(g, side, o);
    if (s > 0.5 && (!best || s > best.s)) best = { ...o, s };
  }
  return best;
}
function cardValue(g, side, id) {
  const c = CARDS[id]; const fx = CARD_FX[id];
  if (!fx || !fx.can(g, side)) return -1;
  const F = g.fel;
  if (side === 'FP') {
    if (['fp.character.09', 'fp.character.12'].includes(id)) return F.corruption >= 3 ? 7 : 2;
    if (id === 'fp.character.10') return F.corruption >= 2 ? 5 : 1;
    if (id === 'fp.character.13') return 2;
    if (['fp.character.11', 'fp.character.15', 'fp.character.16', 'fp.character.17', 'fp.strategy.04', 'fp.strategy.07'].includes(id)) return 3;
    if (c.deck === 'strategy' && c.type === 'M') return 6;
    if (id === 'fp.strategy.08') return 6;
    if (['fp.strategy.02', 'fp.strategy.03'].includes(id)) return 6;
    if (id.startsWith('fp.character.0') && +id.slice(-2) <= 8) return 5;
    return 4.5;
  }
  if (['sh.character.12', 'sh.character.13', 'sh.character.14'].includes(id)) return 7;
  if (['sh.character.05', 'sh.character.06', 'sh.character.07', 'sh.character.08'].includes(id)) return 5.5;
  if (['sh.character.09', 'sh.character.10', 'sh.character.11'].includes(id)) return 4;
  if (id === 'sh.character.18') return 3;
  if (c.deck === 'strategy' && c.type === 'M') return 6;
  if (['sh.character.20', 'sh.strategy.02'].includes(id)) return 7;
  return 4.5;
}

// ---------- action choice ----------
function scoreAction(g, side, o) {
  const F = g.fel, P = plan(g, side);
  switch (o.act) {
    case 'pass': return 0.6;
    case 'skip': return 0.1;
    case 'ring': return 0;
    case 'draw': return g.hands[side].length >= 5 ? 0.5 : 2.5 + (o.deck === 'strategy' ? 0.2 : 0);
    case 'card': return cardValue(g, side, o.card);
    case 'enter': return 9.5;
    case 'voice': return 6;
    case 'rmPalantir': case 'rmDenethor': return 3;
    case 'rmTable': return 3;
    case 'moveFel': {
      if (F.mordor !== null) return F.corruption + Math.max(0, g.box.eyes + g.box.fp) >= 11 ? 1 : 8.5;
      const moves = g.box.fp;
      let s = 8.4 - moves * 2;
      if (g.box.eyes >= 4) s -= 1.5;
      if (F.corruption >= 8 && g.box.eyes >= 3) s -= 3;
      return s;
    }
    case 'hide': return 9;
    case 'separate': { const p = sepPlan(g); return p ? 6.5 : -1; }
    case 'moveComp': { const p = compMovePlan(g); return p ? 5 : -1; }
    case 'moveNaz': { const p = nazPlan(g); return p ? 4.2 : -1; }
    case 'politics': {
      const ns = o.amb ? g.ambassadorNations() : g.politicsNations(side, false);
      if (!ns.length) return -1;
      if (side === 'SH') return 7.5;
      return 5.2;
    }
    case 'recruit': {
      const ch = g.musterChoices(side, null); if (!ch.length) return -1;
      // A die that could also move armies is only for recruiting when there is nothing to march with.
      if (side === 'SH') return g.dice.SH[g.payable('SH', 'M')[0]].f === 'AM' ? 4.8 : 6.3;
      return (fpThreatened(g).length ? 6.5 : 4);
    }
    case 'move': {
      const b = bestMove(g, side); if (!b) return -1;
      if (o.leader && !g.hasLeaderFor(side, b.from)) return -1;
      P.move = b; return Math.min(7, 3 + b.s / 2) - (o.leader ? 0.6 : 0);
    }
    case 'attack': {
      const b = bestAttack(g, side, o.leader); if (!b) return -1;
      P.attack = b; return Math.min(9, 5 + b.s) - (o.leader ? 0.4 : 0);
    }
  }
  return 1;
}
function fpThreatened(g) { return IDS.filter(r => ['City', 'Stronghold'].includes(REG[r].settlement) && g.ctrl[r] === 'FP' && REG[r].adj.some(a => pow(g, a, 'SH', false) > pow(g, r, 'FP'))); }
function sepPlan(g) {
  const f = g.fellowship(); if (!f.length || g.fel.mordor !== null) return null;
  if (g.turn < 3) return null;
  if (f.length <= 3) return null;
  const reach = c => dist(g.fel.loc, HOME[c]) <= g.fel.progress + g.level(c);
  const order = ['strider', 'boromir', 'legolas', 'gimli', 'gandalf-grey'].filter(c => f.includes(c) && c !== g.fel.guide && g.ctrl[HOME[c]] === 'FP' && reach(c));
  if (order.length) return [order[0]];
  if (f.length >= 6 && g.turn >= 5) { const c = ['boromir', 'legolas', 'gimli'].find(x => f.includes(x) && x !== g.fel.guide); if (c) return [c]; }
  return null;
}
function compMovePlan(g) {
  for (const c of g.movableCompanions()) {
    const h = HOME[c]; const r = g.chars[c].loc;
    if (h && r !== h && dist(r, h) < 99 && g.ctrl[h] === 'FP') return c;
  }
  return null;
}
function nazPlan(g) {
  const F = g.fel;
  const hunt = F.mordor === null && REG[F.loc] && !g.unitsAt(F.loc, 'SH').some(u => u.t === 'n') && g.nazgulDest().includes(F.loc) ? F.loc : null;
  return nazgulPlan(g, hunt);
}

// ---------- the agent ----------
export function aiAgent(g, side, q) {
  try { return decide(g, side, q); } catch (e) { console.error('AI error', q.kind, e); return q.type === 'many' ? q.items.map((_, i) => i).slice(0, Math.max(q.min, 1)) : 0; }
}
const idx = (q, pred) => { const i = q.options.findIndex(pred); return i < 0 ? 0 : i; };
const yes = (q, v) => idx(q, o => o.v === !!v);
function argmax(q, f) { let bi = 0, bs = -Infinity; q.options.forEach((o, i) => { const s = f(o, i); if (s > bs) { bs = s; bi = i; } }); return bi; }

function decide(g, side, q) {
  const F = g.fel, P = plan(g, side);
  if (q.type === 'many') return decideMany(g, side, q);
  const O = q.options;
  switch (q.kind) {
    case 'action': return argmax(q, o => scoreAction(g, side, o) + rand(g) * 0.3);
    case 'discard': return argmax(q, o => -cardValue(g, side, o.card) - (CARD_FX[o.card] && CARD_FX[o.card].can(g, side) ? 1 : 0));
    case 'huntAlloc': {
      let n = 1;
      if (F.mordor !== null || felDist(g, F.loc) <= 3) n = 2;
      if (F.mordor !== null && F.corruption >= 6) n = 3;
      return argmax(q, o => -Math.abs(o.n - n));
    }
    case 'fellowshipPhase': {
      if (O.some(o => o.act === 'mordor')) return idx(q, o => o.act === 'mordor');
      const d = O.find(o => o.act === 'declare');
      if (d) {
        const best = bestDeclare(g);
        if (best && (MORDOR_GATES.includes(best) || F.progress >= 3 || (F.corruption > 0 && healHere(g, best)))) { P.declare = best; return idx(q, o => o.act === 'declare'); }
      }
      return idx(q, o => o.act === 'done');
    }
    case 'declare': return idx(q, o => o.region === (P.declare || bestDeclare(g)));
    case 'revealRoute': return 0; // The engine lists the shortest remaining route first.
    case 'revealMove': return argmax(q, o => -felDist(g, o.region) - danger(g, o.region) * 2);
    case 'guide': return argmax(q, o => ({ 'gandalf-grey': 3, strider: 2 }[o.char] || 0));
    case 'huntDamage': {
      const dmg = +(q.prompt.match(/damage (\d+)/) || [0, 0])[1];
      const after = F.corruption + dmg;
      if (O.some(o => o.v === 'gollum') && F.progress <= 1) return idx(q, o => o.v === 'gollum');
      if (O.some(o => o.v === 'hobbit') && dmg >= 1) return idx(q, o => o.v === 'hobbit');
      const n = g.fellowship().length;
      if (after >= 12 && O.some(o => o.v === 'random')) return idx(q, o => o.v === 'random');
      if (n >= 2 && O.some(o => o.v === 'random') && (dmg >= 2 || after >= 6)) return idx(q, o => o.v === 'random');
      return idx(q, o => o.v === 'ring');
    }
    case 'staff': case 'mithril': case 'reduce': return yes(q, true);
    case 'crebain': case 'balrog': case 'worn': case 'sorcerer': case 'whiteRider': case 'gandalfDraw': return yes(q, true);
    case 'cardOpt': return O.length > 1 ? (O[0].v === 0 ? O.length - 1 : 0) : 0;
    case 'compPick': {
      const c = compMovePlan(g);
      const i = O.findIndex(o => o.char === c);
      if (i >= 0) return i;
      return idx(q, o => o.done || o.back);
    }
    case 'compDest': {
      const grp = (q.prompt.match(/(?:do|Move) (.+?) (?:go|to)/) || [])[1] || '';
      const who = Object.keys(HOME).find(c => grp.includes(CH[c] ? CH[c].title : '???'));
      const h = who ? HOME[who] : 'minas-tirith';
      return argmax(q, o => -dist(o.region, h) - danger(g, o.region) - (g.besieged(o.region) ? 5 : 0));
    }
    case 'nazPick': {
      // One die moves every Nazgûl, so keep flying them until none is needed elsewhere.
      const p = nazPlan(g);
      const i = p ? O.findIndex(o => o.who === 'naz' && o.region === p.from) : -1;
      P.naz = i >= 0 ? p : null;
      return i >= 0 ? i : idx(q, o => o.done || o.back);
    }
    case 'nazCount': return P.naz ? Math.min(P.naz.k, O.length) - 1 : 0;
    case 'nazDest': {
      if (P.naz && O.some(o => o.region === P.naz.to)) return idx(q, o => o.region === P.naz.to);
      return argmax(q, o => pow(g, o.region, 'SH', false));
    }
    case 'armySrc': {
      const byCard = !O.some(o => o.back || o.done);
      if (side === 'SH' && byCard) { P.move = null; const i = argmax(q, o => cardArmyScore(g, o.region)); P.cardFrom = O[i].region; return i; }
      const second = O.some(o => o.done);
      if (!second && P.move && O.some(o => o.region === P.move.from)) return idx(q, o => o.region === P.move.from);
      const b = bestMove(g, side, O.map(o => o.region), second ? P.lastTo : null);
      if (b && O.some(o => o.region === b.from)) { P.move = b; return idx(q, o => o.region === b.from); }
      const d = O.findIndex(o => o.done); if (d >= 0) return d;
      return argmax(q, o => (o.region ? pow(g, o.region, side, false) : -99));
    }
    case 'armyDest': {
      const m = P.move; P.move = null; P.lastTo = m && m.to;
      if (m && O.some(o => o.region === m.to)) return idx(q, o => o.region === m.to);
      if (side === 'SH') return argmax(q, o => cardDestScore(g, o.from || P.cardFrom, o.region));
      return argmax(q, o => (['City', 'Stronghold'].includes(REG[o.region].settlement) && g.ctrl[o.region] === 'FP' ? 3 : 0) - Math.max(0, ...REG[o.region].adj.map(a => pow(g, a, 'SH', false))) * 0.3);
    }
    case 'attack': {
      const a = P.attack; P.attack = null;
      if (a) { const i = O.findIndex(o => o.from === a.from && o.region === a.region && o.mode === a.mode); if (i >= 0) return i; }
      return argmax(q, o => (o.back ? -0.5 : attackScore(g, side, o)));
    }
    case 'muster': case 'muster2': return argmax(q, o => musterScore(g, side, o));
    case 'politics': return argmax(q, o => (o.back ? -9 : politicsScore(g, side, o.nat)));
    case 'recType': return idx(q, o => o.t === 'e') >= 0 && O.some(o => o.t === 'e') ? idx(q, o => o.t === 'e') : 0;
    case 'gwPlace': return idx(q, o => o.region === 'fangorn');
    case 'wkPlace': case 'mouthPlace': return argmax(q, o => pow(g, o.region, 'SH') - Math.min(99, ...shTargets(g).map(t => dist(o.region, t))) * 0.3);
    case 'voice': return 0;
    case 'drawDeck': return 0;
    case 'stack': return idx(q, o => /Regular/.test(o.label));
    case 'shelter': {
      const B = g._battle; if (!B) return yes(q, side === 'FP');
      const atk = pow(g, B.A.region, B.A.side, B.A.inside), mine = pow(g, B.at, side, false);
      return yes(q, side === 'FP' ? atk > mine * 0.9 : atk > mine * 1.5);
    }
    case 'siegeContinue': return pressOn(g, g._battle) > 0.15 ? 1 : 0;
    case 'continue': return yes(q, pressOn(g, g._battle) > -0.1);
    case 'retreat': {
      // defender: stay unless badly outnumbered
      return idx(q, o => o.stay);
    }
    case 'advance': return yes(q, !(side === 'SH' && g.besieged(g._battle.from))); // never abandon a siege
    case 'casualty': return O[0].auto ? 0 : 0;
    case 'combatCard': {
      let best = 0, bs = 0;
      O.forEach((o, i) => { if (o.none) return; const v = 6 - cardValue(g, side, o.card) + (o.table ? 3 : 0); if (v > bs) { bs = v; best = i; } });
      return bs >= 1.5 ? best : idx(q, o => o.none);
    }
    case 'heroicDeath': return idx(q, o => o.unit !== undefined) >= 0 && O.some(o => o.unit !== undefined) ? idx(q, o => o.unit !== undefined) : 0;
    case 'dread': return O.length - 1;
    case 'relentless': return Math.min(1, O.length - 1);
    case 'onslaught': return Math.min(1, O.length - 1);
    case 'recCount': return 0;
    case 'lure': return g.fel.corruption >= 6 ? 0 : 1;
    case 'freeCard': return O.length > 1 ? 1 : 0;
    case 'cruelWeather': return argmax(q, o => felDist(g, o.region) + danger(g, o.region));
    case 'cardTarget': return argmax(q, o => {
      if (!o.region) return 0;
      const enemy = pow(g, o.region, other(side));
      return side === 'SH' && !enemy ? shadowMusterScore(g, { region: o.region, t: 'r' }) - 10 : enemy; // strike an enemy, or muster near the front
    });
    case 'tableDiscard': return 0;
    case 'ringDie': return O.length - 1;
    case 'ringFace': return 0;
    case 'killMinion': case 'words': return 0;
  }
  // generic fallback: first option that isn't Back
  const i = O.findIndex(o => !o.back && !o.none); return i < 0 ? 0 : i;
}
function healHere(g, r) { return ['City', 'Stronghold'].includes(REG[r].settlement) && REG[r].owner === 'FP' && g.ctrl[r] === 'FP'; }
function bestDeclare(g) {
  const F = g.fel; if (!REG[F.loc]) return null;
  const gates = MORDOR_GATES.filter(m => dist(F.loc, m) <= F.progress);
  if (gates.length) return gates.sort((a, b) => danger(g, a) - danger(g, b))[0];
  let best = null, bs = -Infinity;
  for (const r of within(F.loc, F.progress)) {
    const s = -felDist(g, r) * 2 - danger(g, r) * 2 + (healHere(g, r) && F.corruption > 0 ? 3 : 0);
    if (s > bs) { bs = s; best = r; }
  }
  return best;
}
function musterScore(g, side, o) {
  if (o.back) return -99; if (o.done) return 0.5;
  if (side === 'SH') return shadowMusterScore(g, o);
  let s = { e: 3, r: 2, l: 1.2, n: 1.8 }[o.t] || 1;
  const thr = Math.max(0, ...REG[o.region].adj.map(a => pow(g, a, 'SH', false)));
  s += Math.min(4, thr * 0.5);
  if (g.armyN(g.unitsAt(o.region, 'FP')) >= 9) s -= 5;
  if (o.t === 'l' && g.unitsAt(o.region, 'FP').some(u => u.t === 'l')) s -= 1;
  return s;
}
function politicsScore(g, side, n) {
  const N = g.nations[n];
  if (side === 'SH') return { sauron: 3, isengard: 2.8, southrons: 2 }[n] + (N.steps === 1 ? 1 : 0);
  return { gondor: 3, rohan: 2.5, elves: 2.2, dwarves: 1.8, north: 1.6 }[n] + (N.active ? 1 : 0) - N.steps * 0.2;
}
function decideMany(g, side, q) {
  const all = q.items.map((_, i) => i), P = plan(g, side);
  switch (q.kind) {
    case 'separate': {
      const p = sepPlan(g) || [];
      const picks = all.filter(i => p.includes(q.items[i].char));
      if (picks.length >= q.min && picks.length <= q.max) return picks;
      // forced separations: separate lowest-value companions
      const order = all.sort((a, b) => (CH[q.items[a].char].level || 0) - (CH[q.items[b].char].level || 0));
      return order.slice(0, Math.max(q.min, 1));
    }
    case 'compGroup': return [];
    case 'lidless': return all.filter(i => ['E', 'C'].includes(q.items[i].label)).slice(0, 2);
    case 'armyUnits': {
      if (side !== 'SH') return all;
      const room = P.move && P.move.from === q.region ? 10 - g.armyN(g.unitsAt(P.move.to, 'SH', false)) : 10;
      return marching(g, q.items, q.region, Math.max(1, room));
    }
    case 'advanceUnits': return side === 'SH' ? marching(g, q.items, g._battle.from) : all;
    case 'attackUnits': default:
      return all.slice(0, q.max);
  }
}
