// Shadow war planning for the AI: which settlements to march on, which armies to join up,
// when a battle or siege is worth it, and where the Nazgûl are needed as leaders.
import { REG, IDS, CH, dist } from './engine.js';

const isArmy = u => u.t === 'r' || u.t === 'e';
const MAX_STACK = 10;

// ---------- battle odds ----------
export function force(g, r, side, inside = false, attacking = false) {
  const us = g.unitsAt(r, side, inside).filter(u => !attacking || !isArmy(u) || g.atWar(u.nat));
  const cs = g.charsAt(r, side, inside).filter(c => c !== 'saruman' || r === 'orthanc');
  const bonus = side === 'FP' ? cs.filter(c => CH[c].abilities.includes('combat-strength-plus-one')).length : cs.includes('balrog') ? 2 : 0;
  return { r: us.filter(u => u.t === 'r').length, e: us.filter(u => u.t === 'e').length, l: g.leadership(us, cs), bonus };
}
export const count = f => f.r + f.e;
export function join(a, b) {
  const e = Math.min(MAX_STACK, a.e + b.e);
  return { e, r: Math.min(MAX_STACK - e, a.r + b.r), l: a.l + b.l, bonus: 0 };
}
// Average result of fighting to the end: 1 = the attacker wins unhurt, -1 = the defender does.
export function duel(a, d, mode) {
  let ha = a.r + 2 * a.e, hd = d.r + 2 * d.e;
  if (!hd) return 1; if (!ha) return -1;
  const a0 = ha, d0 = hd;
  const hits = (units, f, target) => {
    if (units <= 0) return 0;
    const p = (7 - target) / 6, n = Math.min(5, units + f.bonus);
    return n * p + Math.min(f.l, n * (1 - p)) * p;
  };
  for (let round = 1; round <= 30 && ha > 0 && hd > 0; round++) {
    const target = mode === 'siege' || (mode === 'walls' && round === 1) ? 6 : 5;
    const x = hits(Math.min(count(a), ha), a, target), y = hits(Math.min(count(d), hd), d, 5);
    hd -= x; ha -= y;
  }
  return Math.max(0, ha) / a0 - Math.max(0, hd) / d0;
}
export function battleMode(g, t, inside) {
  if (inside || g.isStronghold(t) && g.ctrl[t] === 'FP') return 'siege'; // the defenders will withdraw behind the walls
  return ['City', 'Fortification'].includes(REG[t].settlement) ? 'walls' : 'field';
}

// ---------- the campaign ----------
// Rebuilt once per decision; everything below reads from it.
export function campaign(g) {
  if (g._campaign && g._campaign.at === g.log.length) return g._campaign;
  const stacks = IDS.filter(r => g.hasArmy(r, 'SH', false)).map(r => ({ r, f: force(g, r, 'SH', false, true) })).filter(s => count(s.f));
  const targets = IDS.filter(r => REG[r].vp && REG[r].owner === 'FP' && g.ctrl[r] === 'FP' && !g.shadowBlocked(r)).map(r => {
    const inside = g.besieged(r);
    const d = force(g, r, 'FP', inside);
    return { r, vp: REG[r].vp, d, mode: battleMode(g, r, inside), road: roadTo(g, r) };
  });
  for (const s of stacks) {
    s.goal = null;
    for (const t of targets) {
      const away = t.road[s.r]; if (away === undefined) continue;
      // Armies no further away than this one can join the assault.
      const all = stacks.filter(x => x !== s && t.road[x.r] <= away + 1).reduce((f, x) => join(f, x.f), s.f);
      const alone = duel(s.f, t.d, t.mode), together = duel(all, t.d, t.mode);
      const chance = alone > 0.15 ? 1 : together > 0.15 ? 0.75 : together > -0.2 ? 0.35 : 0.1;
      const worth = (t.vp + 0.5) * chance / (away + 1.5);
      if (!s.goal || worth > s.goal.worth) s.goal = { t, worth, alone, away };
    }
  }
  return (g._campaign = { at: g.log.length, stacks, targets, byRegion: Object.fromEntries(stacks.map(s => [s.r, s])) });
}
// Marching distance to a target from everywhere, treating Free Peoples armies in the way as a delay.
export function roadTo(g, to) {
  const cost = { [to]: 0 }, open = [to], done = new Set();
  while (open.length) {
    open.sort((a, b) => cost[b] - cost[a]);
    const x = open.pop(); if (done.has(x)) continue; done.add(x);
    const fp = x === to ? 0 : g.armyN(g.unitsAt(x, 'FP', false));
    const step = cost[x] + 1 + (fp ? 1 + fp * 0.6 : 0);
    for (const y of REG[x].adj) if (!g.shadowBlocked(y) && !done.has(y) && (cost[y] === undefined || step < cost[y])) { cost[y] = step; open.push(y); }
  }
  return cost;
}
const holdsSiege = (g, r) => g.besieged(r) && g.siegeDefender(r) === 'FP';

