// Quick emotes for online play: a fixed set, sent as { type: 'emote', id }.
// They are never part of the game or its answer log, so a lost one does no harm, and a friend whose version doesn't
// know a message just ignores it. DOM-free so it can be tested in node (test/emotes.js).

export const EMOTES = [
  { id: 'hello', icon: '👋', text: 'Hello!' },
  { id: 'well', icon: '👏', text: 'Well played' },
  { id: 'luck', icon: '🎲', text: 'What luck!' },
  { id: 'ouch', icon: '😱', text: 'Ouch!' },
  { id: 'eye', icon: '👁️', text: 'I see you' },
  { id: 'think', icon: '🤔', text: 'Thinking…' },
  { id: 'back', icon: '🍺', text: 'Back soon' },
  { id: 'gg', icon: '🤝', text: 'Good game' },
];
export const EMOTE_GAP = 1500; // ms between two emotes from the same player

/** The emote in a message from the friend, or null. Only ids from the list count, so nothing they send is shown as is. */
export const readEmote = m => (m?.type === 'emote' && EMOTES.find(e => e.id === m.id)) || null;

/** Sends emotes, at most one every EMOTE_GAP. */
export class EmoteSender {
  constructor(send, now = Date.now) { this.send = send; this.now = now; this.last = -Infinity; }
  wait() { return Math.max(0, this.last + EMOTE_GAP - this.now()); }
  /** Returns the emote if it was sent. */
  say(id) {
    const e = readEmote({ type: 'emote', id });
    if (!e || this.wait() || !this.send({ type: 'emote', id })) return null;
    this.last = this.now();
    return e;
  }
}
