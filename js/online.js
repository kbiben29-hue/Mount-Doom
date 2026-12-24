// Online play: lockstep over the answer log.
//
// The engine is deterministic: a game is its seed plus the list of answers (that's also how saves work).
// So both browsers run the same Game with the same seed. Each browser answers its own side's questions and
// sends the answer to the other; the other side's questions are answered by `link.remote()`, which waits for
// the friend's answer. The host keeps the reference log: when the guest (re)connects it sends its log, the
// host adopts any answers it missed, and replies with the full log, which the guest replays.
// DOM-free so it can be tested in node (test/online.js).

/** Bump when a rules change would make old logs replay differently, or the messages change, so mismatched versions refuse to connect. */
export const NET_VERSION = 6;

/** A short fingerprint of the board, sent with each answer to catch the two browsers drifting apart. */
export function stateHash(g) {
  const s = JSON.stringify([g.turn, g.phase, g.units.map(u => u.loc + u.t + u.nat + (u.in ? 1 : 0)), g.fel, g.ctrl, g.hands, g.box, g.nations, ...(g.lords ? g.lordsState() : [])]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(36);
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
/** Which of two logs to keep: the longer one, if the shorter is the start of it. null = they disagree. */
export function mergeLogs(a, b) {
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  for (let i = 0; i < s.length; i++) if (!same(s[i], l[i])) return null;
  return l;
}

/**
 * After a reconnect: the log both players carry on from. `undos` counts the choices taken back so far. An undo makes the
 * log shorter, so the copy that has been through more undos is right even if the other is longer. The host's wins a tie.
 */
export function reconcile(host, guest) {
  if (!guest || !Array.isArray(guest.log)) return host;
  if (guest.undos !== host.undos) return guest.undos > host.undos ? guest : host;
  return { undos: host.undos, log: mergeLogs(host.log, guest.log) || host.log };
}

export class Link {
  constructor(undos = 0) {
    this.undos = undos;            // sent with each answer, so one sent before an undo isn't used after it
    this.send = () => {};          // set by the UI: sends a message to the friend
    this.onWait = null;            // (side|null) => void: the game is waiting for the friend (null = not any more)
    this.onDesync = null;          // (n) => void
    this.reset();
  }
  reset() { this.inbox = new Map(); this.waiter = null; }

  /** Wrap this browser's agent: its answers are sent to the friend. */
  local(agent) {
    return async (g, side, q) => {
      const n = g.log.length;
      if (this.inbox.has(n)) return this.take(n, g); // already answered here before a reconnect
      const h = stateHash(g);
      const a = await agent(g, side, q);
      this.send({ type: 'answer', n, a, h, u: this.undos });
      return a;
    };
  }

  /** The agent for the friend's side: waits for their answer. */
  remote() {
    return (g, side) => {
      const n = g.log.length;
      if (this.inbox.has(n)) return this.take(n, g);
      return new Promise(res => { this.waiter = { n, res, g }; if (this.onWait) this.onWait(side); });
    };
  }

  /** An answer from the friend (or one adopted from their log after a reconnect). */
  receive(m) {
    if (!m || m.type !== 'answer' || (m.u ?? 0) !== this.undos) return;
    if (this.waiter && m.n < this.waiter.n) return; // old news
    this.inbox.set(m.n, m);
    if (this.waiter && this.waiter.n === m.n) {
      const w = this.waiter; this.waiter = null;
      if (this.onWait) this.onWait(null);
      w.res(this.take(m.n, w.g));
    }
  }

  take(n, g) {
    const m = this.inbox.get(n); this.inbox.delete(n);
    if (m.h && m.h !== stateHash(g) && this.onDesync) this.onDesync(n);
    return m.a;
  }
}

/**
 * The people watching a game. They connect to the host, who sends them the game so far and then every answer as it is made,
 * so their browsers run the same Game with nobody at this end choosing anything. They are shown only what both players know.
 *   from them:  watch {v} · ping      to them:  watch-start {seed, log, …} · answer · emote {id, side} · watch-wait · ping
 */
export const MOST_WATCHERS = 8;
export class Audience {
  constructor(onChange = () => {}) { this.seats = new Map(); this.onChange = onChange; }
  get size() { return this.seats.size; }
  /** A seat for this connection, or false when it's full. */
  add(conn, now = Date.now()) {
    if (!this.seats.has(conn) && this.size >= MOST_WATCHERS) return false;
    const fresh = !this.seats.has(conn);
    this.seats.set(conn, now);
    if (fresh) this.onChange();
    return true;
  }
  has(conn) { return this.seats.has(conn); }
  heard(conn, now = Date.now()) { if (this.has(conn)) this.seats.set(conn, now); }
  remove(conn) { if (this.seats.delete(conn)) this.onChange(); }
  tell(m) { for (const c of this.seats.keys()) c.send(m); }
  /** Says hello to everyone and lets go of those not heard from for a while. */
  beat(now = Date.now(), quiet = 12000) {
    for (const [c, t] of [...this.seats]) if (now - t > quiet) { this.remove(c); try { c.close(); } catch (e) { /* gone */ } }
    this.tell({ type: 'ping' });
  }
}

/**
 * Asking a friend to take back a choice. One request is open at a time:
 *   undo-ask {n, len, u}: keep the first n answers; the asker's log had len answers, after u undos
 *   undo-cancel · undo-no {late} · undo-ok {n, u}: the friend has already gone back, and is now at u undos
 * The friend's copy may be a little behind (say, still at the Action roll), so a request waits until it has caught up.
 */
export class UndoTalk {
  constructor({ host, undos, send }) {
    this.host = host; this.undos = undos; this.send = send;
    this.asked = null;             // our own request, waiting for the friend
    this.incoming = null;          // the friend's request, waiting for us
    this.onChange = () => {};
    this.onUndo = () => {};        // (n, undos, mine) => void: go back to the first n answers
    this.onRefused = () => {};     // (late) => void
    this.onConflict = () => {};    // both went back to different places: the host's copy decides
  }
  ask(n, len) { this.asked = { n, len }; this.send({ type: 'undo-ask', n, len, u: this.undos }); this.onChange(); }
  cancel() { if (!this.asked) return; this.asked = null; this.send({ type: 'undo-cancel' }); this.onChange(); }
  /** Forget everything, when the connection drops. */
  clear() { this.asked = this.incoming = null; this.onChange(); }

  /** The choice the friend wants back, as this copy has it, or null if dice, cards or tiles have come since. */
  target(g) { return (this.incoming && !g.over && g.trail.find(t => t.n === this.incoming.n && t.side === this.incoming.side)) || null; }
  caughtUp(g) { return !!this.incoming && g.log.length >= this.incoming.len; }
  /** Answer the friend's request. */
  reply(g, yes) {
    if (!this.incoming) return;
    const t = this.target(g);
    this.incoming = null;
    if (!yes || !t) { this.send({ type: 'undo-no', late: !t }); this.onChange(); return; }
    this.undos++;
    this.send({ type: 'undo-ok', n: t.n, u: this.undos });
    this.onChange(); this.onUndo(t.n, this.undos, false);
  }

  /** `side` is the friend's side: they can only ask for their own choices back. */
  receive(m, side) {
    if (m.type === 'undo-ask') {
      if (m.u !== this.undos || !Number.isInteger(m.n) || !Number.isInteger(m.len)) return;
      if (this.asked && this.host) return; // both asked at once: the host's request goes first
      this.asked = null; this.incoming = { n: m.n, len: m.len, side };
    } else if (m.type === 'undo-cancel') this.incoming = null;
    else if (m.type === 'undo-no') { if (!this.asked) return; this.asked = null; this.onRefused(!!m.late); }
    else if (m.type === 'undo-ok') {
      // The friend has gone back already, so follow even if we cancelled in the meantime.
      if (m.u === this.undos + 1 && Number.isInteger(m.n) && m.n >= 0) {
        this.asked = this.incoming = null; this.undos = m.u; this.onChange(); this.onUndo(m.n, m.u, true); return;
      }
      this.onConflict();
    } else return;
    this.onChange();
  }
}