export function shadowMove(g, allowed = null, justArrived = null) {
  const C = campaign(g); let best = null;
  for (const s of C.stacks) {
    if (allowed && !allowed.includes(s.r) || s.r === justArrived || holdsSiege(g, s.r) || !s.goal) continue;
    const units = g.unitsAt(s.r, 'SH', false).filter(isArmy);
    if (units.some(u => !g.atWar(u.nat))) continue;
    const leaving = units.length - garrison(g, s.r); if (leaving <= 0) continue;
    for (const d of g.armyDests('SH', s.r, units)) {
      const there = g.armyN(g.unitsAt(d, 'SH', false)), siege = holdsSiege(g, d);
      if (there + leaving > MAX_STACK && !(siege && there <= 7)) continue;
      const road = s.goal.t.road, gain = road[s.r] - (road[d] ?? 99);
      let score = gain * (1.5 + 3 * s.goal.worth);
      const friend = C.byRegion[d];
      const joined = friend ? join(s.f, friend.f) : s.f;
      if (siege) score += 3 - Math.min(2, there * 0.2);
      else if (friend && s.goal.alone <= 0.15 && gain >= 0) score += 1.5;
      if (REG[d].settlement && g.ctrl[d] === 'FP' && !siege) score += 3 + (REG[d].vp || 0) * 2;
      for (const a of REG[d].adj) if (g.hasArmy(a, 'FP', false) && duel(force(g, a, 'FP'), joined, 'field') > 0.2) { score -= 2.5; break; }
      if (score > 0 && (!best || score > best.s)) best = { from: s.r, to: d, s: score };
    }
  }
  return best;
}

export function shadowAttackScore(g, o) {
  const f = force(g, o.from, 'SH', !!o.inside, true); if (!count(f)) return -1;
  const inside = o.mode === 'siege';
  const d = force(g, o.region, 'FP', inside); if (!count(d)) return -1;
  const mode = o.mode === 'field' ? battleMode(g, o.region, false) : inside ? 'siege' : 'field';
  const m = duel(f, d, mode);
  const vp = g.ctrl[o.region] === 'FP' ? REG[o.region].vp || 0 : 0;
  // Sieges may be fought at even odds: Shadow losses come back, the defenders' don't.
  if (m <= (inside ? 0 : vp ? 0.05 : 0.2)) return -1;
  let s = 0.6 + m * 2 + vp * 0.9;
  if (!inside && holdsSiege(g, o.from)) s -= 2; // don't wander off from a siege
  if (!vp && !holdsSiege(g, o.from) && !blocksRoad(g, o.from, o.region)) s -= 0.8;
  return s;
}
function blocksRoad(g, from, r) {
  const s = campaign(g).byRegion[from];
  return !!(s && s.goal && s.goal.t.road[r] < s.goal.t.road[from]);
}
// Should the attacker press on? Works for either side.
export function pressOn(g, B) {
  const at = P => { const us = g.part(P), f = { r: 0, e: 0, l: g.leadOf(P, B), bonus: 0 }; for (const u of us) if (isArmy(u)) f[u.t]++; return f; };
  return duel(at(B.A), at(B.D), B.mode === 'siege' ? 'siege' : 'field');
}

