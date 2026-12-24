// Combat cards for the AI: works out the odds of a combat round with and without each card,
// and plays one when what it does in this battle is worth more than keeping it.
// It never looks at the other side's hand or at a card they have chosen but not yet revealed.
import { REG, CH, CARDS, other } from './engine.js';
import { CFX, minionLead } from './battle.js';
import { duel } from './campaign.js';

// Weights. test/stats.js can override them to compare settings.
export const COMBAT = {
  fpHit: 1.3, shHit: 0.8,          // worth of a hit: Free Peoples losses are permanent, Shadow units come back
  stake: 0.6, prize: 1,            // worth of coming out on top, and more for each Victory Point at stake
  keep: 0.1, event: 0.09,          // cost of spending a card, and more for a useful event
  full: 0.2, table: 0.6,           // saving when the hand is nearly full; cost of giving up the Balrog
  sorcerer: 0.5,                   // the Witch-king draws a card when one is played in round 1
  guess: 0.5,                      // chance that a defender yet to choose will play a card
};
const isArmy = u => u.t === 'r' || u.t === 'e';
const count = f => f.r + f.e;
const worthOf = (g, o) => {
  if (o.char) return CH[o.char].role === 'Minion' ? (o.char === 'mouth-of-sauron' ? 2 : 3) : 0.5 + 0.75 * g.combatLevel(o.char);
  return g.units[o.unit].t === 'l' ? 0.8 : 0.6;
};

// ---------- dice ----------
const chance = (target, plus) => [2, 3, 4, 5, 6].filter(v => v === 6 || v + plus >= target).length / 6;
const choose = (n, k) => { let c = 1; for (let i = 0; i < k; i++) c = c * (n - i) / (i + 1); return c; };
const binom = (n, k, p) => choose(n, k) * p ** k * (1 - p) ** (n - k);
/** Every result of n dice and up to `lead` re-rolls: { p, h: hits, rr: re-roll hits, ones }. With `six`, a natural 6 counts as two hits. */
export function rolls({ n, p, lead, p2, conv = 0, lock = false, six = false }) {
  const out = [], spread = (k, q) => (six ? Array.from({ length: k + 1 }, (_, s) => ({ s, p: binom(k, s, q) })) : [{ s: 0, p: 1 }]);
  for (let h = 0; h <= n; h++) for (let ones = 0; ones <= (lock ? n - h : 0); ones++) {
    const ph = lock ? binom(n, h, p) * binom(n - h, ones, 1 / 6 / (1 - p)) : binom(n, h, p);
    const turned = Math.min(conv, n - h), again = Math.min(lead, n - h - turned - ones);
    for (let rr = 0; rr <= again; rr++) for (const a of spread(h, 1 / 6 / p)) for (const b of spread(rr, 1 / 6 / p2)) out.push({ p: ph * binom(again, rr, p2) * a.p * b.p, h: h + turned + rr + a.s + b.s, rr, ones });
  }
  return out;
}
/** Losses the way the AI takes them: Elites are reduced first, to keep rolling as many dice as possible. */
export function lose(f, hits) {
  const down = Math.min(hits, f.e);
  return { r: Math.max(0, f.r + down - (hits - down)), e: f.e - down };
}

// ---------- the battle as one side sees it ----------
function view(g, B, Pp) {
  const f = { r: 0, e: 0 }, us = g.part(Pp), cs = g.partChars(Pp);
  for (const u of us) if (isArmy(u)) f[u.t]++;
  const calm = { ...Pp, m: { ...Pp.m, lfo: 0, words: null } }; // before any card has changed anything
  return {
    Pp, side: Pp.side, f, cs, attacking: Pp === B.A,
    bonus: g.strength(calm, B) - count(f), lead: g.leadOf(calm, B), naz: g.nazLead(calm, B),
    leaders: us.filter(u => u.t === 'l').map(u => ({ unit: u.id })), wraiths: us.filter(u => u.t === 'n').map(u => ({ unit: u.id })),
    comps: cs.filter(c => CH[c].role === 'Companion').map(c => ({ char: c })), minions: cs.filter(c => CH[c].role === 'Minion').map(c => ({ char: c, lead: minionLead(B, c) })), fear: !B.whiteRider,
  };
}
const best = (g, l) => l.reduce((m, o) => Math.max(m, worthOf(g, o)), 0);
const lossOf = c => (CH[c].leadership || 0) + (CH[c].abilities.includes('combat-strength-plus-one') ? 0.6 : 0);

