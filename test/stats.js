// AI-vs-AI balance report: node test/stats.js [games] [first seed] [weight=value ...] [FP=easy] [SH=normal]
// A difficulty's own numbers can be tried too, e.g. easy.action=5
import { Game, aiAgent } from '../js/game.js';
const lords = process.env.LORDS ? 1 : 0;
import { TUNE } from '../js/ai.js';
import { DEF } from '../js/defence.js';
import { COMBAT } from '../js/combat.js';
import { LEVELS } from '../js/skill.js';
const N = +process.argv[2] || 30, start = +process.argv[3] || 1, skill = {};
for (const a of process.argv.slice(4)) { const [k, v] = a.split('='); if (k === 'FP' || k === 'SH') { if (!LEVELS[v]) throw new Error(`Unknown level ${v}`); skill[k] = v; continue; } const [lv, w] = k.split('.'); if (w) { if (LEVELS[lv]?.[w] === undefined) throw new Error(`Unknown weight ${k}`); LEVELS[lv][w] = +v; continue; } const T = k in TUNE ? TUNE : k in DEF ? DEF : k in COMBAT ? COMBAT : null; if (!T) throw new Error(`Unknown weight ${k}`); T[k] = +v; }
const out = { FP: 0, SH: 0, err: 0 }; const rs = {}; const entry = [], entryCorr = [], turns = [], lost = [], won = [];
for (let s = start; s < start + N; s++) {
  const g = new Game({ seed: s, lords, skill, agents: { FP: aiAgent, SH: aiAgent } });
  let mt = null, mc = null;
  g.onEvent = (t) => { if (t === 'fellowship' && g.fel.mordor !== null && mt === null) { mt = g.turn; mc = g.fel.corruption; } };
  try { const o = await g.run(); out[o.winner]++; rs[o.reason] = (rs[o.reason] || 0) + 1; turns.push(g.turn); lost.push(g.vp('SH')); won.push(g.vp('FP')); if (mt) { entry.push(mt); entryCorr.push(mc); } }
  catch (e) { out.err++; console.log('ERR', s, e.stack.split('\n').slice(0, 3).join(' | ')); }
}
const avg = a => (a.reduce((x, y) => x + y, 0) / (a.length || 1)).toFixed(1);
console.log(out, rs, 'avg turns', avg(turns), 'mordor entered', entry.length, 'avg turn', avg(entry), 'avg corruption at entry', avg(entryCorr), 'avg VP: Shadow', avg(lost), 'Free Peoples', avg(won));