// Units to leave behind so a lone enemy can't simply walk in.
export function garrison(g, r) {
  if (!REG[r] || !REG[r].vp || g.ctrl[r] !== 'SH') return 0;
  return IDS.some(x => dist(r, x) <= 2 && g.hasArmy(x, 'FP')) ? 1 : 0;
}
// Indexes of the units (and leaders) that march; regulars stay as the garrison.
export function marching(g, items, r, room = MAX_STACK) {
  const all = items.map((_, i) => i);
  let spare = garrison(g, r);
  const present = REG[r] ? g.armyN(g.unitsAt(r, 'SH', false)) : 0, offered = items.filter(isArmy).length;
  spare = Math.max(0, spare - (present - offered));
  const stay = all.filter(i => items[i].t === 'r').concat(all.filter(i => items[i].t === 'e')).slice(0, Math.max(Math.min(spare, offered - 1), offered - room));
  return all.filter(i => !stay.includes(i));
}

// ---------- Nazgûl ----------
// Where flying leaders do the most good: up to five Leadership beside the armies about to fight.
export function nazgulPlan(g, hunt) {
  const C = campaign(g), needs = [];
  for (const s of C.stacks) {
    const siege = holdsSiege(g, s.r);
    if (!siege && !(s.goal && s.goal.away <= 2 && count(s.f) >= 4)) continue;
    const lack = Math.min(5, count(s.f)) - s.f.l;
    if (lack > 0) needs.push({ r: s.r, lack, v: count(s.f) + (siege ? 5 : 0) });
  }
  needs.sort((a, b) => b.v - a.v);
  if (hunt) needs.unshift({ r: hunt, lack: 1, v: 99 });
  const wanted = new Set(needs.map(n => n.r));
  const spare = IDS.filter(r => !wanted.has(r) && g.unitsAt(r, 'SH').some(u => u.t === 'n'));
  const from = spare.filter(r => { const s = C.byRegion[r]; return !(s && (holdsSiege(g, r) || (s.goal && s.goal.away <= 2 && count(s.f) >= 4))); });
  const dests = new Set(g.nazgulDest());
  for (const n of needs) {
    if (!dests.has(n.r)) continue;
    const src = from.sort((a, b) => naz(g, b) - naz(g, a))[0];
    if (src) return { from: src, to: n.r, k: Math.min(n.lack, naz(g, src)), hunt: n.v === 99 };
  }
  return null;
}
const naz = (g, r) => g.unitsAt(r, 'SH').filter(u => u.t === 'n').length;

// ---------- recruiting ----------
export function shadowMusterScore(g, o) {
  const C = campaign(g);
  let s = { e: 3, r: 2, n: 1.8 }[o.t] || 1;
  if (o.t === 'n') return IDS.reduce((k, r) => k + naz(g, r), 0) < 6 ? 4.6 : 3;
  const near = Math.min(99, ...C.targets.map(t => (t.road[o.region] ?? 99) - t.vp * 0.5));
  s += 3 - Math.min(3, near * 0.45);
  const n = g.armyN(g.unitsAt(o.region, 'SH'));
  if (n >= 9) s -= 5; else if (n) s += 0.4;
  return s;
}

// ---------- army moves granted by event cards (they can reach further than one region) ----------
export function cardArmyScore(g, r) {
  if (holdsSiege(g, r)) return -99;
  const s = campaign(g).byRegion[r];
  return s && s.goal ? s.goal.worth * Math.min(3, s.goal.away) + count(s.f) * 0.1 : -9;
}
export function cardDestScore(g, from, d) {
  const C = campaign(g), s = C.byRegion[from], friend = C.byRegion[d];
  const road = s && s.goal ? s.goal.t.road : null;
  const away = road ? road[d] ?? 99 : Math.min(99, ...C.targets.map(t => t.road[d] ?? 99));
  const crowded = friend && s && count(friend.f) + count(s.f) > MAX_STACK;
  return -away * 2 + (friend ? 1 : 0) - (crowded ? 4 : 0) + (REG[d].settlement && g.ctrl[d] === 'FP' ? 1 + (REG[d].vp || 0) * 2 : 0);
}