/** Builds a scorer for how a battle stands afterwards, from my side's point of view. */
function scorer(g, B, me, en) {
  const hit = s => (s === 'FP' ? COMBAT.fpHit : COMBAT.shHit), hp = f => f.r + 2 * f.e;
  const stake = COMBAT.stake + COMBAT.prize * (REG[B.at].vp || 0);
  const doomed = v => [...v.leaders, ...v.wraiths, ...v.comps, ...v.minions].reduce((s, o) => s + worthOf(g, o), 0);
  const mine = doomed(me), theirs = doomed(en), seen = new Map();
  const mode = B.mode === 'siege' ? 'siege' : 'field';
  const score = (a, b) => {
    const k = `${a.r},${a.e},${b.r},${b.e}`;
    if (seen.has(k)) return seen.get(k);
    const fa = { ...a, l: me.lead, bonus: me.bonus }, fb = { ...b, l: en.lead, bonus: en.bonus };
    const odds = !count(a) && !count(b) ? 0 : me.attacking ? duel(fa, fb, mode) : -duel(fb, fa, mode);
    const v = (hp(en.f) - hp(b)) * hit(en.side) - (hp(me.f) - hp(a)) * hit(me.side) + stake * odds + (count(b) ? 0 : theirs) - (count(a) ? 0 : mine);
    seen.set(k, v); return v;
  };
  score.stake = stake;
  // After an Orderly Withdrawal the battle is over: an attacker just stops, a defender gives up the region.
  const flees = me.attacking || g.retreatDests(me.side, B.at).length > 0 || (B.mode === 'field' && g.isStronghold(B.at) && g.ctrl[B.at] === me.side);
  score.leave = (a, b) => (!count(a) || !count(b) || !flees ? score(a, b) : (hp(en.f) - hp(b)) * hit(en.side) - (hp(me.f) - hp(a)) * hit(me.side) - (me.attacking ? 0 : stake));
  return score;
}

