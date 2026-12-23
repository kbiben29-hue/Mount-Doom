// Quick emotes: only known ones are shown, they can't be spammed, and they never touch the game. Usage: node test/emotes.js
import assert from 'node:assert/strict';
import { EMOTES, EMOTE_GAP, EmoteSender, readEmote } from '../js/emotes.js';
import { Link, UndoTalk } from '../js/online.js';

assert.equal(new Set(EMOTES.map(e => e.id)).size, EMOTES.length);
for (const e of EMOTES) assert.equal(readEmote({ type: 'emote', id: e.id }), e);
for (const m of [null, {}, { type: 'emote' }, { type: 'emote', id: '<b>hi</b>' }, { type: 'emote', id: ['gg'] }, { type: 'answer', id: 'gg' }]) assert.equal(readEmote(m), null);

let t = 1000, up = true; const sent = [];
const s = new EmoteSender(m => up && !!sent.push(m), () => t);
assert.equal(s.say('nope'), null);
assert.equal(s.say('gg').id, 'gg');
assert.equal(s.say('ouch'), null); // too soon
t += EMOTE_GAP; up = false;
assert.equal(s.say('ouch'), null); // offline: not sent, and no wait afterwards
up = true;
assert.equal(s.say('ouch').id, 'ouch');
assert.deepEqual(sent, [{ type: 'emote', id: 'gg' }, { type: 'emote', id: 'ouch' }]);

// A friend on the version before emotes passes the message to these, which must ignore it.
const link = new Link(); link.receive(sent[0]); assert.equal(link.inbox.size, 0);
const talk = new UndoTalk({ host: true, undos: 0, send: () => assert.fail('replied to an emote') });
talk.onUndo = talk.onConflict = talk.onRefused = talk.onChange = () => assert.fail('acted on an emote');
talk.receive(sent[0], 'SH');
console.log('emotes OK');
