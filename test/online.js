// Online lockstep check: two Games (host and guest) linked by an in-memory channel, each answering its own
// side with the AI. Midway the guest "refreshes": it is thrown away and restarted from the host's log, and
// some messages are lost. Both copies must end the same way. Usage: node test/online.js [games] [startSeed]
import { Game, aiAgent } from '../js/game.js';
import { Link, mergeLogs, stateHash } from '../js/online.js';

const N = +process.argv[2] || 4, start = +process.argv[3] || 1;
const tick = () => new Promise(r => setTimeout(r, 0));
let fails = 0;

for (let seed = start; seed < start + N; seed++) {
  const hostSide = seed % 2 ? 'FP' : 'SH', guestSide = hostSide === 'FP' ? 'SH' : 'FP';
  const ai = async (g, side, q) => { if (Math.random() < 0.3) await tick(); return aiAgent(g, side, q); };
  let desyncs = 0, connected = true, dropped = 0;

  const hl = new Link(); hl.onDesync = () => desyncs++;
  const host = new Game({ seed, agents: { [hostSide]: hl.local(ai), [guestSide]: hl.remote() } });

  let gl, guest, guestRun;
  const startGuest = log => {
    if (gl) gl.send = () => {}; // the old page is gone
    gl = new Link(); gl.onDesync = () => desyncs++;
    gl.send = m => { if (connected) setTimeout(() => hl.receive(m), 0); else dropped++; };
    guest = new Game({ seed, agents: { [guestSide]: gl.local(ai), [hostSide]: gl.remote() }, replay: log });
    guestRun = guest.run().catch(e => e);
  };
  hl.send = m => { if (connected) { const target = gl; setTimeout(() => target.receive(m), 0); } else dropped++; };
  startGuest(null);
  const hostRun = host.run().catch(e => e);

  // disconnect for a while, then the guest refreshes and reconnects (hello with its log → host merges → start)
  let reconnects = 0;
  const chaos = (async () => {
    for (let k = 0; k < 3; k++) {
      while (host.log.length < 120 * (k + 1) && !host.over) await tick();
      if (host.over) return;
      connected = false;
      for (let i = 0; i < 20; i++) await tick();
      const guestLog = guest.log.slice();
      const merged = mergeLogs(host.log, guestLog);
      if (!merged) throw new Error('logs disagree');
      for (let n = host.log.length; n < merged.length; n++) hl.receive({ type: 'answer', n, a: merged[n] });
      connected = true; reconnects++;
      startGuest(merged.slice());
    }
  })();

  const [ho] = await Promise.all([hostRun, chaos]);
  const go = await guestRun;
  const ok = ho && go && ho.winner === go.winner && host.turn === guest.turn && stateHash(host) === stateHash(guest) && host.log.length === guest.log.length && desyncs === 0;
  if (!ok) fails++;
  console.log(`seed ${seed}: host ${hostSide} → ${ho && ho.winner} T${host.turn}, guest → ${go && go.winner} T${guest.turn}, log ${host.log.length}/${guest.log.length}, reconnects ${reconnects}, dropped ${dropped}, desyncs ${desyncs} ${ok ? 'OK' : 'FAIL'}`);
  if (!ho || !ho.winner) console.log(ho);
}
console.log(fails ? `${fails} FAILED` : 'all in sync');
process.exit(fails ? 1 : 0);
