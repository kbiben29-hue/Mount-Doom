import { Game, aiAgent } from '../js/game.js';
const lords = +process.env.LORDS || 0; // LORDS=2 plays with Lords of Middle-earth, LORDS=1 as saves from before its event cards
const N = +process.argv[2] || 10, start = +process.argv[3] || 1;
const res = { FP: 0, SH: 0, err: 0 }; const reasons = {};
for (let s = start; s < start + N; s++) {
  let asks = 0;
  const agent = (g, side, q) => { if (++asks > 200000) throw new Error('too many decisions'); return aiAgent(g, side, q); };
  const g = new Game({ seed: s, lords, agents: { FP: agent, SH: agent } });
  try {
    const t0 = Date.now();
    const over = await g.run();
    res[over.winner]++; reasons[over.reason] = (reasons[over.reason] || 0) + 1;
    console.log(`seed ${s}: ${over.winner} turn ${g.turn} (${over.reason}) corr=${g.fel.corruption} mordor=${g.fel.mordor} vp SH ${g.vp('SH')} FP ${g.vp('FP')} asks=${asks} ${Date.now() - t0}ms`);
  } catch (e) { res.err++; console.log(`seed ${s}: ERROR turn ${g.turn}`, e.stack.split('\n').slice(0, 6).join('\n')); console.log(g.history.slice(-8).map(h => h.text).join('\n')); }
}
console.log(res, reasons);
