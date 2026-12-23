// Online undo: two linked games in which both players keep asking for choices back, saying yes or no, changing their
// minds and losing the connection. Both copies must stay the same. Usage: node test/online-undo.js [games] [startSeed]
import assert from 'node:assert/strict';
import { Game, aiAgent } from '../js/game.js';
import { Link, UndoTalk, reconcile, stateHash } from '../js/online.js';

const N = +process.argv[2] || 4, first = +process.argv[3] || 1;
const tick = () => new Promise(r => setTimeout(r, 0));
const total = { asked: 0, yes: 0, no: 0, late: 0, cancelled: 0, both: 0, lostYes: 0, adopted: 0 };

// The rule for picking up after a dropped connection.
assert.deepEqual(reconcile({ log: [1, 2], undos: 0 }, { log: [1, 2, 3], undos: 0 }), { log: [1, 2, 3], undos: 0 });
assert.deepEqual(reconcile({ log: [1, 2, 3], undos: 0 }, { log: [1], undos: 1 }), { log: [1], undos: 1 });
assert.deepEqual(reconcile({ log: [1], undos: 1 }, { log: [1, 2, 3], undos: 0 }), { log: [1], undos: 1 });
assert.deepEqual(reconcile({ log: [1, 2], undos: 1 }, { log: [1, 3, 4], undos: 1 }), { log: [1, 2], undos: 1 });
assert.deepEqual(reconcile({ log: [1], undos: 0 }, null), { log: [1], undos: 0 });

for (let seed = first; seed < first + N; seed++) {
  let s = seed * 7919; // everything the players do comes from the seed
  const rnd = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) / 2 ** 24; };
  const sides = seed % 2 ? ['FP', 'SH'] : ['SH', 'FP'];
  let connected = true, line = 0, desyncs = 0, resyncs = 0;
  const peers = [0, 1].map(i => ({ i, host: i === 0, side: sides[i], theirs: sides[1 - i], undos: 0, mail: [], stopped: false }));
  const post = (from, m) => { if (connected) peers[1 - from.i].mail.push({ m: structuredClone(m), line }); else if (m.type === 'undo-ok') total.lostYes++; };

  function begin(p, log, undos) {
    if (p.link) p.link.send = () => {};
    p.undos = undos; p.stopped = false;
    const link = p.link = new Link(undos); link.onDesync = () => desyncs++;
    link.send = m => post(p, m);
    link.onWait = side => { p.stopped = !!side; };
    const t = p.talk = new UndoTalk({ host: p.host, undos, send: m => post(p, m) });
    t.onRefused = late => { total[late ? 'late' : 'no']++; };
    t.onUndo = (n, u, mine) => { if (!mine) total.yes++; begin(p, p.g.fullLog().slice(0, n), u); };
    t.onConflict = () => { if (!p.host) post(p, { type: 'resync' }); };
    // The player thinks for a while, and not at all while a request is on screen.
    const player = async (g, side, q) => {
      p.stopped = true;
      do await tick(); while (g === p.g && (rnd() < 0.3 || p.talk.asked || p.talk.incoming));
      if (g !== p.g) return new Promise(() => {});
      p.stopped = false;
      return q.type === 'choose' && rnd() < 0.1 ? Math.floor(rnd() * q.options.length) : aiAgent(g, side, q);
    };
    // The Action roll makes one copy lag behind the other.
    const g = p.g = new Game({ seed, replay: log, quiet: undos > 0, onTurnStep: async () => { for (let k = Math.floor(rnd() * 12); k > 0; k--) await tick(); }, agents: { [p.side]: link.local(player), [p.theirs]: link.remote() } });
    p.over = null; g.run().then(o => { if (p.g === g) p.over = o; }, e => { throw e; });
  }
  const [host, guest] = peers;
  const startGuest = () => { begin(guest, host.g.fullLog(), host.undos); };
  function reconnect() {
    line++; connected = true; host.mail = []; guest.mail = []; host.talk.clear(); guest.talk.clear();
    const mine = host.g.fullLog(), r = reconcile({ log: mine, undos: host.undos }, { log: guest.g.fullLog(), undos: guest.undos });
    if (r.undos !== host.undos) { total.adopted++; begin(host, r.log, r.undos); }
    else for (let n = mine.length; n < r.log.length; n++) host.link.receive({ type: 'answer', n, a: r.log[n], u: r.undos });
    begin(guest, r.log, r.undos);
  }
  begin(host, null, 0); begin(guest, null, 0);

  let steps = 0, down = 0;
  while (!(host.over && guest.over)) {
    if (++steps > 60000) assert.fail(`seed ${seed} got stuck at ${host.g.log.length}/${guest.g.log.length}`);
    await tick();
    if (!connected) { if (--down <= 0) reconnect(); }
    else if (rnd() < 0.002) { connected = false; down = 5 + Math.floor(rnd() * 20); }
    for (const p of peers) {
      while (p.mail.length && rnd() < 0.6) {
        const { m, line: l } = p.mail.shift(); if (l !== line) continue;
        if (m.type === 'answer') p.link.receive(m);
        else if (m.type === 'resync') { resyncs++; startGuest(); host.talk.clear(); guest.mail = []; host.mail = []; }
        else { if (m.type === 'undo-ask' && p.talk.asked) total.both++; p.talk.receive(m, p.theirs); }
      }
      const t = p.talk;
      if (!p.stopped || p.over) continue;
      if (t.asked) { if (rnd() < 0.05) { total.cancelled++; t.cancel(); } }
      else if (t.incoming) {
        if (t.caughtUp(p.g) && rnd() < 0.4) {
          const cut = rnd() < 0.05; if (cut && connected) { connected = false; down = 8; } // the line drops as they say yes
          t.reply(p.g, rnd() < 0.7);
        }
      } else if (connected && steps < 20000 && rnd() < 0.05) {
        const last = p.g.undoPoint(p.side, x => x.side !== p.side);
        if (last) { total.asked++; t.ask(last.n, p.g.log.length); }
      }
    }
  }
  assert.equal(stateHash(host.g), stateHash(guest.g));
  assert.deepEqual(host.g.log, guest.g.log);
  assert.equal(host.over.winner, guest.over.winner);
  assert.equal(host.undos, guest.undos);
  assert.equal(desyncs, 0);
  console.log(`seed ${seed}: ${host.over.winner} win on turn ${host.g.turn}, ${host.undos} undone, ${resyncs} resyncs OK`);
}
console.log(total);
if (N >= 4) for (const k of ['yes', 'no', 'late', 'cancelled', 'both', 'lostYes', 'adopted']) assert.ok(total[k] > 0, `never happened: ${k}`);
console.log('all in sync');
process.exit(0);