// What a card does to the round. `n` is the choice some cards ask for.
function modsFor(g, v, foe, card, n) {
  const m = { plus: 0, rr: 0, bothPlus: 0, enemyPlus: 0, enemyMax: 5, enemyMinus: 0, lead: 0, conv: 0, stop: false, silence: null, pre: null, self: 0 };
  switch (card) {
    case 'It Is a Gift': case 'One for the Dark Lord': m.plus = m.rr = 1; break;
    case 'Servant of the Secret Fire': case 'Valour': case 'Devilry of Orthanc': case 'Mûmakil': m.plus = 1; break;
    case 'Ents’ Rage': m.plus = 2; break;
    case 'Cruel as Death': m.plus = 1; m.lead = 2; break;
    case 'They Are Terrible': m.rr = 1; m.lead = 1; break;
    case 'Mighty Attack': m.conv = m.lead = 1; break;
    case 'Andúril': m.conv = m.lead = v.cs.includes('aragorn') ? 2 : 1; break;
    case 'Daring Defiance': m.lead = v.comps.reduce((s, o) => s + (CH[o.char].leadership || 0), 0); break;
    case 'Sudden Strike': m.pre = { n: v.lead, target: 5 }; break;
    case 'Charge': m.pre = { n: v.f.e, target: 5 }; break;
    case 'Durin’s Bane': m.pre = { n: 3, target: 4 }; break;
    case 'Brave Stand': m.enemyMinus = v.comps.length; break;
    case 'Dread and Despair': m.enemyMinus = m.lead = n; break;
    case 'Servant of the Shadow': m.enemyMinus = m.lead = n; break;
    case 'Fear of Their Masters': m.six = true; if (v.fear) { m.plus = 2; m.lead = v.lead; } break;
    case 'Huorn-dark': m.enemyMax = 2; break;
    case 'Daylight': m.enemyMax = 3; break;
    case 'Advantageous Position': m.enemyPlus = -1; break;
    case 'Deadly Strife': m.bothPlus = 2; break;
    case 'Desperate Battle': m.bothPlus = 1; break;
    case 'Relentless Assault': m.self = m.plus = n; break;
    case 'Foul Stench': m.stop = v.naz >= foe.lead; break;
    case 'Words of Power': m.silence = foe.comps.length ? foe.comps.map(o => o.char).reduce((a, b) => (lossOf(b) > lossOf(a) ? b : a)) : null; break;
    case 'Swarm of Bats': m.rr = 1; break; // when there is no card to cancel
  }
  return m;
}
const choices = (v, card) => {
  const upTo = (a, b) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
  if (card === 'Dread and Despair') return upTo(1, v.naz);
  if (card === 'Servant of the Shadow') return [...new Set(v.minions.map(o => o.lead).filter(Boolean))];
  if (card === 'Relentless Assault') return upTo(0, Math.min(2, count(v.f) - 1));
  return [0];
};
function attack(f, n, target, score) { // average score after an extra attack on f
  const p = (7 - target) / 6; n = Math.max(0, Math.min(5, n));
  let s = 0; for (let h = 0; h <= n; h++) s += binom(n, h, p) * score(lose(f, h), h);
  return s;
}
const onslaught = (a, b, n, score) => attack(b, n, 4, x => score(lose(a, n), x));
function bestOnslaught(a, b, score) {
  let n = 0, s = score(a, b);
  for (let k = 1; k <= Math.min(4, count(a) - 1); k++) { const v = onslaught(a, b, k, score); if (v > s) { s = v; n = k; } }
  return { n, s };
}
// Cards that act once casualties are taken. a: the card's owner, b: the enemy.
function aftermath(card, a, b, score) {
  if (!count(a) || !count(b)) return score(a, b);
  if (card === 'Great Host' && count(a) >= 2 * count(b)) return score(a, lose(b, 1));
  if (card === 'We Come to Kill') return attack(b, a.e, 5, x => score(a, x));
  if (card === 'Onslaught') return bestOnslaught(a, b, score).s;
  return score(a, b);
}

