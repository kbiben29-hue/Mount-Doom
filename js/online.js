// Online play: lockstep over the answer log.
//
// The engine is deterministic: a game is its seed plus the list of answers (that's also how saves work).
// So both browsers run the same Game with the same seed. Each browser answers its own side's questions and
// sends the answer to the other; the other side's questions are answered by `link.remote()`, which waits for
// the friend's answer. The host keeps the reference log: when the guest (re)connects it sends its log, the
// host adopts any answers it missed, and replies with the full log, which the guest replays.
// DOM-free so it can be tested in node (test/online.js).

/** Bump when a rules change would make old logs replay differently, so mismatched versions refuse to connect. */
export const NET_VERSION = 3;

/** A short fingerprint of the board, sent with each answer to catch the two browsers drifting apart. */
export function stateHash(g) {
  const s = JSON.stringify([g.turn, g.phase, g.units.map(u => u.loc + u.t + u.nat + (u.in ? 1 : 0)), g.fel, g.ctrl, g.hands, g.box, g.nations]);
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

export class Link {
  constructor() {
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
      this.send({ type: 'answer', n, a, h });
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
    if (!m || m.type !== 'answer') return;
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
