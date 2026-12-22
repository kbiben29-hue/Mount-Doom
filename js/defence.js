// Defence planning for the Free Peoples AI: which settlements the Shadow can take, who should
// garrison them, when to stand, shelter or retreat, and which weakly held settlements to retake.
import { REG, IDS, CH, dist } from './engine.js';
import { duel, force, join, count, battleMode, roadTo, pressOn } from './campaign.js';

const isArmy = u => u.t === 'r' || u.t === 'e';
const squash = (x, k) => 1 / (1 + Math.exp(-k * x));
const HOLD = 5;                                  // units that fit inside a besieged Stronghold
const PROX = [1, 1, 0.65, 0.35, 0.18];           // how pressing a threat is by marching distance
export const DEF = { exposed: 0.1, pull: 0.5, capture: 0.9, hurry: 0.12, stand: 0.15, early: 0.5, march: 4 }; // weights

const at = (g, r, inside = null) => {
  const f = force(g, r, 'FP', false), i = force(g, r, 'FP', true);
  return inside === false ? f : { r: f.r + i.r, e: f.e + i.e, l: f.l + i.l, bonus: f.bonus + i.bonus };
};
const add = (a, b, k = 1) => ({ r: Math.max(0, a.r + k * b.r), e: Math.max(0, a.e + k * b.e), l: Math.max(0, a.l + k * b.l), bonus: Math.max(0, a.bonus + k * (b.bonus || 0)) });
const inside = f => { const e = Math.min(HOLD, f.e); return { ...f, e, r: Math.min(HOLD - e, f.r) }; };

// Rebuilt once per decision; everything below reads from it.
export function defence(g) {
  if (g._defence && g._defence.at === g.log.length) return g._defence;
  const foes = [];
  for (const r of IDS) {
    if (!g.hasArmy(r, 'SH', false)) continue;
    const war = force(g, r, 'SH', false, true), all = force(g, r, 'SH');
    if (count(war)) foes.push({ r, f: war, k: 1 });
    if (count(all) > count(war)) foes.push({ r, f: all, k: DEF.early }); // not at war yet, but it will be
  }
  const holds = {};
  for (const r of IDS) {
    if (!REG[r].vp || REG[r].owner !== 'FP' || g.ctrl[r] !== 'FP' || g.shadowBlocked(r)) continue;
    const road = roadTo(g, r), waves = [];
    for (const early of [false, true]) for (let k = 1; k < PROX.length; k++) {
      const near = foes.filter(x => (x.k === 1) !== early && Math.floor(road[x.r] ?? 99) <= k);
      if (near.length) waves.push({ f: near.reduce((f, x) => join(f, x.f), { r: 0, e: 0, l: 0, bonus: 0 }), k: PROX[k] * (early ? DEF.early : 1) });
    }
    holds[r] = { r, waves, mode: g.isStronghold(r) ? 'siege' : battleMode(g, r, false), vp: REG[r].vp };
  }
  return (g._defence = { at: g.log.length, foes, holds, weight: 1 + DEF.hurry * g.vp('SH') });
}
// Victory Points the Shadow can expect to take here if `f` defends.
export function lossAt(g, r, f) {
  const D = defence(g), h = D.holds[r]; if (!h) return 0;
  const d = h.mode === 'siege' ? inside(f) : f;
  let p = 0;
  for (const w of h.waves) p = Math.max(p, w.k * squash(duel(w.f, d, h.mode) + 0.1, 4));
  return h.vp * p * D.weight;
}
// Harm expected to an army caught outside a settlement worth holding.
function exposure(g, r, f) {
  const n = count(f); if (!n || defence(g).holds[r]) return 0;
  const near = defence(g).foes.filter(x => x.k === 1 && dist(x.r, r) <= 1);
  if (!near.length) return 0;
  return DEF.exposed * n * squash(duel(near.reduce((a, x) => join(a, x.f), { r: 0, e: 0, l: 0, bonus: 0 }), f, 'field'), 4);
}
// Draws spare armies toward the settlements that need them.
function pull(g, r, n) {
  const D = defence(g); let best = 0;
  D.need = D.need || Object.keys(D.holds).map(t => ({ t, need: lossAt(g, t, at(g, t)) })).filter(x => x.need > 0.15);
  for (const x of D.need) if (x.t !== r) best = Math.max(best, x.need / (1 + dist(r, x.t)));
  return DEF.pull * best * Math.min(1, n / 3);
}
export const stillNeeded = (g, r) => lossAt(g, r, at(g, r));