/** Average score for `me` of fighting this round with the given cards (titles, or null). */
function fight(g, B, me, en, score, mine, theirs, n = 0, k = 0) {
  const a = modsFor(g, me, en, mine, n), b = modsFor(g, en, me, theirs, k), both = a.bothPlus + b.bothPlus;
  const dice = (v, m, foe, f, conv, lock) => {
    const quiet = foe.silence, target = B.mode === 'siege' ? (v.attacking ? 6 : 5) : B.mode === 'field' && v.attacking && B.round === 1 && walls(g, B) ? 6 : 5;
    let d = Math.min(5, foe.enemyMax, count(f) + v.bonus - (quiet && CH[quiet].abilities.includes('combat-strength-plus-one') ? 1 : 0));
    if (v.side === 'SH' && B.fpDiceMinus) d -= g.armyN(g.unitsAt(B.at, 'FP', true));
    d = Math.max(1, d - foe.enemyMinus);
    const plus = m.plus + foe.enemyPlus + both, again = m.rr + (g.rulesVersion < 3 ? plus : both);
    return rolls({ n: d, p: chance(target, plus), p2: chance(target, again), conv, lock, six: foe.six, lead: foe.stop ? 0 : Math.max(0, v.lead - m.lead - (quiet ? CH[quiet].leadership || 0 : 0)) });
  };
  const kills = (card, v, foe, rr) => { // characters and leaders the re-roll takes
    if (rr < 1) return 0;
    if (card === 'Fateful Strike') return Math.max(best(g, foe.wraiths), rr >= 2 ? best(g, foe.minions) : 0);
    if (card === 'Black Breath') return Math.max(best(g, foe.leaders), best(g, foe.comps.filter(o => g.combatLevel(o.char) <= rr)));
    return card === 'Blade of Westernesse' ? best(g, foe.minions) : 0;
  };
  const extra = (card, own, foe, foeRoll, v) => {
    let h = own.h + (card === 'Confusion' ? foeRoll.ones : 0);
    if (card === 'Blade of Westernesse' && own.rr && v.minions.length) h--;
    if (h > 0) h += card === 'No Quarter' ? 1 : card === 'Nameless Wood' ? 2 : 0;
    return h;
  };
  const main = (fa, fb) => {
    if (!count(fa) || !count(fb)) return score(fa, fb);
    const ra = dice(me, a, b, fa, a.conv, theirs === 'Confusion'), rb = dice(en, b, a, fb, b.conv, mine === 'Confusion');
    let total = 0;
    for (const x of ra) for (const y of rb) {
      let ha = extra(mine, x, me, y, en), hb = extra(theirs, y, en, x, me);
      if (mine === 'Mûmakil' && ha > hb) ha++;
      if (theirs === 'Mûmakil' && hb > ha) hb++;
      if (mine === 'Shield-wall' && hb >= 2) hb--;
      if (theirs === 'Shield-wall' && ha >= 2) ha--;
      let s;
      if (mine === 'Heroic Death') s = sacrifice(g, me, lose(fb, ha), fa, hb, score).s;
      else if (mine === 'Orderly Withdrawal') s = withdrawal(lose(fb, ha), fa, hb, score).s;
      else if (theirs) s = aftermath(theirs, lose(fb, ha), lose(fa, hb), (q, p) => score(p, q));
      else s = aftermath(mine, lose(fa, hb), lose(fb, ha), score);
      total += x.p * y.p * (s + kills(mine, me, en, x.rr) - kills(theirs, en, me, y.rr));
    }
    return total;
  };
  const fa = lose(me.f, a.self), fb = lose(en.f, b.self);
  if (a.pre) return attack(fb, a.pre.n, a.pre.target, x => (b.pre ? attack(fa, b.pre.n, b.pre.target, y => main(y, x)) : main(fa, x)));
  return b.pre ? attack(fa, b.pre.n, b.pre.target, y => main(y, fb)) : main(fa, fb);
}
const walls = (g, B) => REG[B.at].settlement === 'Fortification' || (REG[B.at].settlement === 'City' && g.ctrl[B.at] === B.D.side);
// Heroic Death: who, if anyone, should give their life to cancel some of these hits?
function sacrifice(g, me, enemy, f, hits, score) {
  let s = score(lose(f, hits), enemy), who = null;
  if (hits > 0) for (const o of [...me.leaders.slice(0, 1), ...me.comps]) {
    const n = o.char ? g.combatLevel(o.char) : 1; if (!n) continue;
    const left = lose(f, Math.max(0, hits - n));
    const v = score(left, enemy) - (count(left) ? worthOf(g, o) : 0); // already counted as lost with the army
    if (v > s) { s = v; who = o; }
  }
  return { s, who };
}
// Orderly Withdrawal: cancel a hit and leave, or take them all and fight on?
function withdrawal(enemy, f, hits, score) {
  const stay = score(lose(f, hits), enemy), go = hits > 0 ? score.leave(lose(f, hits - 1), enemy) : -Infinity;
  return { s: Math.max(stay, go), go: go > stay };
}
function bestChoice(g, B, me, en, score, card, theirs = null) {
  let n = 0, s = -Infinity;
  for (const k of choices(me, card)) { const v = fight(g, B, me, en, score, card, theirs, k); if (v > s) { s = v; n = k; } }
  return { n, s };
}
const setup = (g, side) => {
  const B = g._battle, mine = B.A.side === side ? B.A : B.D;
  const me = view(g, B, mine), en = view(g, B, mine === B.A ? B.D : B.A);
  return { B, me, en, score: scorer(g, B, me, en) };
};

