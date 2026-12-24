// Connections between two players' browsers (same approach as Card Champions / Argaia).
//
// Real games use WebRTC through PeerJS: a free public broker only introduces the two browsers, then the
// game data goes directly between them. PeerJS is loaded from a CDN only when online play is used.
// For testing, `?net=local` swaps in a BroadcastChannel between tabs of the same browser.

const PEERJS_URL = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
const QR_URL = 'https://unpkg.com/qrcode-generator@1.4.4/qrcode.js';
const ID_PREFIX = 'mountdoom-';
export const PLAY_URL = 'https://kbiben29-hue.github.io/Mount-Doom/';

const useLocal = () => new URLSearchParams(location.search).get('net') === 'local';

const scripts = {};
function loadScript(url, global) {
  if (window[global]) return Promise.resolve(window[global]);
  scripts[url] ??= new Promise((resolve, reject) => {
    const s = document.createElement('script'); s.src = url; s.async = true;
    s.onload = () => (window[global] ? resolve(window[global]) : reject(new Error('Library did not load')));
    s.onerror = () => { delete scripts[url]; reject(new Error('Could not load the online-play library (check your internet connection)')); };
    document.head.appendChild(s);
  });
  return scripts[url];
}

function wrapPeerConn(c) {
  const msgs = [], closes = []; let closed = false;
  const fireClose = () => { if (closed) return; closed = true; closes.forEach(f => f()); };
  c.on('data', d => msgs.forEach(f => f(d)));
  c.on('close', fireClose); c.on('error', fireClose);
  return { send: m => { if (c.open) c.send(m); }, onMessage: f => msgs.push(f), onClose: f => closes.push(f), close: () => c.close() };
}

const errText = e => e.type === 'peer-unavailable' ? 'Your friend’s game isn’t open right now. Ask them to open Mount Doom and continue the online game.'
  : e.type === 'unavailable-id' ? 'This game is already open in another tab or window.'
  : ['network', 'server-error', 'socket-error'].includes(e.type) ? 'Can’t reach the connection service. Check your internet connection and try again.'
  : (e.message || 'Connection problem');

// ---------- local test transport (BroadcastChannel) ----------
function localHost(id) {
  const ch = new BroadcastChannel(`mountdoom-${id}`); const conns = [];
  ch.onmessage = e => {
    const { kind, from } = e.data; if (kind !== 'connect') return;
    const pc = new BroadcastChannel(`mountdoom-${id}-${from}`); const msgs = [];
    pc.onmessage = ev => { if (ev.data.side === 'guest') msgs.forEach(f => f(ev.data.m)); };
    const conn = { send: m => pc.postMessage({ side: 'host', m }), onMessage: f => msgs.push(f), onClose: () => {}, close: () => pc.close() };
    conns.forEach(f => f(conn));
    pc.postMessage({ side: 'host', m: { type: '__accepted' } });
  };
  return { id, onConnection: f => conns.push(f), onError: () => {}, destroy: () => ch.close() };
}
function localJoin(id) {
  return new Promise(resolve => {
    const from = Math.random().toString(36).slice(2);
    const pc = new BroadcastChannel(`mountdoom-${id}-${from}`); const msgs = []; let ok = false;
    const conn = { send: m => pc.postMessage({ side: 'guest', m }), onMessage: f => msgs.push(f), onClose: () => {}, close: () => pc.close() };
    pc.onmessage = ev => { if (ev.data.side !== 'host') return; if (ev.data.m?.type === '__accepted') { if (!ok) { ok = true; resolve(conn); } return; } msgs.forEach(f => f(ev.data.m)); };
    new BroadcastChannel(`mountdoom-${id}`).postMessage({ kind: 'connect', from });
  });
}

// ---------- public API ----------
export function newGameCode() {
  const a = 'abcdefghjkmnpqrstuvwxyz23456789'; let s = '';
  for (let i = 0; i < 8; i++) s += a[Math.floor(Math.random() * a.length)];
  return s;
}

/** Open a game for a friend to join. The code stays the same for the whole game, so the link keeps working after a refresh. */
export async function hostGame(code) {
  if (useLocal()) return localHost(code);
  const Peer = await loadScript(PEERJS_URL, 'Peer');
  return new Promise((resolve, reject) => {
    const peer = new Peer(ID_PREFIX + code, { debug: 0 });
    const conns = [], errs = []; let opened = false;
    peer.on('open', () => { opened = true; resolve({ id: code, onConnection: f => conns.push(f), onError: f => errs.push(f), destroy: () => peer.destroy() }); });
    peer.on('connection', c => c.on('open', () => { const w = wrapPeerConn(c); conns.forEach(f => f(w)); }));
    peer.on('disconnected', () => { try { peer.reconnect(); } catch (e) { /* destroyed */ } });
    peer.on('error', e => { if (!opened) reject(new Error(errText(e))); else errs.forEach(f => f(errText(e))); });
  });
}

/** Connect to a friend's game. */
export async function joinGame(code) {
  if (useLocal()) return localJoin(code);
  const Peer = await loadScript(PEERJS_URL, 'Peer');
  return new Promise((resolve, reject) => {
    const peer = new Peer(undefined, { debug: 0 });
    const fail = err => { clearTimeout(timer); try { peer.destroy(); } catch (e) { /* ignore */ } reject(err); };
    const timer = setTimeout(() => fail(new Error('Couldn’t connect. Your friend’s game may be closed, or a network blocks direct connections.')), 20000);
    peer.on('open', () => {
      const c = peer.connect(ID_PREFIX + code, { reliable: true });
      c.on('open', () => { clearTimeout(timer); resolve(wrapPeerConn(c)); });
    });
    peer.on('error', e => fail(new Error(errText(e))));
  });
}

/** The link to play in a game, or with `watch` to look on. */
export function joinLink(code, watch = false) {
  const inApp = !/^https?:$/.test(location.protocol);
  const u = new URL(inApp ? PLAY_URL : location.href);
  u.search = ''; u.hash = '';
  u.searchParams.set(watch ? 'watch' : 'join', code);
  const net = new URLSearchParams(location.search).get('net'); if (net) u.searchParams.set('net', net);
  return u.toString();
}
export function joinCodeFromUrl(key = 'join') {
  const c = new URLSearchParams(location.search).get(key);
  return c && /^[a-z0-9]{4,16}$/.test(c) ? c : null;
}
export function clearJoinFromUrl() {
  const u = new URL(location.href); u.searchParams.delete('join'); u.searchParams.delete('watch'); history.replaceState(null, '', u.toString());
}

/** A QR code (SVG markup) for the join link, so a friend at the same table can join with their camera. */
export async function qrSvg(text) {
  try {
    const qrcode = await loadScript(QR_URL, 'qrcode');
    const q = qrcode(0, 'M'); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  } catch (e) { return null; }
}