// ---------- marching ----------
export function defenceMove(g, allowed = null, justArrived = null) {
  let best = null;
  for (const r of allowed || g.armyMoveSources('FP', false)) {
    if (r === justArrived || !g.hasArmy(r, 'FP', false)) continue;
    const units = g.unitsAt(r, 'FP', false).filter(isArmy), here = at(g, r, false), n = units.length;
    const wasHere = lossAt(g, r, here) + exposure(g, r, here);
    for (const d of g.armyDests('FP', r, units)) {
      if (g.besieged(d)) continue;
      const there = at(g, d, false), wasThere = lossAt(g, d, there) + exposure(g, d, there);
      const room = 10 - count(there);
      for (let keep = 0; keep < n; keep++) {
        const go = split(here, keep);
        if (count(go) > room) continue;
        const left = add(here, go, -1), now = add(there, go);
        let s = wasHere + wasThere - lossAt(g, r, left) - exposure(g, r, left) - lossAt(g, d, now) - exposure(g, d, now);
        s += pull(g, d, count(go)) - pull(g, r, count(go));
        if (REG[d].settlement && REG[d].settlement !== 'Fortification' && g.ctrl[d] === 'SH' && !g.unitsAt(d, 'SH').length) s += DEF.capture * ((REG[d].vp || 0) + 0.2) * (exposure(g, d, now) > DEF.exposed * count(now) * 0.5 ? 0.4 : 1);
        s -= 0.01 * count(go);
        if (s > 0.12 && (!best || s > best.s)) best = { from: r, to: d, s, keep };
      }
    }
  }
  return best;
}
// The part of an army that marches when `keep` units stay: Regulars stay first, and one Leader always goes.
function split(f, keep) {
  if (!keep) return { ...f };
  const r = Math.min(f.r, keep);
  return { r: f.r - r, e: f.e - (keep - r), l: Math.min(1, f.l), bonus: 0 };
}
export function garrisonPick(items, keep) {
  const all = items.map((_, i) => i); if (!keep) return all;
  const stay = all.filter(i => items[i].t === 'r').concat(all.filter(i => items[i].t === 'e')).slice(0, keep);
  const lead = all.filter(i => !isArmy(items[i]));
  const goes = lead.find(i => items[i].t === 'l') ?? lead[0];
  const pick = all.filter(i => isArmy(items[i]) ? !stay.includes(i) : i === goes);
  return pick.some(i => isArmy(items[i])) ? pick : all;
}

// ---------- recruiting ----------
const ONE = { r: { r: 1, e: 0, l: 0 }, e: { r: 0, e: 1, l: 0 }, l: { r: 0, e: 0, l: 1 } };
export function recruitGain(g, r, t = 'r', n = 1) {
  if (!REG[r]) return 0;
  const f = at(g, r); let more = f;
  for (let i = 0; i < n; i++) more = add(more, ONE[t]);
  return lossAt(g, r, f) - lossAt(g, r, more);
}
export function defenceMusterScore(g, o) {
  let s = { e: 1.5, r: 1.2, l: 0.6 }[o.t] || 0;
  const n = count(at(g, o.region));
  s += recruitGain(g, o.region, o.t) * 8 + pull(g, o.region, 3);
  if (g.isStronghold(o.region) && n >= HOLD && o.t !== 'l') s -= 0.8;
  if (n >= 9) s -= 5;
  if (o.t === 'l' && g.unitsAt(o.region, 'FP').some(u => u.t === 'l')) s -= 0.5;
  return s;
}

