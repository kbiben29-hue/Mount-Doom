import { Game, aiAgent } from '../js/game.js';
const g = new Game({ seed: +process.argv[2] || 2, agents: { FP: aiAgent, SH: aiAgent } });
await g.run();
const f = process.argv[3] ? new RegExp(process.argv[3], 'i') : null;
for (const h of g.history) if (!f || f.test(h.text)) console.log(`[${h.t}] ${h.text}`);
