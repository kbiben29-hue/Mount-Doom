// Random agent: exercises every branch, including Back options.
import { Game, aiAgent } from '../js/game.js';
const lords = +process.env.LORDS || 0; // LORDS=2 plays with Lords of Middle-earth, LORDS=1 as saves from before its event cards
const N = +process.argv[2] || 20, start = +process.argv[3] || 1;
let err = 0, done = 0;
for (let s = start; s < start + N; s++) {
  let k = 0, x = s * 9301 + 49297;
  const rnd = () => { x = (x * 9301 + 49297) % 233280; return x / 233280; };
  const agent = (g, side, q) => {
    if (++k > 60000) throw new Error('stuck');
    if (rnd() < 0.5) return aiAgent(g, side, q);
    if (q.type === 'many') { const n = q.min + Math.floor(rnd() * (Math.min(q.max, q.items.length) - q.min + 1)); return q.items.map((_, i) => i).sort(() => rnd() - .5).slice(0, n); }
    return Math.floor(rnd() * q.options.length);
  };
  const g = new Game({ seed: s, lords, agents: { FP: agent, SH: agent } });
  try { await g.run(); done++; } catch (e) { err++; console.log('seed', s, 'turn', g.turn, e.stack.split('\n').slice(0, 4).join(' | ')); }
}
console.log({ done, err });
