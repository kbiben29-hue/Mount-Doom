// Event card effects for all 96 base-game cards.
import { REG, IDS, CH, CARDS, NATNAME, SIDENAME, SPECIAL, COMPANIONS, other, sideOf, rname, cname, dist, within } from './engine.js';

const TYPE = { r: 'Regular', e: 'Elite', l: 'Leader', n: 'Nazgûl' };
const free = (g, side, r) => !g.hasArmy(r, other(side), false) && !g.besieged(r) && (!REG[r].settlement || REG[r].settlement === 'Fortification' || g.ctrl[r] === side);
export const recruitable = (g, side, r) => free(g, side, r) ||
  (g.rulesVersion >= 2 && g.isStronghold(r) && g.ctrl[r] === side && g.siegeDefender(r) === side);
const loc = (g, c) => g.chars[c].loc;
const inFel = (g, c) => loc(g, c) === 'fel';
const FPNAT = r => REG[r] && REG[r].nation && sideOf(REG[r].nation) === 'FP';
const heal = (g, n) => g.corrupt(-n);
const any = (g, f) => IDS.some(f);
const army = u => u.t === 'r' || u.t === 'e';

// recruit a unit of one of `types` (choice) at r
export async function rec(g, side, nat, r, types = ['r', 'e'], n = 1) {
  if (!recruitable(g, side, r)) return 0;
  let got = 0;
  for (let i = 0; i < n; i++) {
    const avail = types.filter(t => g.reserve(nat, t).length);
    if (!avail.length) break;
    const o = await g.choose(side, 'recType', `Recruit which ${NATNAME[nat]} unit in ${rname(r)}?`, avail.map(t => ({ label: TYPE[t], t })));
    got += await g.recruit(nat, o.t, r);
  }
  await g.stacking(r, side);
  return got;
}
async function special(g, side, id) {
  const t = { ...SPECIAL[id] };
  if (g.fel.mordor !== null) g.hunt.pool.push(t); else g.fel.specials.push(t);
  g.msg(`${t.name} tile is put into play.`, side);
}
export async function pickRegion(g, side, kind, prompt, regs) {
  const o = await g.choose(side, kind, prompt, regs.map(r => ({ label: rname(r), region: r })), { confirm: regs.length > 1 });
  return o && o.region;
}
const fpArmyPart = (g, r) => ({ side: 'FP', region: r, inside: false, u: new Set(g.unitsAt(r, 'FP', false).map(u => u.id)), c: new Set(g.charsAt(r, 'FP', false)) });
const shArmyPart = (g, r, inside = false) => ({ side: 'SH', region: r, inside, u: new Set(g.unitsAt(r, 'SH', inside).map(u => u.id)), c: new Set(g.charsAt(r, 'SH', inside)) });
export const fpPart = (g, r) => { const inside = g.besieged(r) && g.siegeDefender(r) === 'FP' && !g.hasArmy(r, 'FP', false); return { side: 'FP', region: r, inside, u: new Set(g.unitsAt(r, 'FP', inside).map(u => u.id)), c: new Set(g.charsAt(r, 'FP', inside)) }; };
export const shPart = (g, r) => { const inside = g.besieged(r) && g.siegeDefender(r) === 'SH' && !g.hasArmy(r, 'SH', false); return shArmyPart(g, r, inside); };

// army move through free regions (cards): returns true if moved
async function cardMove(g, side, { steps, srcs, endFriendly = false, mustCompanion = false, kind = 'cardMove', exclude = new Set(), dests = null }) {
  const sources = srcs.filter(r => g.unitsAt(r, side, false).some(u => army(u) && !exclude.has(u.id)));
  if (!sources.length) return false;
  const r = await pickRegion(g, side, 'armySrc', 'Move which Army?', sources);
  const grp = await g.pickArmy(side, r, `Which units move from ${rname(r)}?`, { exclude });
  if (!grp) return false;
  let reach;
  if (dests) reach = dests;
  else {
    const seen = { [r]: 0 }, q = [r]; reach = [];
    while (q.length) {
      const x = q.shift();
      if (seen[x] >= steps) continue;
      for (const y of REG[x].adj) {
        if (seen[y] !== undefined) continue;
        if (!g.freeRegion(side, y) || (side === 'SH' && g.shadowBlocked(y)) || !grp.units.every(u => g.canNatEnter(u.nat, y))) continue;
        seen[y] = seen[x] + 1; q.push(y); reach.push(y);
      }
    }
    if (endFriendly) reach = reach.filter(y => g.hasArmy(y, side, false) && !g.besieged(y));
  }
  if (!reach.length) return false;
  const d = await pickRegion(g, side, 'armyDest', 'Move to', reach);
  g.moveGroup(side, grp, r, d, exclude);
  await g.stacking(d, side);
  return true;
}
const nazArmies = g => IDS.filter(r => g.hasArmy(r, 'SH', false) && (g.unitsAt(r, 'SH', false).some(u => u.t === 'n') || loc(g, 'witch-king') === r));

