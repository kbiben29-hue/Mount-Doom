// Spectators: people who join a running game, lose the connection or miss an undo must end up with the same game as the
// host, without ever being asked anything. Usage: node test/spectate.js [games] [startSeed]
import assert from 'node:assert/strict';
import { Game, aiAgent } from '../js/game.js';
import { Link, Audience, MOST_WATCHERS, stateHash } from '../js/online.js';

const N = +process.argv[2] || 4, first = +process.argv[3] || 1;
const tick = () => new Promise(r => setTimeout(r, 0));

// Seats: a limit, one each, and silent ones are let go.
{
  let changes = 0; const seats = new Audience(() => changes++), told = [];
  const conns = Array.from({ length: MOST_WATCHERS + 1 }, (_, i) => ({ send: m => told.push([i, m.type]), close() { this.closed = true; } }));
  conns.slice(0, MOST_WATCHERS).forEach(c => assert.ok(seats.add(c, 0)));
  assert.equal(seats.add(conns[MOST_WATCHERS], 0), false);
  assert.ok(seats.add(conns[0], 0)); assert.equal(changes, MOST_WATCHERS); // asking again is not a second seat
  conns.slice(1).forEach(c => seats.heard(c, 10000));
  seats.beat(13000);
  assert.ok(conns[0].closed); assert.equal(seats.size, MOST_WATCHERS - 1); assert.equal(told.length, MOST_WATCHERS - 1);
}

for (let seed = first; seed < first + N; seed++) {
  const audience = new Audience(); let desyncs = 0, undos = 0, host, over, asked;
  const start = () => ({ type: 'watch-start', seed, log: host.fullLog(), undos });
  const player = async (g, side, q) => { if (g.log.length % 7 === 0) await tick(); return g === host ? aiAgent(g, side, q) : new Promise(() => {}); };
  const begin = log => {
    const g = host = new Game({ seed, replay: log, quiet: !!log, agents: { FP: player, SH: player }, onEvent: type => {
      if (g !== host) return;
      if (type === 'ask') asked = { n: g.log.length, h: stateHash(g) };
      if (type === 'answer') { const n = g.log.length - 1; audience.tell({ type: 'answer', n, a: g.log[n], h: asked?.n === n ? asked.h : undefined, u: undos }); }
    } });
    audience.tell(start());
    g.run().then(o => { if (g === host) over = o; });
  };
  const watcher = () => {
    const w = { g: null, link: null, over: null };
    w.conn = { close() {}, send: m => setTimeout(() => {
      if (m.type === 'watch-start') {
        const link = w.link = new Link(m.undos); link.onDesync = () => desyncs++;
        const g = w.g = new Game({ seed: m.seed, replay: m.log, agents: { FP: link.remote(), SH: link.remote() } });
        g.run().then(o => { if (g === w.g) w.over = o; });
      } else if (m.type === 'answer') w.link.receive(m);
    }, Math.floor(seed * 7 % 3)) };
    w.sit = () => { audience.add(w.conn); w.conn.send(start()); };
    return w;
  };
  begin(null);
  const early = watcher(), late = watcher(), flaky = watcher();
  early.sit(); flaky.sit();
  let undone = 0;
  for (let step = 0; !over; step++) {
    await tick();
    if (step === 20) late.sit();
    if (step === 25) audience.remove(flaky.conn);
    if (step === 40) flaky.sit();
    if (step % 30 === 29 && undone < 3 && host.trail.length > 1) { undone++; undos++; begin(host.fullLog().slice(0, host.trail.at(-2).n)); }
  }
  for (let i = 0; i < 50; i++) await tick();
  for (const w of [early, late, flaky]) {
    assert.equal(w.over?.winner, over.winner); assert.deepEqual(w.g.log, host.log); assert.equal(stateHash(w.g), stateHash(host));
  }
  assert.equal(desyncs, 0);
  console.log(`seed ${seed}: ${over.winner} win on turn ${host.turn}, ${undone} undone, 3 spectators in step OK`);
}
process.exit(0);