/** What each offered card adds to this round, before the cost of spending it. `flee`: where Scouts would retreat to, or null. */
export function cardGains(g, side, titles, flee = () => null) {
  const { B, me, en, score } = setup(g, side);
  const plain = fight(g, B, me, en, score, null, null), gains = {};
  let cancel = null;
  const cancelled = () => { // an average card the enemy could play here, going only by what is on the board
    if (cancel !== null) return cancel;
    const all = Object.values(CARDS).concat(g.lords >= 2 ? ['character', 'strategy'].flatMap(d => g.lordsCards(other(side), d)).map(id => CARDS[id]) : []).filter(c => c.side === other(side) && !['Swarm of Bats', 'Daring Defiance', 'Scouts'].includes(c.ct) && CFX[c.ct].can(g, B, en.Pp));
    const known = {};
    for (const c of all) known[c.ct] ??= Math.max(0, ...choices(en, c.ct).map(k => plain - fight(g, B, me, en, score, null, c.ct, 0, k)));
    const value = all.length ? all.reduce((s, c) => s + known[c.ct], 0) / all.length : 0;
    // A defender is told that the attacker has played a card, but shouldn't use which one it is.
    const played = me.attacking ? (g.hands[other(side)].length ? COMBAT.guess : 0) : B.A.m.card ? 1 : 0;
    return (cancel = { value: value * played, played });
  };
  for (const t of new Set(titles)) {
    if (t === 'Scouts') gains[t] = flee() ? -score.stake - plain : -1;
    else if (t === 'Swarm of Bats') { const c = cancelled(); gains[t] = c.value + (1 - c.played) * (fight(g, B, me, en, score, t, null) - plain); }
    else if (t === 'Daring Defiance') { const c = cancelled(); gains[t] = c.played ? c.value + fight(g, B, me, en, score, t, null) - plain : -1; }
    else gains[t] = bestChoice(g, B, me, en, score, t).s - plain;
  }
  return gains;
}
/** Index of the card to play, or of "No card". `value(id)` is a card's worth as an event. */
export function pickCard(g, side, options, value, flee) {
  const none = options.findIndex(o => o.none), offered = options.filter(o => !o.none);
  const gains = cardGains(g, side, offered.map(o => CARDS[o.card].ct), flee);
  const B = g._battle, sh = B.A.side === 'SH' ? B.A : B.D;
  const draw = side === 'SH' && B.round === 1 && g.partChars(sh).includes('witch-king') ? COMBAT.sorcerer : 0;
  let pick = none, top = 0;
  options.forEach((o, i) => {
    if (o.none) return;
    const gain = gains[CARDS[o.card].ct];
    const cost = o.table ? COMBAT.table : COMBAT.keep + COMBAT.event * Math.max(0, value(o.card)) - (g.hands[side].length >= 5 ? COMBAT.full : 0);
    const s = gain - cost + draw;
    if (gain > 0.02 && s > top) { top = s; pick = i; }
  });
  return pick;
}

// ---------- the choices some cards ask for once they are on the table ----------
/** Dread and Despair, Relentless Assault: how much to give up. Both cards are face up by now. */
export function cardAmount(g, side, options, title) {
  const { B, me, en, score } = setup(g, side), theirs = en.Pp.m.card ? CARDS[en.Pp.m.card].ct : null;
  const { n } = bestChoice(g, B, me, en, score, title, theirs);
  return Math.max(0, options.findIndex(o => o.n === n));
}
export function onslaughtAmount(g, side, options) {
  const { me, en, score } = setup(g, side), { n } = bestOnslaught(me.f, en.f, score);
  return Math.max(0, options.findIndex(o => o.n === n));
}
export function heroicChoice(g, side, options) {
  const { B, me, en, score } = setup(g, side), took = v => B.rolls[v.side].hits + v.Pp.m.addHits;
  const { who } = sacrifice(g, me, lose(en.f, Math.max(0, took(me) - en.Pp.m.cancel)), me.f, took(en), score);
  return Math.max(0, options.findIndex(o => (who ? (who.char ? o.char === who.char : o.unit === who.unit) : o.none)));
}
export function withdrawChoice(g, side, options) {
  const { B, me, en, score } = setup(g, side), took = v => Math.max(0, B.rolls[v.side].hits + v.Pp.m.addHits - (v === en ? me : en).Pp.m.cancel);
  const { go } = withdrawal(lose(en.f, took(me)), me.f, took(en), score);
  return options.findIndex(o => o.v === go);
}
/** Which enemy to slay, or which Companion to silence. */
export function victim(g, options, silence = false) {
  const v = options.map(o => (silence ? lossOf(o.char) : worthOf(g, o)));
  return Math.max(0, v.indexOf(Math.max(...v)));
}