export const CARD_FX = {
  // ---------- Free Peoples character ----------
  'fp.character.01': { can: () => true, play: g => special(g, 'FP', 'fp.character.01') },
  'fp.character.02': { can: () => true, play: g => special(g, 'FP', 'fp.character.02') },
  'fp.character.03': { can: () => true, play: g => special(g, 'FP', 'fp.character.03') },
  'fp.character.04': { can: () => true, play: g => special(g, 'FP', 'fp.character.04') },
  'fp.character.05': { can: () => true, play: () => 'table' },
  'fp.character.06': { can: g => inFel(g, 'gimli') || inFel(g, 'legolas'), play: () => 'table' },
  'fp.character.07': { can: g => inFel(g, 'boromir'), play: () => 'table' },
  'fp.character.08': { can: g => inFel(g, 'gandalf-grey'), play: () => 'table' },
  'fp.character.09': {
    can: g => g.fel.corruption > 0,
    play: async g => { const t = g.fel.guide === 'strider' ? 3 : 5; const r = [g.die(), g.die(), g.die()]; const h = r.filter(v => v >= t).length; g.msg(`Athelas: rolled ${r.join(' ')}.`, 'FP'); if (h) await heal(g, h); },
  },
  'fp.character.10': {
    can: g => g.fel.corruption > 0 || g.fel.guide === 'gollum',
    play: async g => {
      await heal(g, 1);
      if (g.fel.guide === 'gollum') {
        if (g.fel.revealed) { if (await g.yesno('FP', 'cardOpt', 'Hide the Fellowship?')) { g.fel.revealed = false; g.msg('The Fellowship hides.', 'FP'); } }
        else if (await g.yesno('FP', 'cardOpt', 'Move the Fellowship?')) await g.moveFellowship(true);
      }
    },
  },
  'fp.character.11': { can: g => g.fel.mordor === null && g.fellowship().length > 0, play: async g => { await g.separate({ extra: 1, back: false }); await heal(g, 1); } },
  'fp.character.12': { can: g => g.fel.corruption > 0, play: g => heal(g, g.fel.guide === 'gollum' ? 2 : 1) },
  'fp.character.13': {
    can: g => g.dice.FP.filter(d => !d.used && d.f === 'C').length >= 2,
    play: async g => { const d = g.dice.FP.find(x => !x.used && x.f === 'C'); if (d) d.f = 'W'; g.emit('dice'); g.msg('A Character die becomes Will of the West.', 'FP'); if (g.fel.loc === 'lorien' && g.ctrl.lorien === 'FP') await heal(g, 1); },
  },
  'fp.character.14': {
    can: g => ['strider', 'aragorn'].some(c => REG[loc(g, c)] && g.hasArmy(loc(g, c), 'FP') && FPNAT(loc(g, c)) && ['gondor', 'rohan'].includes(REG[loc(g, c)].nation)),
    play: async g => {
      const ts = [g.drawTile(), g.drawTile(), g.drawTile()].filter(Boolean);
      g.msg(`Challenge of the King: drew ${ts.map(t => t.value === 'eye' ? 'Eye' : t.value).join(', ')}.`, 'FP');
      if (ts.length === 3 && ts.every(t => t.value === 'eye')) { ts.forEach(t => g.putBackTile(t)); for (const c of ['strider', 'aragorn']) if (g.inPlay(c) && loc(g, c) !== 'fel') g.killChar(c); }
      else for (const t of ts) { if (t.value === 'eye') { g.hunt.removed.push(t); g.msg('An Eye tile is removed from the game!', 'FP'); } else g.putBackTile(t); }
      g.emit('hunt');
    },
  },
  'fp.character.15': {
    can: g => (g.fel.mordor === null && g.fellowship().length > 0) || g.movableCompanions().length > 0,
    play: async g => {
      const sep = g.fel.mordor === null && g.fellowship().length > 0, mv = g.movableCompanions().length > 0;
      const o = sep && mv ? await g.choose('FP', 'cardOpt', 'Gwaihir carries…', [{ label: 'Companions from the Fellowship', v: 1 }, { label: 'Companions on the map', v: 2 }], { confirm: true }) : { v: sep ? 1 : 2 };
      if (o.v === 1) await g.separate({ asLevel: 4, siegeOk: true, back: false }); else await g.moveCompanions({ asLevel: 4, siegeOk: true, one: true });
    },
  },
  'fp.character.16': {
    can: g => (g.fel.mordor === null && g.fellowship().length > 0) || g.movableCompanions().length > 0,
    play: async g => {
      const sep = g.fel.mordor === null && g.fellowship().length > 0, mv = g.movableCompanions().length > 0;
      const o = sep && mv ? await g.choose('FP', 'cardOpt', 'We Prove the Swifter:', [{ label: 'Separate from the Fellowship', v: 1 }, { label: 'Move Companions on the map', v: 2 }], { confirm: true }) : { v: sep ? 1 : 2 };
      if (o.v === 1) await g.separate({ extra: 2, siegeOk: true, back: false }); else await g.moveCompanions({ extra: 2, siegeOk: true, one: true });
    },
  },
  'fp.character.17': {
    can: g => g.fel.mordor === null && g.fellowship().length > 0,
    play: async g => {
      await g.separate({ extra: 1, back: false });
      if (['gimli', 'legolas'].some(c => ['dale', 'erebor', 'woodland-realm'].includes(loc(g, c)))) { g.activate('dwarves'); g.activate('north'); for (const n of ['dwarves', 'elves', 'north']) g.advance(n, 'card'); }
    },
  },
  'fp.character.18': {
    can: g => eaglesTargets(g).length > 0,
    play: async g => {
      const r = await pickRegion(g, 'FP', 'cardTarget', 'The Eagles strike at the Nazgûl in…', eaglesTargets(g));
      const nz = g.unitsAt(r, 'SH').filter(u => u.t === 'n');
      const rolls = nz.slice(0, 5).map(() => g.die()); let k = rolls.filter(v => v >= 5).length;
      g.msg(`The Eagles are Coming!: rolled ${rolls.join(' ')} — ${k} Nazgûl slain.`, 'FP');
      for (const u of nz) if (k-- > 0) g.removeUnit(u);
      const left = g.unitsAt(r, 'SH').filter(u => u.t === 'n');
      const dests = ['barad-dur', 'dol-guldur', 'minas-morgul', 'morannon', 'moria', 'mount-gundabad'].filter(x => g.ctrl[x] === 'SH');
      if (left.length && dests.length) { const d = await pickRegion(g, 'SH', 'nazDest', 'Surviving Nazgûl flee to', dests); for (const u of left) { u.loc = d; u.in = false; } }
      g.emit('units');
    },
  },
  'fp.character.19': ents(), 'fp.character.20': ents(), 'fp.character.21': ents(),
  'fp.character.22': {
    can: g => deadMenWho(g).length > 0,
    play: async g => {
      const who = deadMenWho(g)[0], from = loc(g, who);
      const others = g.charsAt(from, 'FP').filter(c => c !== who && CH[c].role === 'Companion');
      const extra = others.length ? await g.pickMany('FP', 'compGroup', 'Which Companions ride with him?', others.map(c => ({ label: cname(c), char: c })), { min: 0 }) : [];
      const to = await pickRegion(g, 'FP', 'cardTarget', 'The Dead ride to…', ['erech', 'lamedon', 'pelargir']);
      for (const c of [who, ...extra.map(x => x.char)]) { g.chars[c].loc = to; g.chars[c].in = false; }
      g.msg(`${cname(who)} leads the Dead Men of Dunharrow to ${rname(to)}.`, 'FP');
      if (g.hasArmy(to, 'SH', false)) {
        const P = shArmyPart(g, to); const h = g.die(); await g.takeHits(P, h, 'Dead Men of Dunharrow');
        if (g.armyN(g.part(P))) { const ds = g.retreatDests('SH', to); if (ds.length) g.retreatTo(P, await pickRegion(g, 'SH', 'retreat', 'The Shadow army must retreat to', ds)); else { for (const u of g.part(P)) g.removeUnit(u); for (const c of g.partChars(P)) g.killChar(c); } }
      }
      const n = await g.choose('FP', 'recCount', 'Recruit how many Gondor Regulars there?', [3, 2, 1, 0].map(k => ({ label: `${k}`, k })), { confirm: true });
      if (n.k) { if (REG[to].settlement) g.ctrl[to] = 'FP'; await g.recruit('gondor', 'r', to, n.k); await g.stacking(to, 'FP'); }
      g.cleanup(to); g.emit('units');
    },
  },
  'fp.character.23': {
    can: g => REG[loc(g, 'boromir')] && REG[loc(g, 'boromir')].nation === 'gondor',
    play: async g => { await rec(g, 'FP', 'gondor', loc(g, 'boromir')); await g.draw('FP', 'strategy', 2); await g.enforceHand('FP'); },
  },
  'fp.character.24': {
    can: g => ['strider', 'aragorn'].some(c => REG[loc(g, c)] && g.hasArmy(loc(g, c), 'FP')),
    play: async g => {
      const r = loc(g, ['strider', 'aragorn'].find(c => REG[loc(g, c)] && g.hasArmy(loc(g, c), 'FP')));
      const regs = g.unitsAt(r, 'FP').filter(u => u.t === 'r' && g.reserve(u.nat, 'e').length);
      if (regs.length) {
        const o = await g.choose('FP', 'cardTarget', 'Upgrade which Regular to an Elite?', regs.map(u => ({ label: `${NATNAME[u.nat]} Regular`, unit: u.id })));
        const u = g.units[o.unit]; const e = g.reserve(u.nat, 'e')[0]; e.loc = u.loc; e.in = u.in; g.removeUnit(u); g.msg(`The Grey Company: a ${NATNAME[u.nat]} Elite joins in ${rname(r)}.`, 'FP');
      }
      await g.draw('FP', 'strategy', 2); await g.enforceHand('FP'); g.emit('units');
    },
  },
  // ---------- Free Peoples strategy ----------
  'fp.strategy.01': { can: g => REG[loc(g, 'aragorn')] && g.hasArmy(loc(g, 'aragorn'), 'FP') && !FPNAT(loc(g, 'aragorn')), play: () => 'table' },
  'fp.strategy.02': { can: () => true, play: g => { g.advance('elves', 'card'); return 'table'; } },
  'fp.strategy.03': { can: () => true, play: g => { g.advance('north', 'card'); return 'table'; } },
  'fp.strategy.04': {
    can: g => g.movableCompanions().length > 0,
    play: async g => { await g.moveCompanions({}); if (['erebor', 'ered-luin'].some(r => g.charsAt(r, 'FP').length)) { g.activate('dwarves'); g.nations.dwarves.steps = 0; g.msg('The Dwarves go to War!', 'FP'); } },
  },
  'fp.strategy.05': {
    can: g => spiritTargets(g).length > 0,
    play: async g => { const r = await pickRegion(g, 'FP', 'cardTarget', 'Strike which Shadow army?', spiritTargets(g)); await g.extraAttack(shPart(g, r), 5, 5, 'The Spirit of Mordor'); g.cleanup(r); },
  },
  'fp.strategy.06': {
    can: g => ['osgiliath', 'south-ithilien', 'north-ithilien'].some(r => g.hasArmy(r, 'SH', false)),
    play: async g => {
      const r = await pickRegion(g, 'FP', 'cardTarget', "Faramir's Rangers strike at…", ['osgiliath', 'south-ithilien', 'north-ithilien'].filter(r => g.hasArmy(r, 'SH', false)));
      await g.extraAttack(shArmyPart(g, r), 3, 5, "Faramir's Rangers"); g.cleanup(r);
      if (g.hasArmy('osgiliath', 'FP') && !g.hasArmy('osgiliath', 'SH', false)) { await rec(g, 'FP', 'gondor', 'osgiliath'); await g.recruit('gondor', 'l', 'osgiliath'); }
    },
  },
  'fp.strategy.07': {
    can: g => g.movableCompanions().length > 0,
    play: async g => { await g.moveCompanions({}); if (['the-shire', 'bree'].some(r => g.charsAt(r, 'FP').length)) { g.activate('north'); g.nations.north.steps = 0; g.msg('The North goes to War!', 'FP'); } },
  },
  'fp.strategy.08': {
    can: () => true,
    play: async g => { const o = await g.choose('FP', 'politics', 'Wisdom of Elrond: which Nation?', g.fpNations().filter(n => g.nations[n].steps > 0 || !g.nations[n].active).map(n => ({ label: NATNAME[n], nat: n }))); if (o) { g.activate(o.nat, 'card'); g.advance(o.nat, 'card'); } },
  },
  'fp.strategy.09': { can: g => g.nations.gondor.active, play: async g => { g.advance('rohan', 'card'); await rec(g, 'FP', 'rohan', 'edoras'); if (recruitable(g, 'FP', 'edoras')) await g.recruit('rohan', 'l', 'edoras'); } },
  'fp.strategy.10': {
    can: g => helpTargets(g).length > 0,
    play: async g => {
      const opts = helpTargets(g); const o = await g.choose('FP', 'attack', 'Help Unlooked For: relieve which siege?', opts.map(x => ({ label: `${rname(x.from)} → ${rname(x.at)}`, ...x })));
      const grp = await g.pickArmy('FP', o.from, 'Which units attack?', { atWarOnly: false });
      if (grp) await g.battle({ side: 'FP', from: o.from, at: o.at, mode: 'field', units: grp.units, chars: grp.chars, fpDiceMinus: 1 });
    },
  },
  'fp.strategy.11': {
    can: g => g.atWar('rohan') && IDS.some(r => REG[r].nation === 'rohan' && g.armyN(g.unitsAt(r, 'FP')) > 0) && wosesDests(g).length > 0,
    play: async g => {
      const srcs = IDS.filter(r => REG[r].nation === 'rohan' && g.armyN(g.unitsAt(r, 'FP')) > 0);
      const r = await pickRegion(g, 'FP', 'armySrc', 'Paths of the Woses: which army?', srcs);
      const inside = !g.hasArmy(r, 'FP', false);
      const grp = await g.pickArmy('FP', r, 'Which units go?', { inside });
      if (!grp) return;
      const d = await pickRegion(g, 'FP', 'armyDest', 'To', wosesDests(g));
      g.moveGroup('FP', grp, r, d); await g.stacking(d, 'FP');
    },
  },
  'fp.strategy.12': {
    can: g => IDS.some(r => g.hasArmy(r, 'FP', false) && g.charsAt(r, 'FP', false).some(c => CH[c].role === 'Companion')),
    play: g => cardMove(g, 'FP', { steps: 2, srcs: IDS.filter(r => g.hasArmy(r, 'FP', false) && g.charsAt(r, 'FP', false).some(c => CH[c].role === 'Companion')) }),
  },
  'fp.strategy.13': {
    can: g => g.atWar('elves') && IDS.some(r => REG[r].coastal && g.hasArmy(r, 'FP') && recruitable(g, 'FP', r)),
    play: async g => { const r = await pickRegion(g, 'FP', 'cardTarget', "Círdan's Ships land in…", IDS.filter(r => REG[r].coastal && g.hasArmy(r, 'FP') && recruitable(g, 'FP', r))); await rec(g, 'FP', 'elves', r, ['r', 'e'], 2); },
  },
  'fp.strategy.14': recLead('gondor', 'minas-tirith'),
  'fp.strategy.15': recDraw('elves', 'lorien'),
  'fp.strategy.16': {
    can: g => theodenRegions(g).length > 0,
    play: async g => { const r = await pickRegion(g, 'FP', 'cardTarget', 'Riders of Théoden muster in…', theodenRegions(g)); await rec(g, 'FP', 'rohan', r); await g.recruit('rohan', 'l', r); },
  },
  'fp.strategy.17': recLead('north', 'carrock'),
  'fp.strategy.18': recLead('gondor', 'dol-amroth'),
  'fp.strategy.19': { can: g => recruitable(g, 'FP', 'dale'), play: async g => { await g.recruit('north', 'r', 'dale', 2); await g.stacking('dale', 'FP'); await g.draw('FP', 'strategy'); await g.enforceHand('FP'); } },
  'fp.strategy.20': { can: g => recruitable(g, 'FP', 'the-shire') || recruitable(g, 'FP', 'ered-luin'), play: async g => { await rec(g, 'FP', 'north', 'the-shire'); await rec(g, 'FP', 'dwarves', 'ered-luin'); await g.draw('FP', 'strategy'); await g.enforceHand('FP'); } },
  'fp.strategy.21': recDraw('elves', 'rivendell'),
  'fp.strategy.22': recLead('dwarves', 'erebor'),
  'fp.strategy.23': {
    can: g => IDS.some(r => REG[r].nation === 'rohan' && REG[r].settlement && REG[r].settlement !== 'Fortification' && recruitable(g, 'FP', r)),
    play: async g => { const r = await pickRegion(g, 'FP', 'cardTarget', 'Éomer musters in…', IDS.filter(r => REG[r].nation === 'rohan' && REG[r].settlement && REG[r].settlement !== 'Fortification' && recruitable(g, 'FP', r))); await rec(g, 'FP', 'rohan', r); await g.recruit('rohan', 'l', r); },
  },
  'fp.strategy.24': recDraw('elves', 'woodland-realm'),

  // ---------- Shadow character ----------
  'sh.character.01': { can: () => true, play: g => special(g, 'SH', 'sh.character.01') },
  'sh.character.02': { can: () => true, play: g => special(g, 'SH', 'sh.character.02') },
  'sh.character.03': { can: () => true, play: g => special(g, 'SH', 'sh.character.03') },
  'sh.character.04': { can: () => true, play: g => special(g, 'SH', 'sh.character.04') },
  'sh.character.05': { can: g => outsideFPSettlement(g), play: g => g.huntTile({ source: 'card', trigger: 'sh.character.05', cardOpts: {} }) },
  'sh.character.06': { can: g => outsideFPSettlement(g), play: g => g.huntTile({ source: 'card', trigger: 'sh.character.06', cardOpts: { noReduce: true } }) },
  'sh.character.07': { can: g => outsideFPSettlement(g), play: g => g.huntTile({ source: 'card', trigger: 'sh.character.07', cardOpts: { randomFirst: true } }) },
  'sh.character.08': {
    can: g => outsideFPSettlement(g),
    play: async g => { const t = g.fel.guide === 'gollum' ? 6 : 4; const r = [g.die(), g.die(), g.die()]; const h = r.filter(v => v >= t).length; g.msg(`Candles of Corpses: rolled ${r.join(' ')}.`, 'SH'); if (h) await g.corrupt(h); },
  },
  'sh.character.09': {
    can: g => g.fel.mordor === null && g.fel.progress >= 1,
    play: async g => { await g.moveNazgul({ nazOnly: true }); if (nazAt(g, g.fel.loc)) await g.reveal(); },
  },
  'sh.character.10': {
    can: g => g.fel.mordor === null && g.fel.progress >= 1,
    play: async g => { const r = await pickRegion(g, 'SH', 'cruelWeather', 'Cruel Weather: drive the Fellowship to…', REG[g.fel.loc].adj); g.fel.loc = r; g.msg(`Cruel Weather drives the Fellowship to ${rname(r)}.`, 'SH'); g.emit('fellowship'); },
  },
  'sh.character.11': {
    can: g => g.fel.mordor === null && g.fel.progress >= 1,
    play: async g => {
      await g.moveNazgul({ nazOnly: true });
      if (!nazAt(g, g.fel.loc)) return;
      const tc = g.table.FP.filter(c => CARDS[c].type === 'C');
      const opts = [{ label: 'Make a Hunt roll', v: 'hunt' }]; if (tc.length) opts.push({ label: 'Discard a Free Peoples Character card from the table', v: 'disc' });
      const o = await g.choose('SH', 'cardOpt', 'The Nazgûl Strike!', opts, { confirm: true });
      if (o.v === 'disc') { const c = await g.choose('SH', 'tableDiscard', 'Discard which card?', tc.map(x => ({ label: CARDS[x].title, card: x }))); g.discardTable('FP', c.card); }
      else await g.huntRoll({ trigger: 'sh.character.11' });
    },
  },
  'sh.character.12': { can: g => g.fel.revealed, play: g => g.corrupt(g.fel.corruption <= 3 ? 2 : 1) },
  'sh.character.13': {
    can: g => g.fel.revealed,
    play: async g => {
      if (g.fel.guide === 'gollum' || !g.fellowship().length) return g.corrupt(1);
      const c = g.randomCompanion();
      const o = await g.choose('FP', 'lure', `Lure of the Ring: ${cname(c)} is tempted`, [{ label: `${cname(c)} leaves forever (eliminate)`, v: 'kill' }, { label: `Take ${g.level(c)} Corruption`, v: 'ring' }], { confirm: true });
      if (o.v === 'kill') await g.companionCasualty(c); else await g.corrupt(g.level(c));
    },
  },
  'sh.character.14': {
    can: g => g.fel.revealed,
    play: async g => {
      if (g.fel.guide === 'gollum' || !g.fellowship().length) return g.corrupt(1);
      const t = g.drawTile(); if (!t) return;
      g.msg(`The Breaking of the Fellowship: drew ${t.value === 'eye' ? 'Eye' : t.value}.`, 'SH');
      const n = t.value === 'eye' || (t.id.startsWith('special') && !t.sh) ? 0 : t.value === 'die' ? g.die() : Math.max(0, parseInt(t.value, 10));
      g.retireTile(t);
      if (!n) return;
      const f = g.fellowship(); const pick = await g.pickMany('FP', 'separate', `Separate ${Math.min(n, f.length)} Companion(s)`, f.map(c => ({ label: cname(c), char: c })), { min: Math.min(n, f.length), max: Math.min(n, f.length) });
      const where = REG[g.fel.loc] ? g.fel.loc : (g.fel.mordorFrom || 'rivendell');
      for (const x of pick) { if (x.char === 'smeagol') g.smeagolLeaves(); else if (g.fel.mordor !== null) { g.chars[x.char].loc = 'removed'; } else { g.chars[x.char].loc = where; g.chars[x.char].in = false; } }
      g.msg(`${pick.map(x => cname(x.char)).join(', ')} are separated from the Fellowship.`, 'SH');
      await g.afterFellowshipChange(); g.emit('units');
    },
  },
  'sh.character.15': { can: () => true, play: () => 'table' },
  'sh.character.16': { can: () => true, play: () => 'table' },
  'sh.character.17': { can: () => true, play: () => 'table' },
  'sh.character.18': {
    can: g => g.dice.SH.some(d => !d.used),
    play: async g => {
      const ds = g.dice.SH.map((d, i) => i).filter(i => !g.dice.SH[i].used);
      const pick = await g.pickMany('SH', 'lidless', 'The Lidless Eye: turn up to 3 dice into Eyes', ds.map(i => ({ label: g.dice.SH[i].f, die: i })), { min: 0, max: 3 });
      for (const p of pick) { g.dice.SH[p.die].used = true; g.dice.SH[p.die].f = 'Y'; g.box.eyes++; }
      g.msg(`${pick.length} dice join the Hunt.`, 'SH'); g.emit('dice'); g.emit('hunt');
    },
  },
  'sh.character.19': {
    can: g => spellsTargets(g).length > 0,
    play: async g => {
      const opts = spellsTargets(g); const o = await g.choose('SH', 'cardTarget', 'Dreadful Spells: strike which army?', opts.map(x => ({ label: `${rname(x.from)} → ${rname(x.at)}`, ...x })));
      const n = g.unitsAt(o.from, 'SH').filter(u => u.t === 'n').length + (loc(g, 'witch-king') === o.from ? 1 : 0);
      await g.extraAttack(fpPart(g, o.at), n, 5, 'Dreadful Spells'); g.cleanup(o.at);
    },
  },
  'sh.character.20': {
    can: g => grondTargets(g, u => true, true).length > 0,
    play: async g => { const r = await pickRegion(g, 'SH', 'attack', 'Grond: assault which Stronghold?', grondTargets(g, u => true, true)); const grp = await g.pickArmy('SH', r, 'Which units assault?', { atWarOnly: true }); if (grp) await g.battle({ side: 'SH', from: r, at: r, mode: 'siege', units: grp.units, chars: grp.chars, rounds: 3, noFpCardFirst: true }); },
  },
  'sh.character.21': { can: g => g.inPlay('saruman'), play: () => 'table' },
  'sh.character.22': { can: g => g.inPlay('saruman') && !g.nations.rohan.active, play: () => 'table' },
  'sh.character.23': {
    can: () => true,
    play: async g => {
      if (g.movableNazgul().length) await g.moveNazgul({ nazOnly: true });
      const opts = [{ label: 'Nothing more', v: 0 }];
      if (nazArmies(g).some(r => g.armyDests('SH', r, g.unitsAt(r, 'SH', false).filter(army)).length)) opts.push({ label: 'Move up to 2 Armies with Nazgûl', v: 1 });
      if (g.attackSources('SH', false).some(s => !s.inside && (g.unitsAt(s.r, 'SH', false).some(u => u.t === 'n') || loc(g, 'witch-king') === s.r))) opts.push({ label: 'Attack with an Army with Nazgûl', v: 2 });
      const o = await g.choose('SH', 'cardOpt', 'The Ringwraiths Are Abroad', opts, { confirm: true });
      if (o.v === 1) for (let i = 0; i < 2; i++) { const ok = await cardMove(g, 'SH', { steps: 1, srcs: nazArmies(g) }); if (!ok) break; }
      if (o.v === 2) await g.attackAction('SH', false, s => !s.inside && (g.unitsAt(s.r, 'SH', false).some(u => u.t === 'n') || loc(g, 'witch-king') === s.r));
    },
  },
  'sh.character.24': {
    can: g => g.inPlay('witch-king'),
    play: async g => {
      const wk = loc(g, 'witch-king');
      const o = await g.choose('SH', 'cardOpt', 'The Black Captain Commands', [{ label: `Recruit 2 Nazgûl with the Witch-king`, v: 1 }, { label: 'Move Nazgûl', v: 2 }], { confirm: true });
      if (o.v === 1) await g.recruit('sauron', 'n', wk, 2); else await g.moveNazgul({ nazOnly: true });
      const w = loc(g, 'witch-king');
      if (REG[w] && g.hasArmy(w, 'SH', false)) {
        const opts = [{ label: 'Nothing more', v: 0 }];
        if (g.armyDests('SH', w, g.unitsAt(w, 'SH', false).filter(army)).length) opts.push({ label: "Move the Witch-king's Army", v: 1 });
        if (g.attackSources('SH', false).some(s => s.r === w && !s.inside)) opts.push({ label: "Attack with the Witch-king's Army", v: 2 });
        const p = await g.choose('SH', 'cardOpt', 'Then…', opts, { confirm: true });
        if (p.v === 1) await cardMove(g, 'SH', { steps: 1, srcs: [w] });
        if (p.v === 2) await g.attackAction('SH', false, s => s.r === w && !s.inside);
      }
    },
  },
  // ---------- Shadow strategy ----------
  'sh.strategy.01': {
    can: g => ['rivendell', 'lorien', 'grey-havens', 'woodland-realm'].some(r => g.ctrl[r] === 'SH'),
    play: async g => { for (const r of ['rivendell', 'lorien', 'grey-havens', 'woodland-realm']) { if (g.besieged(r)) continue; const n = g.unitsAt(r, 'FP').filter(u => u.nat === 'elves' && army(u)).length; if (n) await g.extraAttack(fpPart(g, r), n, 6, `Return to Valinor (${rname(r)})`); g.cleanup(r); } },
  },
  'sh.strategy.02': {
    can: g => g.inPlay('saruman') && grondTargets(g, u => u.nat === 'isengard', false).length > 0,
    play: async g => { const r = await pickRegion(g, 'SH', 'attack', 'The Fighting Uruk-hai assault…', grondTargets(g, u => u.nat === 'isengard', false)); const grp = await g.pickArmy('SH', r, 'Which units assault?', { atWarOnly: true }); if (grp) await g.battle({ side: 'SH', from: r, at: r, mode: 'siege', units: grp.units, chars: grp.chars, rounds: 3, noFpCardFirst: true }); },
  },
  'sh.strategy.03': {
    can: g => g.besieged('minas-tirith') && g.siegeDefender('minas-tirith') === 'FP',
    play: g => { const l = g.unitsAt('minas-tirith', 'FP').find(u => u.t === 'l'); if (l) { g.removeUnit(l); g.msg('Denethor\'s Folly: a Leader in Minas Tirith is lost.', 'SH'); } return 'table'; },
  },
  'sh.strategy.04': {
    can: g => g.shNations().every(n => g.atWar(n)) && g.dice.FP.some(d => !d.used && d.f === 'W'),
    play: g => { let k = 0; for (const d of g.dice.FP) if (!d.used && d.f === 'W') { d.used = true; k++; } g.msg(`The Day Without Dawn: ${k} Will of the West dice are lost.`, 'SH'); g.emit('dice'); },
  },
  'sh.strategy.05': { can: () => true, play: () => 'table' },
  'sh.strategy.06': {
    can: g => stormNations(g).length > 0,
    play: async g => {
      const o = await g.choose('SH', 'politics', 'Stormcrow: which Nation?', stormNations(g).map(n => ({ label: NATNAME[n], nat: n })));
      g.nations[o.nat].steps = Math.min(3, g.nations[o.nat].steps + 1); g.msg(`${NATNAME[o.nat]} fall back on the Political Track.`, 'SH');
      const us = g.units.filter(u => u.nat === o.nat && REG[u.loc] && u.t !== 'n');
      if (us.length) { const c = await g.choose('FP', 'casualty', `Stormcrow: eliminate a ${NATNAME[o.nat]} unit`, us.map(u => ({ label: `${TYPE[u.t]} in ${rname(u.loc)}`, unit: u.id, region: u.loc }))); const u = g.units[c.unit]; const r = u.loc; g.removeUnit(u); g.cleanup(r); }
      g.emit('politics'); g.emit('units');
    },
  },
  'sh.strategy.07': {
    can: g => IDS.some(r => g.hasArmy(r, 'SH', false)),
    play: g => cardMove(g, 'SH', { steps: 3, srcs: IDS.filter(r => g.hasArmy(r, 'SH', false)), endFriendly: true }),
  },
  'sh.strategy.08': {
    can: g => IDS.some(r => g.hasArmy(r, 'SH', false)),
    play: async g => { const ex = new Set(); for (let i = 0; i < 2; i++) { const ok = await cardMove(g, 'SH', { steps: 2, srcs: IDS.filter(r => g.hasArmy(r, 'SH', false)), endFriendly: true, exclude: ex }); if (!ok) break; } },
  },
  'sh.strategy.09': {
    can: g => g.shNations().every(n => g.atWar(n)),
    play: async g => {
      const ex = new Set();
      for (let i = 0; i < 4; i++) {
        const srcs = g.armyMoveSources('SH', false).filter(r => g.unitsAt(r, 'SH', false).some(u => army(u) && !ex.has(u.id)));
        if (!srcs.length) break;
        if (i > 0 && !(await g.yesno('SH', 'cardOpt', `Move another army? (${4 - i} left)`))) break;
        const r = await pickRegion(g, 'SH', 'armySrc', 'Move which Army?', srcs);
        const grp = await g.pickArmy('SH', r, 'Which units move?', { exclude: ex }); if (!grp) break;
        const d = await pickRegion(g, 'SH', 'armyDest', 'Move to', g.armyDests('SH', r, grp.units));
        if (!d) break;
        g.moveGroup('SH', grp, r, d, ex); await g.stacking(d, 'SH');
      }
    },
  },
  'sh.strategy.10': {
    can: g => g.atWar('southrons') && g.hasArmy('umbar', 'SH', false),
    play: async g => {
      const grp = await g.pickArmy('SH', 'umbar', 'Which units sail?', {}); if (!grp) return;
      const d = await pickRegion(g, 'SH', 'armyDest', 'The Corsairs land in…', ['anfalas', 'dol-amroth', 'lamedon', 'pelargir'].filter(r => !(g.besieged(r) && g.siegeDefender(r) === 'SH')));
      const fpOut = g.hasArmy(d, 'FP', false);
      if (fpOut) {
        for (const u of grp.units) { u.loc = d; } for (const c of grp.chars) g.chars[c].loc = d;
        g.msg(`The Corsairs of Umbar land in ${rname(d)} and attack!`, 'SH'); g.cleanup('umbar');
        // fight: attacker stands in the same region against the field army
        await g.battle({ side: 'SH', from: d, at: d, mode: 'field', units: grp.units, chars: grp.chars, mustContinue: true });
      } else {
        g.moveGroup('SH', grp, 'umbar', d);
        if (g.besieged(d) || (g.isStronghold(d) && g.ctrl[d] === 'FP' && g.hasArmy(d, 'FP', true))) { /* lands to besiege */ }
        else if (g.isStronghold(d) && g.ctrl[d] === 'FP' && g.unitsAt(d, 'FP').length) { for (const u of g.unitsAt(d, 'FP')) u.in = true; }
      }
      await g.stacking(d, 'SH');
    },
  },
  'sh.strategy.11': {
    can: g => g.atWar('isengard') && dunRegions(g).length > 0,
    play: async g => {
      const r = await pickRegion(g, 'SH', 'cardTarget', 'Rage of the Dunlendings: muster in…', dunRegions(g));
      await g.recruit('isengard', 'r', r, 2);
      const mv = g.units.filter(u => u.nat === 'isengard' && army(u) && ['north-dunland', 'south-dunland'].includes(u.loc) && !u.in && u.loc !== r);
      if (mv.length) { const pick = await g.pickMany('SH', 'armyUnits', 'Move up to 4 Isengard units from the Dunlands too?', mv.map(u => ({ label: `${TYPE[u.t]} from ${rname(u.loc)}`, unit: u.id })), { min: 0, max: 4 }); for (const p of pick) { const u = g.units[p.unit]; const f = u.loc; u.loc = r; g.cleanup(f); } g.entered('SH', r); }
      await g.stacking(r, 'SH');
    },
  },
  'sh.strategy.12': {
    can: g => g.inPlay('witch-king'),
    play: async g => { const f = loc(g, 'witch-king'); g.chars['witch-king'].loc = 'angmar'; g.chars['witch-king'].in = false; g.cleanup(f); g.msg('The Witch-king returns to Angmar.', 'SH'); if (recruitable(g, 'SH', 'angmar')) { await g.recruit('sauron', 'r', 'angmar', 2); await g.recruit('sauron', 'e', 'angmar'); await g.stacking('angmar', 'SH'); } },
  },
  'sh.strategy.13': { can: g => g.atWar('isengard') && shArmyRegions(g).length > 0, play: async g => { const r = await pickRegion(g, 'SH', 'cardTarget', 'Recruit in…', shArmyRegions(g)); await rec(g, 'SH', 'isengard', r); } },
  'sh.strategy.14': { can: g => g.atWar('sauron') && shArmyRegions(g).length > 0, play: async g => { const r = await pickRegion(g, 'SH', 'cardTarget', 'Recruit in…', shArmyRegions(g)); await rec(g, 'SH', 'sauron', r); } },
  'sh.strategy.15': {
    can: g => g.atWar('sauron') && g.units.some(u => u.nat === 'sauron' && u.t === 'r' && REG[u.loc]) && g.reserve('sauron', 'e').length,
    play: async g => {
      for (let i = 0; i < 2; i++) {
        const rs = g.units.filter(u => u.nat === 'sauron' && u.t === 'r' && REG[u.loc]); if (!rs.length || !g.reserve('sauron', 'e').length) break;
        const regs = [...new Set(rs.map(u => u.loc))];
        const r = await pickRegion(g, 'SH', 'cardTarget', 'Hill-Trolls: upgrade a Regular in…', regs);
        const u = rs.find(x => x.loc === r); const e = g.reserve('sauron', 'e')[0]; e.loc = u.loc; e.in = u.in; g.removeUnit(u);
      }
      g.msg('Hill-Trolls join the armies of Sauron.', 'SH'); g.emit('units');
    },
  },
  'sh.strategy.16': {
    can: g => g.inPlay('saruman'),
    play: async g => { for (const r of ['north-dunland', 'south-dunland']) if (recruitable(g, 'SH', r)) { await g.recruit('isengard', 'r', r, 2); await g.stacking(r, 'SH'); } if (recruitable(g, 'SH', 'orthanc')) await rec(g, 'SH', 'isengard', 'orthanc', ['r', 'e'], 2); },
  },
  'sh.strategy.17': {
    can: g => seSettlements(g).length > 0,
    play: async g => { const ex = []; for (let i = 0; i < 3; i++) { const regs = seSettlements(g).filter(r => !ex.includes(r)); if (!regs.length) break; const r = await pickRegion(g, 'SH', 'cardTarget', `Many Kings: settlement ${i + 1} of 3`, regs); ex.push(r); await g.recruit('southrons', 'r', r, 2); await g.stacking(r, 'SH'); } },
  },
  'sh.strategy.18': { can: g => g.inPlay('aragorn') && recruitable(g, 'SH', 'minas-morgul'), play: async g => { await g.recruit('sauron', 'r', 'minas-morgul', 5); await g.recruit('sauron', 'n', 'minas-morgul', 1); await g.stacking('minas-morgul', 'SH'); } },
  'sh.strategy.19': {
    can: g => ['mount-gram', 'moria'].some(r => recruitable(g, 'SH', r)),
    play: async g => { const r = await pickRegion(g, 'SH', 'cardTarget', 'Shadows on the Misty Mountains: where?', ['mount-gram', 'moria'].filter(r => recruitable(g, 'SH', r))); await rec(g, 'SH', 'sauron', r, ['r', 'e'], 2); await g.recruit('sauron', 'n', r); },
  },
  'sh.strategy.20': { can: g => ['dol-guldur', 'mount-gundabad'].some(r => recruitable(g, 'SH', r)), play: async g => { for (const r of ['dol-guldur', 'mount-gundabad']) if (recruitable(g, 'SH', r)) { await g.recruit('sauron', 'r', r, 3); await g.stacking(r, 'SH'); } } },
  'sh.strategy.21': {
    can: g => g.atWar('southrons') && hordeRegions(g).length > 0,
    play: async g => { const r = await pickRegion(g, 'SH', 'cardTarget', 'Horde from the East gathers in…', hordeRegions(g)); await g.recruit('southrons', 'r', r, 5); await g.stacking(r, 'SH'); },
  },
  'sh.strategy.22': {
    can: g => ['angmar', 'ettenmoors', 'weather-hills', 'trollshaws'].some(r => recruitable(g, 'SH', r)),
    play: async g => { for (const r of ['angmar', 'ettenmoors', 'weather-hills']) if (recruitable(g, 'SH', r)) await g.recruit('sauron', 'r', r); if (recruitable(g, 'SH', 'trollshaws')) await g.recruit('sauron', 'e', 'trollshaws'); for (const r of ['angmar', 'ettenmoors', 'weather-hills', 'trollshaws']) { g.entered('SH', r); await g.stacking(r, 'SH'); } },
  },
  'sh.strategy.23': { can: g => g.shNations().every(n => g.atWar(n)), play: async g => { if (recruitable(g, 'SH', 'gorgoroth')) await g.recruit('southrons', 'r', 'gorgoroth', 5); if (recruitable(g, 'SH', 'nurn')) await g.recruit('sauron', 'r', 'nurn', 5); await g.stacking('gorgoroth', 'SH'); await g.stacking('nurn', 'SH'); } },
  'sh.strategy.24': {
    can: g => g.atWar('sauron') && sauronSH(g).length > 0,
    play: async g => { const ex = []; for (let i = 0; i < 3; i++) { const regs = sauronSH(g).filter(r => !ex.includes(r)); if (!regs.length) break; const r = await pickRegion(g, 'SH', 'cardTarget', `Pits of Mordor: Stronghold ${i + 1} of 3`, regs); ex.push(r); await g.recruit('sauron', 'r', r, 2); await g.stacking(r, 'SH'); } },
  },
};