// ---------- fighting ----------
export function defenceAttackScore(g, o) {
  const f = force(g, o.from, 'FP', !!o.inside, true); if (!count(f)) return -1;
  const held = o.mode === 'siege', d = force(g, o.region, 'SH', held); if (!count(d)) return -1;
  const mine = g.ctrl[o.region] === 'SH';
  const mode = o.mode === 'sortie' ? 'field' : held || (g.isStronghold(o.region) && mine) ? 'siege' : mine && REG[o.region].settlement === 'City' ? 'walls' : 'field';
  const m = duel(f, d, mode), relief = o.mode === 'sortie' || g.besieged(o.region) && !held;
  // Free Peoples losses are permanent, so only good odds will do, a little less so to break a siege.
  if (m <= (relief ? 0.1 : 0.25)) return -1;
  return m * 2.2 + (relief ? 1.2 : 0) + (mine ? (REG[o.region].vp || 0) * 1.2 : 0) + (defence(g).holds[o.from] ? 0.3 : 0) - 0.3;
}
// Strength of one side of a battle, without round modifiers (they don't exist before the first round).
const side = (g, B, P) => {
  const us = g.part(P), cs = g.partChars(P).filter(c => c !== 'saruman' || P.region === 'orthanc');
  const f = { r: 0, e: 0, l: g.leadership(us, cs), bonus: 0 };
  for (const u of us) if (isArmy(u)) f[u.t]++;
  if (P.side === 'FP') f.bonus = cs.filter(c => CH[c].abilities.includes('combat-strength-plus-one')).length;
  return f;
};
// Behind the walls, or out in the field? Asked again each round, so units that would not fit fight outside first.
export function takeShelter(g, B) {
  const a = side(g, B, B.A), d = side(g, B, B.D);
  if (duel(a, d, 'field') < -0.25) return false;
  const hits = Math.min(5, count(a)) / 3 + Math.min(a.l, 5) / 6;
  return count(d) - Math.round(hits) < HOLD;
}
// Index-free answer: the region to retreat to, or null to stand.
export function retreatTo(g, B, regions) {
  const a = side(g, B, B.A), d = side(g, B, B.D), odds = duel(a, d, 'field');
  const vp = g.ctrl[B.at] === 'FP' ? REG[B.at].vp || 0 : 0;
  if (odds < DEF.stand + vp * 0.25) return null;
  let best = null, bs = -Infinity;
  for (const r of regions) {
    const there = at(g, r), now = add(there, d);
    if (count(now) > 10) continue;
    const s = lossAt(g, r, there) - lossAt(g, r, now) - exposure(g, r, now) + pull(g, r, count(d)) + (defence(g).holds[r] ? 0.1 : 0);
    if (s > bs) { bs = s; best = r; }
  }
  return best;
}
// After a win, step forward only to take something or to lift a siege, and never at the cost of home.
export function defenceAdvance(g, B) {
  const from = B.from, to = B.at;
  const prize = REG[to].settlement && REG[to].settlement !== 'Fortification' && (g.ctrl[to] === 'SH' || g.besieged(to));
  const f = side(g, B, B.A), here = at(g, from, false);
  const keep = keepHome(g, from, here);
  if (keep >= count(f)) return null;
  const go = split(f, keep), there = at(g, to);
  const s = (prize ? (REG[to].vp || 0) + 0.3 : 0) - exposure(g, to, add(there, go)) + exposure(g, from, here) + lossAt(g, to, there) - lossAt(g, to, add(there, go));
  return s > 0.05 ? keep : null;
}
// Fewest units that keep a settlement about as safe as it is now.
function keepHome(g, r, f) {
  if (!defence(g).holds[r]) return 0;
  const now = lossAt(g, r, f), n = count(f);
  for (let keep = 0; keep < n; keep++) if (lossAt(g, r, add(f, split(f, keep), -1)) - now < 0.15) return keep;
  return n;
}
export const fightOn = (g, B) => pressOn(g, B) > 0.1;