// ---------- helpers ----------
function recLead(nat, r) { return { can: g => recruitable(g, 'FP', r), play: async g => { await rec(g, 'FP', nat, r); await g.recruit(nat, 'l', r); } }; }
function recDraw(nat, r) { return { can: g => recruitable(g, 'FP', r), play: async g => { await rec(g, 'FP', nat, r); await g.draw('FP', 'strategy'); await g.enforceHand('FP'); } }; }
function ents() {
  return {
    can: g => g.inPlay('gandalf-white') && g.charsAt('fangorn', 'FP').length > 0,
    play: async g => {
      const P = shPart(g, 'orthanc');
      if (g.armyN(g.part(P))) { await g.extraAttack(P, 3, 4, 'The Ents Awake'); if (!g.armyN(g.part(P))) { for (const c of g.charsAt('orthanc', 'SH')) g.killChar(c); for (const u of g.unitsAt('orthanc', 'SH')) g.removeUnit(u); } }
      else if (g.chars.saruman.loc === 'orthanc') g.killChar('saruman');
      g.cleanup('orthanc');
      const gw = loc(g, 'gandalf-white');
      if (gw === 'fangorn' || (REG[gw] && REG[gw].nation === 'rohan')) {
        const cs = g.hands.FP.filter(c => CARDS[c].type === 'C' && CARD_FX[c] && CARD_FX[c].can(g, 'FP'));
        if (cs.length) { const o = await g.choose('FP', 'freeCard', 'Play another Character card for free?', [{ label: 'No', none: true }, ...cs.map(c => ({ label: CARDS[c].title, card: c }))], { confirm: true }); if (!o.none) await g.playCard('FP', o.card, 'free'); }
      }
    },
  };
}
function eaglesTargets(g) {
  const fpComp = IDS.filter(r => g.hasArmy(r, 'FP') && g.charsAt(r, 'FP').some(c => CH[c].role === 'Companion'));
  return IDS.filter(r => g.hasArmy(r, 'SH') && g.unitsAt(r, 'SH').some(u => u.t === 'n') && fpComp.some(f => f === r || REG[f].adj.includes(r)));
}
function deadMenWho(g) { return ['aragorn', 'strider'].filter(c => REG[loc(g, c)] && REG[loc(g, c)].nation === 'rohan'); }
function spiritTargets(g) { return IDS.filter(r => new Set(g.unitsAt(r, 'SH').filter(army).map(u => u.nat)).size >= 2); }
function helpTargets(g) {
  const out = [];
  for (const at of IDS) if (g.besieged(at) && g.siegeDefender(at) === 'FP') for (const from of REG[at].adj) if (g.unitsAt(from, 'FP', false).some(u => army(u))) out.push({ from, at });
  return out;
}
function wosesDests(g) {
  const mt = 'minas-tirith';
  const blocked = g.ctrl[mt] === 'SH' || (g.besieged(mt) && g.siegeDefender(mt) === 'FP') || g.hasArmy(mt, 'SH', false);
  return (blocked ? REG[mt].adj : [mt]).filter(r => g.freeRegion('FP', r));
}
function theodenRegions(g) {
  const out = []; if (recruitable(g, 'FP', 'edoras')) out.push('edoras');
  for (const r of IDS) if (REG[r].nation === 'rohan' && r !== 'edoras' && g.charsAt(r, 'FP').some(c => CH[c].role === 'Companion') && recruitable(g, 'FP', r)) out.push(r);
  return out;
}
function outsideFPSettlement(g) { const r = g.fel.loc; return !(REG[r] && REG[r].settlement && g.ctrl[r] === 'FP'); }
function nazAt(g, r) { return REG[r] && (g.unitsAt(r, 'SH').some(u => u.t === 'n') || loc(g, 'witch-king') === r); }
function spellsTargets(g) {
  const out = [];
  for (const from of IDS) {
    if (!g.hasArmy(from, 'SH') || !nazAt(g, from)) continue;
    for (const at of [from, ...REG[from].adj]) if (g.armyN(g.unitsAt(at, 'FP')) > 0) out.push({ from, at });
  }
  return out;
}
function grondTargets(g, unitFilter, needWK) {
  return IDS.filter(r => g.besieged(r) && g.siegeDefender(r) === 'FP' && g.unitsAt(r, 'SH', false).some(u => army(u) && g.atWar(u.nat) && unitFilter(u)) && (!needWK || loc(g, 'witch-king') === r) && !g.shadowBlocked(r));
}
function stormNations(g) {
  const out = new Set();
  const check = r => { if (FPNAT(r) && !g.atWar(REG[r].nation)) out.add(REG[r].nation); };
  if (REG[g.fel.loc]) check(g.fel.loc);
  for (const c of Object.keys(g.chars)) if (CH[c].role === 'Companion' && REG[loc(g, c)]) check(loc(g, c));
  return [...out].filter(n => g.nations[n].steps < 3);
}
function dunRegions(g) { return [...new Set(['north-dunland', 'south-dunland'].flatMap(r => REG[r].adj))].filter(r => free(g, 'SH', r) && !['north-dunland', 'south-dunland'].includes(r)); }
function shArmyRegions(g) {
  return IDS.filter(r => {
    if (g.rulesVersion >= 2) return g.hasArmy(r, 'SH') && recruitable(g, 'SH', r);
    return g.hasArmy(r, 'SH', false) && !g.hasArmy(r, 'FP', false) &&
      (!REG[r].settlement || REG[r].settlement === 'Fortification' || g.ctrl[r] === 'SH');
  });
}
function seSettlements(g) { return IDS.filter(r => REG[r].nation === 'southrons' && REG[r].settlement && recruitable(g, 'SH', r)); }
function hordeRegions(g) { return ['north-rhun', 'east-rhun', 'south-rhun', 'khand', 'far-harad'].filter(r => recruitable(g, 'SH', r)); }
function sauronSH(g) { return ['barad-dur', 'dol-guldur', 'minas-morgul', 'morannon', 'moria', 'mount-gundabad'].filter(r => recruitable(g, 'SH', r)); }
