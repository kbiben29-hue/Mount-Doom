import { RULES_VERSION, LORDS_VERSION } from './engine.js';
import { boardViewBox, buildTracks, DECKS, renderMarkers, renderPiles, svgEl } from './board.js';
// Mount Doom — browser UI (iPhone / iPad friendly).
import { Game, aiAgent, LEVELS, DEFAULT_LEVEL, levelKey, REG, IDS, CH, CARDS, NATNAME, SIDENAME, FACE, NAT0, other, sideOf, rname, cname } from './game.js';
import { DATA } from './data.js';
import { LearnGuide } from './learn.js';
import { DiceRoll } from './dice.js';
import { FP_FACES, SH_FACES } from './engine.js';
import { LORDS, LORDS_INFO, RING_NAME, SPECIAL_DICE } from './lords.js';
import { hostGame, joinGame, newGameCode, joinLink, joinCodeFromUrl, clearJoinFromUrl, qrSvg } from './net.js';
import { Link, UndoTalk, Audience, NET_VERSION, reconcile, stateHash } from './online.js';
import { EMOTES, EmoteSender, readEmote } from './emotes.js';
import { art, ART_BASE, ART_FALLBACK, BOARD, CARD_ART, CARD_BACK, unitArt, charArt, FEL_ART, dieArt, specialArt, tileArt } from './art.js';

const $ = s => document.querySelector(s);
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SAVE = 'mountdoom-save-v1';
const LEVEL = 'mountdoom-level';
let level = DEFAULT_LEVEL; // the difficulty picked on the home screen, for the next new game
try { const k = localStorage.getItem(LEVEL); if (k) level = levelKey(k); } catch (e) { /* storage unavailable */ }
const ONLINE = 'mountdoom-online-v1' + (new URLSearchParams(location.search).get('slot') || ''); // ?slot=b keeps two test tabs' saves apart
const NATCOL = { dwarves: '#80512E', elves: '#91BD69', gondor: '#244D85', north: '#61A5C9', rohan: '#2C653C', isengard: '#D5B338', sauron: '#BA3938', southrons: '#D0782B' };
const DIE_IC = { C: '🧙', A: '⚔️', AM: '⚔️⚒', M: '⚒', E: '📜', W: '✦', Y: '👁', D: '🃏', B: '🔥' };
// Short names shown under each die and in the action menu headings.
const DIE_NAME = { C: 'Character', A: 'Army', AM: 'Army/Muster', M: 'Muster', E: 'Event', W: 'Will', Y: 'Eye', D: 'Card Draw', B: 'Use Balrog' };
const DIE_USE = { C: 'Fellowship, Companions, leaders', A: 'Move or attack', M: 'Recruit or diplomacy', E: 'Cards', W: 'Any action', D: 'Draw only', B: 'Balrog only' };
// Lords of Middle-earth, picked on the home screen for new games.
const LORDS_KEY = 'mountdoom-lords';
let lordsOn = localStorage.getItem(LORDS_KEY) === 'on';
const newLords = () => (lordsOn ? LORDS_VERSION : 0);
const QUICK = 'mountdoom-quick';
let quickOn = localStorage.getItem(QUICK) !== 'off'; // skip the Fellowship phase when its only choice is changing the Guide
const INIT = { 'gandalf-grey': 'G', 'gandalf-white': 'GW', strider: 'S', aragorn: 'A', boromir: 'B', legolas: 'L', gimli: 'Gi', merry: 'M', pippin: 'P', saruman: 'Sa', 'witch-king': 'WK', 'mouth-of-sauron': 'MS', elrond: 'E', galadriel: 'Ga', smeagol: 'Sm', balrog: 'Ba', gothmog: 'Go' };
const charPic = c => charArt(c === 'balrog' && !G.balrogAwake ? 'balrog-asleep' : c);

let G = null, human = null, pending = null, watch = false, renderQueued = false, overShown = false;
let guide = null, turnStep = null;
let pendingRoll = null, diceRoll = null; // the Action roll on the tray; until its dice land, their results stay hidden everywhere else
let mode = 'ai'; // ai · watch · hotseat · online · spectate (someone else's online game)
// online: role host|guest, code, conn (to the friend), link (lockstep), connected, waiting (friend's side while we wait for them)
const net = { role: null, code: null, conn: null, host: null, link: null, talk: null, undos: 0, connected: false, waiting: null, desyncs: 0, heard: 0, watchers: 0 };
// People watching this game, if we host it (js/online.js).
const audience = new Audience(() => { net.watchers = audience.size; net.conn?.send({ type: 'watchers', n: audience.size }); queueRender(); });
let asked = null; // a fingerprint of the board at the current question, for the people watching
const seesFP = () => watch || human === 'FP'; // may this screen see the Fellowship's exact position?
let artOn = localStorage.getItem('mountdoom-art') !== 'off';
const MW = () => (artOn ? BOARD.w : DATA.width), MH = () => (artOn ? BOARD.h : DATA.height);
const anchor = r => (artOn ? REG[r].ba : REG[r].a);
function imgFallback(event) {
  const element = event.currentTarget;
  if (element.dataset.fb) return;
  element.dataset.fb = '1';
  if (element instanceof SVGElement) element.setAttribute('href', element.getAttribute('href').replace(ART_BASE, ART_FALLBACK));
  else element.src = element.src.replace(ART_BASE, ART_FALLBACK);
}
function svgImg(path, x, y, w, h) { const im = svgEl('image', { x, y, width: w, height: h, preserveAspectRatio: 'xMidYMax meet' }); im.setAttribute('href', art(path)); return im; }

// ---------------- colours ----------------
function mix(a, b, t) { const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)); const x = p(a), y = p(b); return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join(''); }
const LAND = '#c9b98f';
function regionFill(r) { const n = REG[r].nation; return n ? mix(LAND, NATCOL[n], 0.38) : LAND; }

// ---------------- map ----------------
const VB = { x: 0, y: 0, w: 0, h: 0 };
let layers = {}, pieceSnapshot = null, manualCamera = false;
function resetCamera() {
  manualCamera = false;
  Object.assign(VB, boardViewBox(artOn, MW(), MH()));
  // On a portrait phone the width is the limit, so leave the side piles just off screen and show the map bigger.
  if (artOn && matchMedia('(orientation: portrait) and (max-width: 600px)').matches) Object.assign(VB, { x: 0, y: 0, w: MW(), h: MH() });
  applyCamera();
}
function applyCamera() {
  const svg = $('#map');
  svg.setAttribute('viewBox', `${VB.x} ${VB.y} ${VB.w} ${VB.h}`);
  svg.classList.toggle('zoomed', VB.w < MW() / 1.8);
}
function buildMap() {
  const svg = $('#map'); svg.innerHTML = '';
  stopMotion(); pieceSnapshot = null; resetCamera();
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const defs = svgEl('defs');
  defs.innerHTML = `<filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  <radialGradient id="ringg"><stop offset="0" stop-color="#fff6c8"/><stop offset=".6" stop-color="#f3b744"/><stop offset="1" stop-color="#a8620f"/></radialGradient>`;
  svg.appendChild(defs);
  svg.appendChild(svgEl('rect', { x: -400, y: -400, width: MW() + 800, height: MH() + 800, fill: artOn ? '#2c3e46' : '#3d5961' }));
  if (artOn) { const bg = svgEl('image', { x: 0, y: 0, width: BOARD.w, height: BOARD.h }); bg.setAttribute('href', art(BOARD.src)); bg.addEventListener('error', imgFallback); svg.appendChild(bg); svg.classList.add('artmap'); } else svg.classList.remove('artmap');
  layers = {};
  for (const k of ['regions', 'labels', 'settle', 'armies', 'fel', 'tracks', 'markers', 'piles', 'motion']) { layers[k] = svgEl('g', { id: 'L-' + k }); svg.appendChild(layers[k]); }
  for (const r of IDS) {
    const p = svgEl('path', { d: artOn ? REG[r].bd : REG[r].d, class: 'rg', fill: artOn ? '#ffd76a' : regionFill(r), 'data-r': r });
    layers.regions.appendChild(p);
    if (artOn) continue;
    const [x, y] = REG[r].a;
    const t = svgEl('text', { x, y: y - 16, class: 'lbl' }); t.textContent = REG[r].name; layers.labels.appendChild(t);
  }
  buildTracks(layers.tracks, artOn, MW(), MH());
}
function settlementShape(r) {
  const s = REG[r].settlement; if (!s) return null;
  if (artOn) return controlFlag(r);
  const [x, y] = REG[r].a; const ctrl = G.ctrl[r]; const fill = ctrl === 'FP' ? '#2f63a8' : ctrl === 'SH' ? '#a52a24' : '#777';
  const stroke = REG[r].owner === ctrl ? '#1a140c' : '#ffd76a';
  const g = svgEl('g', { transform: `translate(${x},${y - 30})` });
  if (s === 'Stronghold') g.appendChild(svgEl('path', { d: 'M-9,7 L-9,-5 L-6,-5 L-6,-9 L-2,-9 L-2,-5 L2,-5 L2,-9 L6,-9 L6,-5 L9,-5 L9,7 Z', fill, stroke, 'stroke-width': 2 }));
  else if (s === 'City') g.appendChild(svgEl('rect', { x: -7, y: -6, width: 14, height: 12, rx: 2, fill, stroke, 'stroke-width': 2 }));
  else if (s === 'Town') g.appendChild(svgEl('circle', { r: 5.5, fill, stroke, 'stroke-width': 2 }));
  else g.appendChild(svgEl('path', { d: 'M0,-8 L8,0 L0,8 L-8,0 Z', fill: '#6c6c6c', stroke: '#1a140c', 'stroke-width': 2 }));
  if (REG[r].vp && REG[r].owner !== ctrl) { const f = svgEl('text', { x: 11, y: -6, 'font-size': 13 }); f.textContent = '⚑'; g.appendChild(f); }
  return g;
}
function controlFlag(r) {
  const ctrl = G.ctrl[r]; if (!ctrl || ctrl === REG[r].owner || REG[r].settlement === 'Fortification') return null;
  const [x, y] = REG[r].ba; const g = svgEl('g', { transform: `translate(${x + 18},${y - 44})` });
  g.appendChild(svgEl('path', { d: 'M0,22 L0,-14 L18,-8 L0,-2', fill: ctrl === 'FP' ? '#2f63a8' : '#a52a24', stroke: '#000', 'stroke-width': 2 }));
  return g;
}
function figureBadge(r) {
  const g = svgEl('g', { class: 'army' });
  const [x, y] = REG[r].ba;
  const rows = [];
  for (const side of ['FP', 'SH']) for (const inside of [true, false]) {
    const us = visibleUnits(r, side, inside), cs = visibleCharacters(r, side, inside);
    if (!us.length && !cs.length) continue;
    const items = [];
    for (const t of ['r', 'e', 'l', 'n']) {
      const of = us.filter(u => u.t === t); if (!of.length) continue;
      const cnt = {}; of.forEach(u => cnt[u.nat] = (cnt[u.nat] || 0) + 1);
      const nat = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0];
      items.push({ img: unitArt(nat, t) || unitArt(nat, 'e'), n: of.length, t });
    }
    for (const c of cs) items.push({ img: charPic(c), n: 0, c });
    rows.push({ side, inside, items });
  }
  rows.forEach((row, ri) => {
    const w = 34, total = row.items.length * w;
    let cx = x - total / 2;
    const yy = y + 6 + ri * 52;
    g.appendChild(svgEl('rect', { x: cx - 4, y: yy - 4, width: total + 8, height: 50, rx: row.inside ? 3 : 14, fill: row.side === 'FP' ? '#16305acc' : '#4a0f0ccc', stroke: row.inside ? '#ffd76a' : '#000a', 'stroke-width': row.inside ? 3 : 1.5 }));
    for (const it of row.items) {
      const im = svgImg(it.img, cx + 2, yy, w - 4, 42); g.appendChild(im);
      if (it.n) { g.appendChild(svgEl('circle', { cx: cx + w - 6, cy: yy + 36, r: 10, fill: '#111', stroke: '#ffd76a', 'stroke-width': 1.5 })); const t = svgEl('text', { x: cx + w - 6, y: yy + 37, 'font-size': 14, fill: '#fff' }); t.textContent = it.n; g.appendChild(t); }
      cx += w;
    }
  });
  return rows.length ? g : null;
}
function armyBadge(r) {
  if (artOn) return figureBadge(r);
  const g = svgEl('g', { class: 'army' });
  const [x, y] = REG[r].a;
  let oy = 0; const items = [];
  for (const side of ['FP', 'SH']) for (const inside of [true, false]) {
    const us = visibleUnits(r, side, inside), cs = visibleCharacters(r, side, inside);
    if (!us.length && !cs.length) continue;
    items.push({ side, inside, us, cs });
  }
  items.forEach((it, i) => {
    const n = G.armyN(it.us), e = it.us.filter(u => u.t === 'e').length, l = it.us.filter(u => u.t === 'l').length, nz = it.us.filter(u => u.t === 'n').length;
    const txt = [n ? `${n}` : '', e ? `${e}e` : '', l ? `${l}L` : '', nz ? `${nz}N` : ''].filter(Boolean).join('·');
    const yy = y + 2 + oy;
    const w = Math.max(24, txt.length * 9 + 12);
    if (txt) {
      const col = it.side === 'FP' ? '#244f8f' : '#8e1f1b';
      const rect = svgEl('rect', { x: x - w / 2, y: yy - 10, width: w, height: 20, rx: it.inside ? 2 : 10, fill: col, stroke: it.inside ? '#ffd76a' : '#0009', 'stroke-width': it.inside ? 2.5 : 1.5 });
      g.appendChild(rect);
      const t = svgEl('text', { x, y: yy + 1, 'font-size': 13, fill: '#fff' }); t.textContent = txt; g.appendChild(t);
      oy += 22;
    }
    if (it.cs.length) {
      const cw = 22; const start = x - (it.cs.length - 1) * cw / 2;
      it.cs.forEach((c, j) => {
        const cx = start + j * cw, cy = y + 2 + oy;
        g.appendChild(svgEl('circle', { cx, cy, r: 10, fill: it.side === 'FP' ? '#f2e6c4' : '#2a0c0a', stroke: it.side === 'FP' ? '#244f8f' : '#e05a46', 'stroke-width': 2 }));
        const t = svgEl('text', { x: cx, y: cy + 1, 'font-size': INIT[c].length > 1 ? 9 : 11, fill: it.side === 'FP' ? '#1d2b3e' : '#ffb3a8' }); t.textContent = INIT[c]; g.appendChild(t);
      });
      oy += 22;
    }
  });
  return items.length ? g : null;
}
function fellowshipToken() {
  const F = G.fel; const g = svgEl('g', { class: 'fel-token' });
  let x, y;
  if (F.mordor !== null || !REG[F.loc]) return null;
  [x, y] = anchor(F.loc); x += 30; y -= 34;
  if (artOn) { g.appendChild(svgEl('circle', { cx: x, cy: y, r: 22, fill: F.revealed ? '#ffcf5a' : '#0008', stroke: '#ffd76a', 'stroke-width': 3, filter: F.revealed ? 'url(#glow)' : '' })); g.appendChild(svgImg(F.revealed ? FEL_ART.revealed : FEL_ART.hidden, x - 17, y - 17, 34, 34)); }
  const showExact = seesFP() || F.revealed;
  if (!artOn) g.appendChild(svgEl('circle', { cx: x, cy: y, r: 13, fill: 'none', stroke: 'url(#ringg)', 'stroke-width': 7, filter: F.revealed ? 'url(#glow)' : '', 'stroke-dasharray': F.revealed ? '' : '5 3' }));
  if (F.progress && showExact) { const t = svgEl('text', { x: x + 20, y: y - 12, 'font-size': 14, fill: '#ffd76a', 'font-family': 'Cinzel', stroke: '#000', 'stroke-width': 3, 'paint-order': 'stroke' }); t.textContent = `+${F.progress}`; g.appendChild(t); }
  return g;
}
function renderFellowship(animateMove) {
  const { loc, progress, revealed, mordor } = G.fel;
  const signature = JSON.stringify([loc, progress, revealed, mordor, seesFP()]);
  const previous = layers.fel.firstElementChild;
  if (previous?.dataset.signature === signature) return;
  const token = fellowshipToken();
  layers.fel.replaceChildren();
  if (!token) return;
  token.dataset.signature = signature;
  token.dataset.region = loc;
  layers.fel.appendChild(token);
  if (animateMove && previous && previous.dataset.region !== loc) {
    const [x, y] = anchor(previous.dataset.region), [tx, ty] = anchor(loc);
    animate(token, [{ transform: `translate(${x - tx}px, ${y - ty}px)` }, { transform: 'none' }], 380);
  }
}
function renderMap() {
  const animate = motionEnabled() && !G.replaying() && pieceSnapshot !== null;
  const moves = updatePiecePositions();
  if (animate) for (const move of moves) animatePieces(move);
  layers.settle.innerHTML = ''; layers.armies.innerHTML = '';
  for (const r of IDS) { const s = settlementShape(r); if (s) layers.settle.appendChild(s); const a = armyBadge(r); if (a) layers.armies.appendChild(a); }
  renderFellowship(animate);
  renderMarkers(layers.markers, G, artOn, MW(), MH(), animate, slideMarker, NATCOL);
  renderPiles(layers.piles, G, artOn, MW(), MH(), handViewer(), arrivingAtPile, showBoardCards);
  highlightRegions();
}
function highlightRegions() {
  const set = new Set();
  if (pending && pending.q.type === 'choose') for (const o of pending.q.options) if (o.region) set.add(o.region);
  document.querySelectorAll('.rg').forEach(p => { p.classList.toggle('hl', set.has(p.dataset.r)); p.classList.toggle('hl2', set.has(p.dataset.r)); });
}
function flashRegion(r) { const p = document.querySelector(`.rg[data-r="${r}"]`); if (!p) return; p.classList.remove('moved'); void p.getBBox(); p.classList.add('moved'); }

// ---------------- pan & zoom ----------------
function setupPanZoom(svg) {
  const wrap = $('#mapwrap');
  const pts = new Map();
  let start = null, moved = false, pinch = null, pinchFrame = 0;
  const toSvg = (cx, cy) => {
    const inverse = svg.getScreenCTM().inverse();
    const point = new DOMPoint(cx, cy).matrixTransform(inverse);
    return [point.x, point.y, inverse.a];
  };
  const transformCamera = (cx, cy, f, dx = 0, dy = 0) => {
    manualCamera = true;
    const [sx, sy, scale] = toSvg(cx, cy);
    const nw = Math.min(boardViewBox(artOn, MW(), MH()).w * 1.2, Math.max(220, VB.w * f));
    const k = nw / VB.w;
    VB.x = sx - (sx - VB.x + dx * scale) * k;
    VB.y = sy - (sy - VB.y + dy * scale) * k;
    VB.w = nw; VB.h *= k;
    applyCamera();
  };
  const pinchPosition = () => {
    const [a, b] = pts.values();
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, distance: Math.hypot(a.x - b.x, a.y - b.y) };
  };
  const applyPinch = () => {
    pinchFrame = 0;
    const next = pinchPosition();
    // Move the map point under the old midpoint to the new midpoint while scaling around it.
    const factor = pinch.distance && next.distance ? pinch.distance / next.distance : 1;
    transformCamera(pinch.x, pinch.y, factor, next.x - pinch.x, next.y - pinch.y);
    pinch = next;
  };
  const flushPinch = () => {
    if (!pinchFrame) return;
    cancelAnimationFrame(pinchFrame);
    applyPinch();
  };
  const rebase = () => {
    pinch = pts.size === 2 ? pinchPosition() : null;
    if (pts.size === 1) start = { ...pts.values().next().value, vb: { ...VB } };
  };
  wrap.addEventListener('wheel', e => {
    e.preventDefault();
    transformCamera(e.clientX, e.clientY, e.deltaY > 0 ? 1.15 : 0.87);
  }, { passive: false });
  wrap.addEventListener('pointerdown', e => {
    if (e.target.closest('.board-pile')) return;
    flushPinch();
    wrap.setPointerCapture(e.pointerId);
    moved = pts.size > 0;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    rebase();
  });
  wrap.addEventListener('pointermove', e => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) {
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.hypot(dx, dy) > 8) moved = true;
      if (!moved) return;
      manualCamera = true;
      const [, , scale] = toSvg(0, 0);
      VB.x = start.vb.x - dx * scale; VB.y = start.vb.y - dy * scale;
      applyCamera();
    } else if (pinch && !pinchFrame) {
      // A simultaneous touch move arrives as one pointer event per finger.
      pinchFrame = requestAnimationFrame(applyPinch);
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    flushPinch();
    pts.delete(e.pointerId);
    if (e.type === 'pointerup' && !moved && pts.size === 0) {
      const hit = document.elementsFromPoint(e.clientX, e.clientY).find(x => x.classList && x.classList.contains('rg'));
      if (hit) regionTap(hit.dataset.r);
    }
    rebase();
  };
  wrap.addEventListener('pointerup', up);
  wrap.addEventListener('pointercancel', up);
  wrap.addEventListener('lostpointercapture', up);
}
function focusRegions(rs, jump = false) {
  if ((!jump && manualCamera) || !rs.length) return;
  const pts = rs.map(anchor);
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  let x0 = Math.min(...xs) - 160, x1 = Math.max(...xs) + 160, y0 = Math.min(...ys) - 140, y1 = Math.max(...ys) + 140;
  // only refocus if they are not already in view
  if (!jump && x0 >= VB.x && x1 <= VB.x + VB.w && y0 >= VB.y && y1 <= VB.y + VB.h) return;
  const w = Math.max(x1 - x0, 500), h = Math.max(y1 - y0, 420);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const map = $('#map');
  const ratio = jump && map.clientHeight ? map.clientWidth / map.clientHeight : VB.w / VB.h;
  let nw = w, nh = w / ratio; if (nh < h) { nh = h; nw = h * ratio; }
  VB.x = cx - nw / 2; VB.y = cy - nh / 2; VB.w = nw; VB.h = nh;
  applyCamera();
}
function regionTap(r) {
  if (pending && pending.q.type === 'choose') {
    const os = pending.q.options.map((o, i) => ({ o, i })).filter(x => x.o.region === r);
    if (os.length === 1) return answer(os[0].i);
    if (os.length > 1) { renderOptions(os.map(x => x.i)); setPocketView('choices'); return; }
  }
  showRegion(r);
}

// ---------------- status / panels ----------------
// Eyes just rolled only count once their dice reach the Hunt Box.
const huntDice = () => G.box.eyes - (turnStep === 'roll' ? rolledEyes() - (diceRoll ? diceRoll.items.filter(d => d.face === 'Y' && diceRoll.landed.has(d.key)).length : 0) : 0);
const rolledEyes = () => G.box.eyes - G.allocated;
function renderStatus() {
  const F = G.fel;
  const corr = Array.from({ length: 12 }, (_, i) => `<i class="${i < F.corruption ? 'on' : ''}"></i>`).join('');
  const phase = { recover: 'Draw', fellowship: 'Fellowship', hunt: 'Hunt', roll: 'Roll', actions: 'Actions', victory: 'Victory check', setup: 'Setup' }[G.phase] || '';
  const where = F.mordor !== null ? `Mordor ${F.mordor}/5` : `+${F.progress}`;
  $('#status').innerHTML = `
    <div class="stat"><b>T${G.turn}</b><small>${phase}</small></div>
    <div class="stat ring"><div class="corr-bar">${corr}</div><small><span class="corr-n">💍 ${F.corruption}/12</span> · ${where} · ${F.revealed ? '<span class="rev">seen</span>' : 'hidden'}</small></div>
    <div class="stat"><b id="hunt-box">👁${huntDice()}${G.box.fp ? `<i>+${G.box.fp}</i>` : ''}</b><small>Hunt</small></div>
    <div class="stat vp"><b><span class="fpv">${G.vp('FP')}</span><i>/4</i> <span class="shv">${G.vp('SH')}</span><i>/10</i></b><small>Points</small></div>`;
  $('#tracks').innerHTML = `<div class="chip" id="chip-nat">🏰 <b>Nations</b></div><button class="chip" id="chip-cards" type="button">Decks &amp; discard</button><button class="chip" id="chip-board" type="button">Whole board</button><div class="chip">Hunt ${G.hunt.pool.length}</div>${netChip()}`;
  $('#chip-nat').onclick = showNations;
  $('#chip-cards').onclick = () => showBoardCards(null, 'decks');
  $('#chip-board').onclick = resetCamera;
  if ($('#chip-net')) $('#chip-net').onclick = showNetInfo;
}
const FACE_ORDER = Object.keys(FACE);
// `special` is the name of one of the expansion's dice.
function dieEl(side, f, special) {
  const e = el('div', `die ${side.toLowerCase()}${special ? ` special ${special}` : ''}`), p = artOn && (special ? specialArt(special, f) : dieArt(side, f));
  if (p) { e.classList.add('img'); const im = el('img'); im.src = art(p); im.alt = ''; im.draggable = false; im.onerror = imgFallback; e.appendChild(im); } else e.textContent = DIE_IC[special ? f[0] : f];
  return e;
}
// Your own dice come first, so they are always in view.
const diceSides = () => (human === 'SH' ? ['SH', 'FP'] : ['FP', 'SH']);
const sortedDice = side => [...G.dice[side]].sort((a, b) => (a.used - b.used) || FACE_ORDER.indexOf(a.f) - FACE_ORDER.indexOf(b.f));
function renderDice() {
  const d = $('#dice'); d.innerHTML = '';
  for (const side of diceSides()) {
    if (!G.dice[side].length) continue;
    if (d.children.length) d.appendChild(el('div', 'die-sep'));
    d.appendChild(el('span', 'die-label', side === 'FP' ? 'FP' : 'SH'));
    // Dice are always grouped by symbol, unused first, with a caption so the faces read at a glance.
    sortedDice(side).forEach((x, i) => {
      const wrap = el('div', `die-wrap${x.used ? ' used' : ''}`);
      wrap.dataset.die = side + i;
      if (turnStep === 'roll' && !diceRoll?.landed.has(side + i)) wrap.classList.add('coming');
      wrap.title = x.sp ? `${SPECIAL_DICE[x.sp].name}: ${FACE[x.f]}` : FACE[x.f];
      wrap.appendChild(x.sp && x.f === x.face[0] ? dieEl(side, x.face, x.sp) : dieEl(side, x.f));
      wrap.appendChild(el('small', 'die-cap', x.sp ? SPECIAL_DICE[x.sp].name : DIE_NAME[x.f].replace('Army/Muster', 'Arm/Mus')));
      d.appendChild(wrap);
    });
  }
}
function cardEl(id, { big = false } = {}) {
  const c = CARDS[id];
  if (artOn && CARD_ART[id]) {
    const e = el('div', `card art ${c.side}${big ? ' big' : ''}`);
    const im = el('img'); im.src = art(CARD_ART[id]); im.alt = c.title; im.loading = 'lazy'; im.draggable = false;
    im.onerror = ev => {
      if (!im.dataset.fb) return imgFallback(ev);
      // Keep the existing hand card's click handler and action state when artwork fails.
      e.classList.remove('art');
      e.replaceChildren(...textCard(id, big).childNodes);
    };
    e.appendChild(im);
    if (big) e.appendChild(el('div', 'art-note', `<b>${c.title}</b> — ${c.text}<br><i>${c.ct}:</i> ${c.ctext}`));
    return e;
  }
  return textCard(id, big);
}
function textCard(id, big) {
  const c = CARDS[id];
  const e = el('div', `card ${c.side}${big ? ' big' : ''}`);
  e.innerHTML = `<div class="band"></div><div class="ct">${c.title}</div><div class="ty">${c.deck === 'character' ? 'Character event' : `Strategy · ${{ A: 'Army', M: 'Muster' }[c.type]}`}</div><div class="tx">${c.text}</div><div class="cb"><b>${c.ct}</b> (${c.init.join('/')})${big ? `<br>${c.ctext}` : ''}</div>`;
  return e;
}
function zoomCard(id, action = null) {
  const z = $('#cardzoom'); z.innerHTML = ''; z.classList.remove('hidden');
  const w = el('div', 'zoom-wrap'); w.appendChild(cardEl(id, { big: true }));
  if (action) { const b = el('button', 'opt primary', action.label); b.onclick = e => { e.stopPropagation(); z.classList.add('hidden'); action.fn(); }; w.appendChild(b); }
  const c = el('button', 'opt back', 'Close'); c.onclick = () => z.classList.add('hidden'); w.appendChild(c);
  z.appendChild(w); z.onclick = e => { if (e.target === z) z.classList.add('hidden'); };
}
function setPocketView(view) {
  $('#panel').dataset.pocketView = view;
  $('#pocket-choices').setAttribute('aria-expanded', view === 'choices');
  $('#pocket-hand').setAttribute('aria-expanded', view === 'hand');
}
function renderPocketRegions(regions) {
  const select = $('#pocket-region');
  select.replaceChildren(new Option('Find region', ''));
  for (const region of regions.sort((a, b) => rname(a).localeCompare(rname(b)))) {
    select.add(new Option(rname(region), region));
  }
  select.classList.toggle('hidden', !regions.length);
}
for (const view of ['choices', 'hand']) {
  $(`#pocket-${view}`).onclick = () => {
    setPocketView($('#panel').dataset.pocketView === view ? '' : view);
  };
}
$('#pocket-region').onchange = event => {
  const select = event.currentTarget;
  if (!select.value) return;
  setPocketView('');
  focusRegions([select.value], true);
  select.value = '';
};

function renderHand() {
  const me = handViewer();
  const h = $('#hand'); h.innerHTML = '';
  $('#pocket-hand').disabled = !me;
  const opponent = $('#opponent-hand');
  opponent.textContent = '';
  if (!me) { $('#hand-title').textContent = 'Hands are hidden'; return; }
  $('#hand-title').textContent = watch ? `${SIDENAME[me]} hand` : 'Your hand';
  const count = G.hands[other(me)].length;
  opponent.textContent = `${SIDENAME[other(me)]} · ${count} in hand`;
  const playable = {};
  if (pending && pending.side === me && pending.q.type === 'choose') pending.q.options.forEach((o, i) => { if (o.card) playable[o.card] = i; });
  for (const id of G.hands[me]) {
    const e = cardEl(id);
    e.dataset.handCard = id;
    if (arrivingCards.has(id)) e.classList.add('arriving');
    if (playable[id] !== undefined) {
      e.classList.add('playable');
      const o = pending.q.options[playable[id]];
      e.onclick = () => zoomCard(id, { label: o.label.startsWith('Play') ? o.label : (pending.q.kind === 'discard' ? 'Discard this card' : `Use: ${o.label}`), fn: () => answer(playable[id]) });
    } else { if (Object.keys(playable).length) e.classList.add('dim'); e.onclick = () => zoomCard(id); }
    h.appendChild(e);
  }
  if (!G.hands[me].length) h.appendChild(el('div', 'hint', 'No cards in hand.'));
}
function render() {
  renderQueued = false; if (!G) return;
  renderStatus(); renderDice(); renderMap(); renderHand();
  if (!pending && !turnStep) renderWaiting();
  renderUndo(); renderUndoAsk(); renderEmotes();
  renderGuide();
}
function renderGuide() {
  const visible = !!guide?.visible;
  $('#learn-guide').classList.toggle('hidden', !visible);
  $('#game').classList.toggle('learning-visible', visible);
  const hint = visible ? guide.hint(G, pending?.side === guide.side ? pending.q : null) : null;
  if (hint) {
    const set = (id, text) => {
      const node = $(id);
      if (node.textContent === text) return false;
      node.textContent = text;
      return true;
    };
    const changed = set('#learn-title', hint.title);
    set('#learn-text', hint.text);
    set('#learn-detail', hint.detail || '');
    $('#learn-detail').classList.toggle('hidden', !hint.detail);
    if (changed) $('.learn-copy').scrollTop = 0;
    $('#learn-prev').disabled = guide.index <= 0;
    $('#learn-next').disabled = guide.index >= guide.pages.length - 1;
  }
  const old = $('#options .learn-suggested');
  const suggested = hint?.choice !== undefined ? $(`#options [data-choice="${hint.choice}"]`) : null;
  if (old !== suggested) {
    old?.classList.remove('learn-suggested');
    suggested?.classList.add('learn-suggested');
    if (suggested) { // the menu can be longer than its box, so bring the suggestion into view
      const box = $('#options'), below = suggested.getBoundingClientRect().bottom + 8 - box.getBoundingClientRect().bottom;
      if (below > 0) box.scrollTop += below;
    }
  }
}
function changeGuide(offset) {
  if (!guide) return;
  guide.select(offset);
  save(); renderGuide();
}
function queueRender() { if (!renderQueued) { renderQueued = true; requestAnimationFrame(render); } }
function renderWaiting() {
  renderPocketRegions([]);
  if (G.over) return;
  $('#pocket-choices').disabled = true;
  if ($('#panel').dataset.pocketView === 'choices') setPocketView('');
  if (mode === 'spectate') {
    $('#prompt').innerHTML = `<span class="who">Watching</span>${!net.connected ? 'Reconnecting to the game…' : net.waiting ? `The ${SIDENAME[net.waiting]} player is choosing…` : 'The game goes on…'}`;
    $('#options').innerHTML = '';
    return;
  }
  const who = G.active ? SIDENAME[G.active] : 'The game';
  if (mode === 'online' && net.waiting) {
    $('#prompt').innerHTML = `<span class="who">${SIDENAME[net.waiting]}</span>${net.connected ? 'Waiting for your friend…' : 'Your friend is disconnected. The game carries on when they’re back.'}`;
    $('#options').innerHTML = '';
    if (!net.connected && net.role === 'host') { const b = el('button', 'opt', 'Send the invite again'); b.onclick = showNetInfo; $('#options').appendChild(b); $('#pocket-choices').disabled = false; }
    return;
  }
  $('#prompt').innerHTML = `<span class="who">${watch ? 'Watching the AI' : ''}</span>${who} ${watch ? 'is playing…' : 'is thinking…'}`;
  $('#options').innerHTML = '';
}

// ---------------- turn controls ----------------
// The Action roll waits for you to touch the dice (js/dice.js). With animations off, a short banner shows it instead.
function pauseForTurnStep(step) {
  if (step !== 'roll') return;
  if (motionEnabled()) return showDiceRoll();
  const me = human || (watch ? 'FP' : null);
  const mine = me ? `<div class="turn-dice">${diceSummary(me)}</div>` : '';
  fx(`<h4>Turn ${G.turn}</h4>${mine}<div>${huntText(G.box.eyes)}</div>`, human ? 1300 : 900);
}
const huntText = n => (n ? `👁 The Shadow hunts with ${n} ${n === 1 ? 'die' : 'dice'}` : '👁 The Hunt Box is empty');
async function showDiceRoll() {
  const g = G, me = human || 'FP';
  turnStep = 'roll'; pendingRoll = {}; // hides the results from now on
  setPocketView(''); $('#pocket-choices').disabled = true; $('#options').innerHTML = ''; renderPocketRegions([]);
  $('#prompt').innerHTML = `<span class="who">Turn ${G.turn}</span>The Action roll`;
  const token = pendingRoll;
  for (let i = 0; i < 30 && flights && pendingRoll === token; i++) await sleep(100); // let new cards reach the hand first
  if (G !== g) return new Promise(() => {}); // another game was started meanwhile
  if (pendingRoll === token && motionEnabled()) {
    const dice = [];
    for (const side of [other(me), me]) {
      const add = (face, key) => dice.push({ key, side, face, mine: side === me });
      sortedDice(side).forEach((d, i) => add(d.f, side + i));
      if (side === 'SH') for (let i = 0; i < rolledEyes(); i++) add('Y', 'eye' + i);
      if (G.lords) for (const d of G.rolledSpecial[side]) dice.push({ key: 'special' + d.k, side, face: d.face, mine: side === me, special: d.k, faces: SPECIAL_DICE[d.k].faces });
    }
    diceRoll = new DiceRoll({
      board: $('#board'), layer: $('#dice-flight'), dice, faces: { FP: FP_FACES, SH: SH_FACES }, paint: dieEl, auto: watch || mode === 'spectate',
      title: `Turn ${G.turn}`, before: G.allocated ? `👁 ${G.allocated} Shadow ${G.allocated === 1 ? 'die is' : 'dice are'} already hunting` : '', after: huntText(G.box.eyes),
      name: f => (f === 'Y' ? 'Eye → Hunt' : SPECIAL_DICE[f] ? SPECIAL_DICE[f].name : DIE_NAME[f]), target: dieTarget, onroll: refreshSkip,
      arrived: d => {
        if (d.face === 'Y') { renderStatus(); $('#hunt-box').animate([{ transform: 'scale(1.6)', color: '#ffb3a8' }, { transform: 'none' }], 350); }
        else $(`#dice [data-die="${d.key}"]`)?.classList.remove('coming');
      },
    });
    refreshSkip();
    await diceRoll.done;
  }
  if (G !== g) return new Promise(() => {});
  diceRoll = pendingRoll = turnStep = null; refreshSkip(); render();
}
// Where a die goes when it leaves the tray: the Hunt Box for an Eye, else its place in the dice row.
function dieTarget({ key, face, special }) {
  if (special) { const r = $('#prompt').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, size: 24, fade: true }; } // one of them is chosen next
  const eye = face === 'Y', node = eye ? $('#hunt-box') : $(`#dice [data-die="${key}"] .die`), row = $('#dice').getBoundingClientRect();
  const r = (node || $('#dice')).getBoundingClientRect(), x = r.left + r.width / 2;
  return { x: eye ? x : Math.min(x, row.right), y: r.top + r.height / 2, size: eye ? 18 : r.height, fade: !eye && x > row.right };
}
function diceSummary(side) {
  const count = {};
  for (const d of G.dice[side]) count[d.f] = (count[d.f] || 0) + 1;
  return Object.keys(FACE).filter(f => count[f]).map(f => `<span>${count[f]}× ${DIE_NAME[f]}</span>`).join('');
}

// ---------------- questions ----------------
function answer(v) {
  if (!pending) return;
  const p = pending; pending = null; renderUndo(); $('#cardzoom').classList.add('hidden');
  p.resolve(v);
  if (mode !== 'ai') setTimeout(() => { save(); queueRender(); }, 0);
}
function renderQuestion() {
  const { q, side } = pending;
  if (q.kind === 'action') {
    const left = G.unused(side).length, theirs = G.unused(other(side)).length;
    $('#prompt').innerHTML = `<span class="who">${SIDENAME[side]}</span>Your action <small class="dice-left">${left} ${left === 1 ? 'die' : 'dice'} left · ${SIDENAME[other(side)]} ${theirs}</small>`;
  } else $('#prompt').innerHTML = `<span class="who">${SIDENAME[side]}</span>${q.prompt}`;
  renderOptions(null);
  renderHand(); highlightRegions();
  const regions = q.type === 'choose' ? [...new Set(q.options.map(o => o.region).filter(Boolean))] : [];
  renderPocketRegions(regions);
  $('#pocket-choices').disabled = false;
  // A short list of places is easiest as buttons; a long one is easier to pick on the map.
  setPocketView(regions.length > 6 ? '' : 'choices');
  if (regions.length && regions.length <= 12) focusRegions(regions, !manualCamera && regions.length <= 6);
}
function renderOptions(only) {
  const { q } = pending; const box = $('#options'); box.innerHTML = '';
  if (q.type === 'many') return renderMany();
  let list = q.options.map((o, i) => ({ o, i }));
  if (only) list = list.filter(x => only.includes(x.i));
  if (guide?.visible && pending.side === guide.side && q.kind === 'action') {
    const choice = guide.hint(G, q).choice;
    const suggested = list.findIndex(x => x.i === choice);
    if (suggested > 0) list.unshift(...list.splice(suggested, 1));
  }
  if (q.kind === 'action' && !only) return renderActionMenu(list);
  const cardOpts = list.filter(x => x.o.card);
  const handCards = new Set(G.hands[pending.side]);
  if (cardOpts.length && q.kind !== 'action') {
    // Cards are the options: show them as cards
    const row = el('div'); row.style.cssText = 'display:flex;gap:8px;overflow-x:auto;width:100%;padding-bottom:4px';
    for (const { o, i } of cardOpts) { const c = cardEl(o.card); c.classList.add('playable'); c.onclick = () => zoomCard(o.card, { label: q.kind === 'discard' ? 'Discard this card' : o.label, fn: () => answer(i) }); row.appendChild(c); }
    box.appendChild(row);
  }
  for (const { o, i } of list) {
    if (o.card && (q.kind !== 'action' || handCards.has(o.card))) continue;
    const b = el('button', 'opt' + (o.back ? ' back' : '') + (o.act === 'moveFel' || o.act === 'hide' ? ' primary' : ''));
    const ic = o.need ? (o.need === 'any' ? '🎲' : DIE_IC[o.need] || '') : (o.region ? '📍' : '');
    b.innerHTML = (ic ? `<span class="ic">${ic}</span>` : '') + o.label;
    const pip = o.special || o.pip;
    if (pip) { b.classList.add('with-die'); b.prepend(dieEl(pending.side, pip.face, pip.k)); }
    b.dataset.choice = i;
    b.onclick = () => answer(i);
    box.appendChild(b);
  }
  if (q.kind === 'action' && cardOpts.length) box.appendChild(el('div', 'hint', 'Open your hand to play a highlighted card.'));
  if (only) { const b = el('button', 'opt back', 'Show all choices'); b.onclick = () => renderOptions(null); box.appendChild(b); }
  if (q.options.some(o => o.region) && !only) box.appendChild(el('div', 'hint', 'You can also tap a highlighted region on the map.'));
  if (guide) renderGuide();
}
// The action menu: playable cards first (the cards themselves are the buttons), then actions grouped by the die they use.
const NEED_ORDER = ['C', 'A', 'M', 'E', 'D', 'B', 'W', 'any'];
function renderActionMenu(list) {
  const box = $('#options'), side = pending.side;
  const optionButton = ({ o, i }, cls = '') => {
    const b = el('button', 'opt' + cls + (o.act === 'moveFel' || o.act === 'hide' ? ' primary' : ''));
    b.textContent = o.label.replace(/ \(Mordor Track\)$/, ' on the Mordor Track');
    b.dataset.choice = i; b.onclick = () => answer(i);
    return b;
  };
  const cards = list.filter(x => x.o.card && G.hands[side].includes(x.o.card));
  if (cards.length) {
    const group = el('div', 'act-group cards');
    group.appendChild(el('div', 'act-head', `<span>Play a card</span><small>tap to read, then play</small>`));
    const row = el('div', 'act-cards');
    for (const { o, i } of cards) {
      const c = cardEl(o.card); c.classList.add('playable'); c.dataset.choice = i;
      c.onclick = () => zoomCard(o.card, { label: `${o.label} · uses ${DIE_NAME[o.need] || 'a'} die`, fn: () => answer(i) });
      row.appendChild(c);
    }
    group.appendChild(row); box.appendChild(group);
  }
  const rest = list.filter(x => !(x.o.card && G.hands[side].includes(x.o.card)));
  for (const need of NEED_ORDER) {
    const acts = rest.filter(x => x.o.need === need && x.o.act !== 'skip');
    if (!acts.length) continue;
    const n = G.payable(side, need).length;
    const group = el('div', 'act-group');
    const use = need === 'C' && side === 'SH' ? 'Nazgûl, Minions, leaders' : DIE_USE[need];
    const name = need === 'any' ? '🎲 Any die' : `${DIE_IC[need]} ${DIE_NAME[need]} die`;
    group.appendChild(el('div', 'act-head', `<span>${name}</span><small>${n} you can use${use ? ' · ' + use : ''}</small>`));
    const row = el('div', 'act-row');
    for (const x of acts) row.appendChild(optionButton(x));
    group.appendChild(row); box.appendChild(group);
  }
  const extra = rest.filter(x => !x.o.need || x.o.act === 'skip');
  if (extra.length) {
    const row = el('div', 'act-row act-extra');
    for (const x of extra) row.appendChild(optionButton(x, x.o.act === 'skip' || x.o.act === 'pass' ? ' minor' : ''));
    box.appendChild(row);
  }
  if (guide) renderGuide();
}
function renderMany() {
  const { q } = pending; const box = $('#options');
  const sel = new Set(q.all ? q.items.map((_, i) => i) : []);
  const btns = q.items.map((it, i) => {
    const b = el('button', 'opt' + (sel.has(i) ? ' on' : ''), it.label);
    b.onclick = () => { sel.has(i) ? sel.delete(i) : (sel.size < q.max && sel.add(i)); b.classList.toggle('on', sel.has(i)); upd(); };
    box.appendChild(b); return b;
  });
  const ok = el('button', 'opt primary', 'Confirm');
  const upd = () => { ok.disabled = sel.size < q.min || sel.size > q.max; ok.style.opacity = ok.disabled ? .4 : 1; ok.textContent = `Confirm (${sel.size})`; };
  ok.onclick = () => { if (!ok.disabled) answer([...sel]); };
  box.appendChild(ok);
  if (q.back) { const b = el('button', 'opt back', '← Back'); b.onclick = () => answer([]); box.appendChild(b); }
  upd(); void btns;
}

// ---------------- agents ----------------
// Routine questions with an obvious answer are answered for the player (it is still logged, so saves replay the same).
function quickAnswer(q) {
  if (!quickOn || q.kind !== 'fellowshipPhase') return -1;
  if (!q.options.every(o => o.act === 'guide' || o.act === 'done')) return -1;
  return q.options.findIndex(o => o.act === 'done');
}
function humanAgent(g, side, q) {
  const quick = quickAnswer(q);
  if (quick >= 0) return Promise.resolve(quick);
  return new Promise(res => { pending = { q, side, resolve: res }; render(); renderQuestion(); });
}
function aiDelay(q) { if (watch) return q.kind === 'action' ? 450 : 140; return q.kind === 'action' ? 450 : 150; }
async function uiAI(g, side, q) { await sleep(aiDelay(q)); return aiAgent(g, side, q); }
// Pass and play: when the other side has to answer, cover the screen until the device has been handed over.
async function hotseatAgent(g, side, q) { if (side !== human && quickAnswer(q) < 0) await handOff(side); return humanAgent(g, side, q); }
function handOff(side) {
  return new Promise(res => {
    const from = human;
    stopMotion(); human = null; render();
    const c = $('#cover'); c.innerHTML = '';
    c.appendChild(el('h3', '', `Pass to the ${SIDENAME[side]} player`));
    c.appendChild(el('p', '', 'Your hand and the Fellowship’s hidden position stay covered until they tap.'));
    const b = el('button', `side-card ${side.toLowerCase()}`, `<span class="side-name">I’m the ${SIDENAME[side]} player</span><span class="side-desc">Show my hand</span>`);
    b.onclick = () => { c.classList.add('hidden'); human = side; save(); res(); };
    c.appendChild(b);
    // The player who just chose still holds the device, so they can take it back before passing it on.
    const last = undoable(from);
    if (last) { const u = el('button', 'opt', `↶ Wait, undo my last choice`); u.onclick = () => undo(from, last); c.appendChild(u); }
    c.classList.remove('hidden');
  });
}

// ---------------- undo ----------------
// A choice can be taken back until dice are rolled or a card or Hunt tile is drawn. The computer's answers since then
// go with it. In pass and play each player can only take back their own. Online it's a request: the friend's answers since
// then would go back too, so they have to say yes (UndoTalk in js/online.js).
function undoable(side) {
  if (!side || G.over || watch || (mode === 'online' && !net.connected)) return null;
  return G.undoPoint(side, t => (mode !== 'hotseat' && t.side !== side) || quickAnswer(t.q) >= 0);
}
// Online you can also ask while you wait for your friend.
const undoSide = () => pending?.side ?? (mode === 'online' && net.waiting && !turnStep ? human : null);
function renderUndo() {
  const b = $('#undo'), online = mode === 'online';
  b.classList.toggle('hidden', !undoable(undoSide()));
  b.textContent = online ? '↶ Ask to undo' : '↶ Undo';
  b.setAttribute('aria-label', online ? 'Ask your friend to let you undo your last choice' : 'Undo your last choice');
}
function undo(side, last = undoable(side)) {
  if (!last) return;
  start({
    side, seed: G.seed, log: G.log.slice(0, last.n), gameMode: mode, rulesVersion: G.rulesVersion, lords: G.lords, undoing: true,
    learn: guide && { dismissed: [...guide.dismissed] }, difficulty: G.skill?.[other(side)],
  });
  const label = last.q.type === 'choose' && last.q.options[last.a]?.label;
  toast(label ? `Undone: ${label}` : 'Undone');
}
$('#undo').onclick = () => {
  const side = undoSide(), last = undoable(side);
  if (!last) return;
  if (mode === 'online') net.talk.ask(last.n, G.log.length); else undo(side, last);
};
function newUndoTalk(undos) {
  const t = new UndoTalk({ host: net.role === 'host', undos, send: m => { if (net.conn && net.connected) net.conn.send(m); } });
  t.onChange = queueRender;
  t.onRefused = late => toast(late ? 'Too late to undo: dice, a card or a Hunt tile came up.' : 'Your friend said no to the undo.');
  t.onConflict = () => { if (net.role === 'guest') net.conn?.send({ type: 'resync' }); };
  t.onUndo = (n, undos, mine) => {
    start({ side: human, seed: G.seed, log: G.fullLog().slice(0, n), rulesVersion: G.rulesVersion, lords: G.lords, gameMode: 'online', undoing: true, undos });
    toast(mine ? 'Your friend said yes. Choose again.' : 'Undone. Your friend is choosing again.');
  };
  return t;
}
let undoAskShown = null; // the request on screen, so it is only drawn once
function renderUndoAsk() {
  const box = $('#undo-ask'), t = mode === 'online' ? net.talk : null;
  // Wait until this copy has caught up with the friend's and the game has stopped at a question.
  const ready = t?.incoming && t.caughtUp(G) && !turnStep && (pending || net.waiting);
  if (ready && !t.target(G)) { t.reply(G, false); return; }
  const now = ready ? t.incoming : t?.asked || null;
  if (now === undoAskShown) return;
  undoAskShown = now; box.innerHTML = ''; box.classList.toggle('hidden', !now);
  if (!now) return;
  const c = el('div', 'undo-card'); c.setAttribute('role', 'dialog'); c.setAttribute('aria-modal', 'true'); c.setAttribute('aria-labelledby', 'undo-ask-title');
  const title = text => { const h = el('h3', '', text); h.id = 'undo-ask-title'; c.appendChild(h); };
  const row = el('div', 'undo-row');
  const button = (cls, text, fn) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = fn; row.appendChild(b); return b; };
  if (ready) {
    const last = t.target(G), lines = G.history.slice(last.h);
    const mine = G.trail.filter(x => x.n > last.n && x.side === human && quickAnswer(x.q) < 0).length;
    title(`The ${SIDENAME[now.side]} ask to undo`);
    c.appendChild(el('p', '', 'Your friend wants to take back their last choice.'));
    if (lines.length) {
      c.appendChild(el('p', 'hint', 'This goes back:'));
      const ul = el('ul'); for (const l of lines) { const li = el('li'); li.textContent = l.text; ul.appendChild(li); }
      c.appendChild(ul);
    }
    if (mine) c.appendChild(el('p', '', mine === 1 ? 'Your own choice since then goes back too.' : `Your own ${mine} choices since then go back too.`));
    button('opt', 'No, play on', () => t.reply(G, false));
    button('opt primary', 'Yes, undo it', () => t.reply(G, true));
  } else {
    title('Asking your friend…');
    c.appendChild(el('p', '', 'They can let you take back your last choice, or say no.'));
    button('opt', 'Never mind', () => t.cancel());
  }
  c.appendChild(row); box.appendChild(c);
  row.firstChild.focus({ preventScroll: true });
}

// Board motion is visual only. The engine can continue to the next decision.
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
let motionOn = localStorage.getItem('mountdoom-motion') !== 'off';
const animations = new Set(), settling = new Map(), arrivingCards = new Set(), arrivingAtPile = new Set(), movingPieces = new Map();
let motionVersion = 0, flights = 0;
const handViewer = () => human || (watch ? 'FP' : null);
const motionEnabled = () => motionOn && !reducedMotion.matches && $('#cover').classList.contains('hidden');

function refreshSkip() {
  $('#skip-motion').classList.toggle('hidden', animations.size === 0 && flights === 0 && !(diceRoll && diceRoll.state !== 'waiting'));
}
function stopMotion() {
  motionVersion++;
  flights = 0;
  for (const animation of animations) animation.cancel();
  animations.clear(); settling.clear(); arrivingCards.clear(); arrivingAtPile.clear(); movingPieces.clear();
  $('#card-motion').replaceChildren();
  $('#card-cue').replaceChildren();
  $('#card-cue').classList.add('hidden');
  refreshSkip(); queueRender();
}
function skipMotion() { stopMotion(); if (diceRoll && diceRoll.state !== 'waiting') diceRoll.finish(); }
function motionOff() { stopMotion(); pendingRoll = null; diceRoll?.finish(); }
$('#skip-motion').onclick = skipMotion;
reducedMotion.addEventListener('change', () => { if (reducedMotion.matches) motionOff(); });

async function animate(node, frames, duration, options = {}) {
  const animation = node.animate(frames, { duration, fill: 'both', easing: 'ease-in-out', ...options });
  animations.add(animation); refreshSkip();
  try { await animation.finished; return true; }
  catch { return false; }
  finally { animation.cancel(); animations.delete(animation); refreshSkip(); }
}

function slideMarker(group, dx, dy) {
  const contents = group.querySelector('.marker-contents');
  contents.getAnimations().forEach(animation => animation.cancel());
  animate(contents, [{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], 350);
}

function visibleUnits(region, side, inside) {
  return G.unitsAt(region, side, inside).filter(unit => !movingPieces.has(unit));
}
function visibleCharacters(region, side, inside) {
  return G.charsAt(region, side, inside).filter(id => !movingPieces.has(id));
}

function updatePiecePositions() {
  const previous = pieceSnapshot;
  if (G.replaying()) { pieceSnapshot = null; return []; }
  pieceSnapshot = new Map();
  const groups = new Map();
  function record(piece, region, side, kind) {
    if (!REG[region]) return;
    pieceSnapshot.set(piece, region);
    const from = previous?.get(piece);
    if (!from || from === region) return;
    const key = `${side}:${from}:${region}`;
    if (!groups.has(key)) groups.set(key, { from, to: region, side, units: [], characters: [] });
    groups.get(key)[kind].push(piece);
  }
  for (const unit of G.units) record(unit, unit.loc, sideOf(unit.nat), 'units');
  for (const [id, char] of Object.entries(G.chars)) record(id, char.loc, CH[id].side === 'Shadow' ? 'SH' : 'FP', 'characters');
  return groups.values();
}

function animatePieces({ from, to, side, units, characters }) {
  const [x, originY] = anchor(from), [tx, targetY] = anchor(to);
  const y = originY + (artOn ? 22 : 3), ty = targetY + (artOn ? 22 : 3);
  const group = svgEl('g', { class: `army moving-army ${side.toLowerCase()}` });
  const contents = svgEl('g', { transform: `translate(${x} ${y})` });
  group.appendChild(contents);
  const label = [units.length || '', ...characters.map(id => INIT[id])].filter(Boolean).join(' · ');
  const width = Math.max(30, label.length * 9 + 18);
  contents.appendChild(svgEl('rect', { x: -width / 2, y: -13, width, height: 26, rx: 13 }));
  const text = svgEl('text', { y: 1, 'font-size': 16 });
  text.textContent = label; contents.appendChild(text);
  if (artOn) {
    const unit = units[0];
    const figures = [...(unit ? [unitArt(unit.nat, unit.t)] : []), ...characters.map(charPic)].filter(Boolean);
    figures.forEach((path, i) => contents.appendChild(svgImg(path, (i - figures.length / 2) * 32, -54, 32, 43)));
  }
  layers.motion.appendChild(group);
  const pieces = units.concat(characters);
  for (const piece of pieces) movingPieces.set(piece, group);
  animate(group, [{ transform: 'none' }, { transform: `translate(${tx - x}px, ${ty - y}px)` }], 380).then(() => {
    group.remove();
    for (const piece of pieces) if (movingPieces.get(piece) === group) movingPieces.delete(piece);
    queueRender();
  });
}

function onScreenCenter(element, clip = element) {
  if (!element) return null;
  const r = element.getBoundingClientRect(), area = clip.getBoundingClientRect();
  const x = r.left + r.width / 2, y = r.top + r.height / 2;
  if (!r.width || !r.height || x < area.left || x > area.right || y < area.top || y > area.bottom) return null;
  return { x, y, width: r.width };
}
function cardCenter(id, side, zone) {
  const board = $('#board');
  if (zone === 'hand') {
    if (side !== handViewer()) return onScreenCenter($('#opponent-hand'));
    return onScreenCenter($(`[data-hand-card="${id}"]`), $('#hand')) || onScreenCenter($('#hand')) || onScreenCenter($('#pocket-hand'));
  }
  if (zone === 'deck') return onScreenCenter($(`[data-pile="${side}${CARDS[id].deck}"]`), board);
  if (zone === 'discard') return onScreenCenter($(`[data-pile="${side}discard"]`), board);
  if (zone === 'table') return onScreenCenter($(`[data-table-card="${id}"]`), board);
  const r = board.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, width: Math.min(114, r.height / 1.8) };
}
function cardCue(text) {
  const list = $('#card-cue'), cue = el('span', 'card-cue-label');
  cue.textContent = text;
  list.appendChild(cue); list.classList.remove('hidden');
  return () => { cue.remove(); list.classList.toggle('hidden', !list.childElementCount); };
}
function cuePoint() {
  const board = $('#board').getBoundingClientRect();
  return { x: board.right - 33, y: board.bottom - 46, width: 38 };
}
function flightFrame(point, width, opacity = 1) {
  return { transform: `translate3d(${point.x}px, ${point.y}px, 0) translate(-50%, -50%) scale(${Math.max(.28, Math.min(1.27, point.width / width))})`, opacity };
}
function cardBackEl(side, deck) {
  const back = el('div', `flying-back ${side.toLowerCase()}`, '◆');
  if (!artOn) return back;
  const image = el('img');
  image.alt = '';
  image.draggable = false;
  image.onerror = event => { if (image.dataset.fb) image.remove(); else imgFallback(event); };
  image.src = art(CARD_BACK[side][deck]);
  back.appendChild(image);
  return back;
}
function makeFlyingCard(event) {
  const { side, id, faceUp, from, to } = event;
  const showFace = faceUp || ((to === 'hand' || from === 'hand') && handViewer() === side);
  const card = showFace ? cardEl(id) : cardBackEl(side, CARDS[id].deck);
  card.querySelector('img')?.removeAttribute('loading');
  return card;
}
function handleCardMotion(event) {
  if (!motionEnabled()) return;
  const { id, side, from, to } = event;
  if (to === 'table' || to === 'discard') arrivingAtPile.add(id);
  if (from === 'play' && settling.has(id)) { settling.get(id).end = to; return; }
  const record = { end: null };
  if (to === 'play') settling.set(id, record);
  if (to === 'hand' && side === handViewer()) arrivingCards.add(id);
  const combat = from === 'combat' || from === 'tableCombat';
  const origin = cardCenter(id, side, combat ? (from === 'combat' ? 'hand' : 'table') : from);
  const delay = to === 'hand' ? Math.min(flights, 5) * 68 : combat ? Math.min(flights, 2) * 330 : 0;
  const version = motionVersion;
  flights++; refreshSkip();
  animateCard(event, record, origin, delay, version, combat).catch(console.error).finally(() => {
    if (version !== motionVersion) return;
    flights--;
    if (settling.get(id) === record) settling.delete(id);
    if (to === 'hand') arrivingCards.delete(id);
    else arrivingAtPile.delete(id);
    refreshSkip(); queueRender();
  });
}

async function animateCard(event, record, origin, delay, version, combat) {
  const { side, id, from, to } = event;
  // Give the destination hand or table a layout before measuring its position.
  await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  if (delay) await sleep(delay);
  if (version !== motionVersion) return;

  const centered = combat || to === 'play';
  const center = cardCenter(id, side, 'play');
  const originLabel = from === 'play' ? CARDS[id].title : from === 'deck'
    ? `${SIDENAME[side]} · ${CARDS[id].deck === 'character' ? 'Character' : 'Strategy'} deck`
    : `${SIDENAME[side]} · ${from === 'table' || from === 'tableCombat' ? 'in play' : 'hand'}`;
  const clearOriginCue = origin && from !== 'play' ? null : cardCue(originLabel);
  const clearTitle = centered ? cardCue(combat ? CARDS[id].ct : CARDS[id].title) : null;
  const overlay = el('div', 'card-flight');
  const card = makeFlyingCard(event);
  overlay.appendChild(card); $('#card-motion').appendChild(overlay);
  const width = card.offsetWidth;
  let clearDestinationCue;
  try {
    if (centered) {
      if (!await animate(overlay, [flightFrame(origin || cuePoint(), width), flightFrame(center, width)], 210)) return;
      if (!await animate(overlay, [flightFrame(center, width), flightFrame(center, width)], combat ? 420 : 550)) return;
    }

    const destination = centered && !combat ? record.end : to;
    if (!destination) {
      await animate(overlay, [flightFrame(center, width), flightFrame(center, width, 0)], 120);
      // If the card resolved during the fade, it still needs its trip to the pile.
      if (!record.end || version !== motionVersion) return;
    }
    const zone = destination || record.end;
    const target = cardCenter(id, side, zone);
    if (!target && (zone === 'discard' || zone === 'table')) {
      clearDestinationCue = cardCue(`${SIDENAME[side]} · ${zone === 'table' ? 'in play' : 'discard'}`);
    }
    await animate(overlay, [
      flightFrame(centered ? center : origin || cuePoint(), width),
      flightFrame(target || cuePoint(), width, target ? 1 : .5)
    ], centered ? 240 : 360);
  } finally {
    overlay.remove(); clearOriginCue?.(); clearTitle?.(); clearDestinationCue?.();
  }
}

// ---------------- events ----------------
let toastT = null;
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 2600); }
let saveNext = false; // after an undo, save once the shorter log has been replayed
function onEvent(type, d) {
  if (type === 'ask' && saveNext) { saveNext = false; save(); }
  if (audience.size && mode === 'online') {
    if (type === 'ask') asked = { n: G.log.length, h: stateHash(G) };
    if (type === 'answer') { const n = G.log.length - 1; audience.tell({ type: 'answer', n, a: G.log[n], h: asked?.n === n ? asked.h : undefined, u: net.undos }); }
  }
  if (type === 'msg') { if (d.side && d.side !== human && !/^(Shadow|Free Peoples) roll:/.test(d.text)) toast(d.text); appendLog(d.text, d.side); }
  else if (type === 'move') { flashRegion(d.to); }
  else if (type === 'capture') { flashRegion(d.r); }
  else if (type === 'roll' && d.kind === 'combat') showRolls(d.rolls);
  else if (type === 'roll' && d.kind === 'hunt') showHunt(d.rolls, d.hits);
  else if (type === 'tile') showTile(d.tile);
  else if (type === 'cardMotion') handleCardMotion(d);
  else if (type === 'answer' && mode === 'ai') save();
  else if (type === 'over') { save(true); setTimeout(() => showOver(d), 400); }
  queueRender();
}
let fxT = null;
function fx(html, ms = 1600) {
  const b = $('#battlefx'); b.innerHTML = `<div class="bfx">${html}</div>`; b.classList.remove('hidden');
  b.firstChild.onclick = () => b.classList.add('hidden'); // tap to dismiss early
  clearTimeout(fxT); fxT = setTimeout(() => b.classList.add('hidden'), ms);
}
function showRolls(rolls) {
  const row = (side) => { const R = rolls[side]; return `<div>${SIDENAME[side]}</div><div class="rolls">${R.r.map(v => `<div class="rd ${side.toLowerCase()}${R.hit(v) ? ' hit' : ''}">${v}</div>`).join('')}</div>`; };
  fx(`<h4>⚔ Battle</h4>${row('SH')}${row('FP')}`);
}
function showHunt(r, hits) { fx(`<h4>👁 The Hunt</h4><div class="rolls">${r.map(v => `<div class="rd sh${v >= 6 ? ' hit' : ''}">${v}</div>`).join('')}</div><div>${hits ? `${hits} success${hits > 1 ? 'es' : ''}` : 'The Fellowship slips by'}</div>`); }
function showTile(t) { fx(`<h4>Hunt tile</h4>${artOn ? `<img class="tile-img" src="${art(tileArt(t))}">` : `<div style="font-size:34px;font-family:Cinzel">${t.value === 'eye' ? '👁' : t.value === 'die' ? '🎲' : t.value}</div>`}<div>${t.name && t.name.length > 3 ? t.name : ''}${t.reveal ? ' · Reveal' : ''}${t.stop ? ' · Stop' : ''}</div>`, 1900); }
const LOG = [];
function appendLog(text, side) { LOG.push({ text, side, t: G ? G.turn : 0 }); if (LOG.length > 1500) LOG.shift(); }

function openDrawer(title, body) { $('#drawer-title').textContent = title; const b = $('#drawer-body'); b.innerHTML = ''; if (typeof body === 'string') b.innerHTML = body; else b.appendChild(body); $('#drawer').classList.remove('hidden'); }
function showLog() {
  const b = el('div');
  for (const l of G.history.slice(-400)) b.appendChild(el('div', `log-line ${l.text.startsWith('—') ? 'turn' : l.side || ''}`, l.text));
  openDrawer('Chronicle', b); setTimeout(() => { $('#drawer-body').scrollTop = 1e9; }, 0);
}
function showNations() {
  const b = el('div');
  const reserves = el('details', 'board-card-list');
  reserves.appendChild(el('summary', 'opt', 'Reinforcements'));
  for (const side of ['FP', 'SH']) {
    const heading = el('h4', side.toLowerCase());
    heading.textContent = SIDENAME[side];
    reserves.appendChild(heading);
    for (const nation of Object.keys(G.nations).filter(n => sideOf(n) === side)) {
      const types = [['r', 'Regular'], ['e', 'Elite']];
      if (side === 'FP') types.push(['l', 'Leader']);
      if (nation === 'sauron') types.push(['n', 'Nazgûl']);
      const row = el('div', 'pile-row');
      row.appendChild(el('strong', '', NATNAME[nation]));
      const counts = el('div');
      counts.textContent = types.map(([type, label]) => `${G.reserve(nation, type).length} ${label}`).join(' · ');
      row.appendChild(counts);
      reserves.appendChild(row);
    }
  }
  b.appendChild(reserves);
  for (const n of Object.keys(G.nations)) {
    const N = G.nations[n];
    const steps = [3, 2, 1, 0].map(s => `<i class="${N.steps === s ? 'on' : ''}">${s === 0 ? '⚔' : s}</i>`).join('');
    b.appendChild(el('div', 'nat-row', `<div><b style="color:${NATCOL[n]}">■</b> ${NATNAME[n]}<br><small style="color:var(--dim)">${SIDENAME[sideOf(n)]} · ${N.active ? 'Active' : 'Passive'}${N.steps === 0 ? ' · At War' : ''}</small></div><div class="steps">${steps}</div>`));
  }
  const tc = el('div', '', `<h4 style="font-family:Cinzel;color:var(--gold2)">Cards on the table</h4>`);
  for (const s of ['FP', 'SH']) for (const id of G.table[s]) { const c = cardEl(id); c.style.display = 'inline-flex'; c.style.margin = '4px'; c.onclick = () => zoomCard(id); tc.appendChild(c); }
  if (!G.table.FP.length && !G.table.SH.length) tc.appendChild(el('div', 'hint', 'None.'));
  b.appendChild(tc);
  b.appendChild(el('div', '', `<h4 style="font-family:Cinzel;color:var(--gold2)">The Fellowship</h4><div>${G.fellowship().map(cname).join(', ') || 'Only the Ring-bearers'} (Guide: ${cname(G.fel.guide)})</div><div style="color:var(--dim);margin-top:6px">Hunt pool: ${G.hunt.pool.length} tiles · Eyes drawn so far: ${G.hunt.eyesOut.length}</div><div style="color:var(--dim);margin-top:6px">Elven Rings: Free Peoples ${G.rings.FP} · Shadow ${G.rings.SH}</div>`));
  if (G.lords) b.appendChild(lordsPanel());
  openDrawer('Nations & Table', b);
}
// Lords of Middle-earth: who holds each Ring, and what every new character does.
function lordsPanel() {
  const w = el('div', 'lords-panel', '<h4>Lords of Middle-earth</h4>');
  const holder = { FP: 'Free Peoples', SH: 'Shadow', gone: 'used up' };
  w.appendChild(el('p', 'hint', Object.entries(G.ringSet).map(([r, s]) => `${RING_NAME[r]}: ${holder[s]}`).join(' · ')));
  for (const c of LORDS) {
    const l = G.chars[c].loc, where = REG[l] ? rname(l) : { fel: 'Guide of the Fellowship', dead: 'eliminated', removed: 'gone' }[l] || 'not in play';
    const row = el('div', 'lord-row');
    if (artOn) { const im = el('img'); im.src = art(charPic(c)); im.alt = ''; im.onerror = imgFallback; row.appendChild(im); }
    row.appendChild(el('div', '', `<b>${cname(c)}</b> <small>${where}${c === 'balrog' && REG[l] ? (G.balrogAwake ? ', awake' : ', asleep') : ''}</small><p>${LORDS_INFO[c]}</p>`));
    w.appendChild(row);
  }
  return w;
}
function showBoardCards(side, section, id) {
  if (id) { zoomCard(id); return; }
  const panel = el('div', 'board-card-list');
  for (const current of side ? [side] : ['FP', 'SH']) {
    const heading = el('h4', current.toLowerCase());
    heading.textContent = SIDENAME[current]; panel.appendChild(heading);
    for (const deck of DECKS) {
      const label = deck === 'character' ? 'Character' : 'Strategy';
      panel.appendChild(el('div', 'pile-row', `${label} deck <b>${G.decks[G.deckKey(current, deck)].length}</b>`));
    }
    const discard = [...G.discards[current]].reverse();
    panel.appendChild(el('div', 'pile-row', `Discard <b>${discard.length}</b>`));
    const row = el('div', 'pile-faces');
    for (const card of discard) {
      if (G.publicDiscards.has(card) || handViewer() === current) {
        const button = el('button', 'pile-preview');
        button.setAttribute('aria-label', CARDS[card].title);
        button.appendChild(cardEl(card)); button.onclick = () => zoomCard(card);
        row.appendChild(button);
      } else row.appendChild(cardBackEl(current, CARDS[card].deck));
    }
    if (discard.length && section === 'discard') panel.appendChild(row);
    else if (discard.length) {
      const button = el('button', 'opt back', 'View discard pile');
      button.onclick = () => showBoardCards(current, 'discard'); panel.appendChild(button);
    }
    if (G.table[current].length) {
      panel.appendChild(el('div', 'pile-row', 'In play'));
      G.table[current].forEach(card => {
        const button = el('button', 'opt');
        button.textContent = CARDS[card].title; button.onclick = () => zoomCard(card);
        panel.appendChild(button);
      });
    }
  }
  openDrawer('Decks & discard', panel);
}
function showRegion(r) {
  const R = REG[r];
  const b = el('div', 'region-info');
  let h = `<h4>${R.name}</h4><div style="color:var(--dim)">${R.nation ? NATNAME[R.nation] : 'Free land'}${R.settlement ? ` · ${R.settlement}${R.vp ? ` (${R.vp} VP)` : ''}` : ''}${R.settlement && G.ctrl[r] ? ` · held by ${SIDENAME[G.ctrl[r]]}` : ''}</div>`;
  for (const s of ['FP', 'SH']) for (const inside of [false, true]) { const d = G.describeArmy(r, s, inside); if (d) h += `<p><b>${SIDENAME[s]}${inside ? ' (besieged inside)' : ''}:</b> ${d}</p>`; }
  h += `<p style="color:var(--dim)">Neighbours: ${R.adj.map(rname).join(', ')}</p>`;
  b.innerHTML = h; openDrawer('Region', b);
}
function showMenu() {
  const b = el('div');
  const add = (label, fn) => { const x = el('button', 'menu-btn', label); x.onclick = fn; b.appendChild(x); };
  add('🏰 Nations, reinforcements & table', showNations);
  add('📜 Chronicle (game log)', showLog);
  add('🗺 Show the whole board', () => { resetCamera(); $('#drawer').classList.add('hidden'); });
  add(motionOn ? 'Turn board animations off' : 'Turn board animations on', () => {
    motionOn = !motionOn;
    localStorage.setItem('mountdoom-motion', motionOn ? 'on' : 'off');
    if (!motionOn) motionOff();
    $('#drawer').classList.add('hidden');
  });
  add(quickOn ? 'Ask about changing the Guide every turn' : 'Skip the Fellowship phase when there’s nothing to decide', () => {
    quickOn = !quickOn;
    localStorage.setItem(QUICK, quickOn ? 'on' : 'off');
    $('#drawer').classList.add('hidden');
  });
  add(artOn ? '🎨 Turn board & card artwork off' : '🎨 Turn board & card artwork on', () => { artOn = !artOn; localStorage.setItem('mountdoom-art', artOn ? 'on' : 'off'); buildMap(); render(); if (pending) renderQuestion(); $('#drawer').classList.add('hidden'); });
  if (guide?.key && !guide.visible) add('Show Learn to Play hint', () => {
    changeGuide(0);
    $('#drawer').classList.add('hidden');
  });
  if (mode === 'online') add('🌐 Online game, invite & spectators', showNetInfo);
  if (mode === 'spectate') { add('🏠 Stop watching', leaveOnline); b.appendChild(el('div', 'hint', 'You see what both players can see: hands and the Fellowship’s hidden moves stay secret.')); openDrawer('Menu', b); return; }
  add('🏠 Main menu (game is saved)', () => location.reload());
  if (mode === 'online') add('⚠️ Leave this online game', () => { if (confirm('Leave this online game? You won’t be able to continue it from this device.')) { localStorage.removeItem(ONLINE); location.reload(); } });
  else add('⚠️ Abandon this game', () => { if (confirm('Abandon this game? It cannot be resumed.')) { localStorage.removeItem(SAVE); location.reload(); } });
  b.appendChild(el('div', 'hint', `${mode === 'ai' ? `Difficulty: ${LEVELS[levelKey(G.skill?.[other(human)])].name}. ` : ''}${G.lords ? 'With Lords of Middle-earth. ' : ''}Seed ${G.seed}. Pinch or scroll to zoom. Drag with one or two fingers to pan, or drag with a mouse. Tap a region to see its armies. Glowing cards can be played.`));
  openDrawer('Menu', b);
}
function showOver(d) {
  if (overShown) return; overShown = true;
  const neutral = watch || mode === 'hotseat' || mode === 'spectate', win = !neutral && d.winner === human;
  $('#prompt').innerHTML = `${neutral ? '' : win ? 'Victory!' : 'Defeat.'} ${SIDENAME[d.winner]} win`;
  $('#options').innerHTML = `<div class="hint" style="font-size:16px;font-style:normal">${d.reason}</div>`;
  const b = el('button', 'opt primary', 'New game'); b.onclick = mode === 'spectate' ? leaveOnline : () => location.reload(); if (mode === 'spectate') b.textContent = 'Main menu'; $('#options').appendChild(b);
  fx(`<h4>${win ? 'Victory!' : neutral ? 'Game over' : 'Defeat'}</h4><div style="font-size:18px">${d.reason}</div>`, 6000);
}


// ---------------- save / start ----------------
function save(clear = false) {
  if (!G || watch || mode === 'spectate' || (G.over && !clear)) return;
  const key = mode === 'online' ? ONLINE : SAVE;
  try {
    if (clear) localStorage.removeItem(key);
    else if (mode === 'online') localStorage.setItem(ONLINE, JSON.stringify({ role: net.role, code: net.code, human, seed: G.seed, rulesVersion: G.rulesVersion, lords: G.lords, log: G.fullLog(), undos: net.undos, turn: G.turn, t: Date.now() }));
    else localStorage.setItem(SAVE, JSON.stringify({ mode, ...(mode === 'ai' && { level: levelKey(G.skill?.[other(human)]) }), seed: G.seed, human, rulesVersion: G.rulesVersion, lords: G.lords, log: G.log, turn: G.turn, t: Date.now(), ...(guide && { learn: { dismissed: [...guide.dismissed] } }) }));
  } catch (e) { /* storage unavailable */ }
}
const loadKey = k => { try { return JSON.parse(localStorage.getItem(k)); } catch (e) { return null; } };
function show(id) { for (const s of ['home', 'lobby', 'game']) $('#' + s).classList.toggle('hidden', s !== id); }

function start({ side, seed, log = null, gameMode = 'ai', rulesVersion = RULES_VERSION, lords = 0, learn = null, difficulty = level, undoing = false, undos = 0 }) {
  mode = gameMode; watch = mode === 'watch'; human = mode === 'hotseat' && !undoing ? null : side;
  guide = mode === 'ai' && learn ? new LearnGuide(learn.dismissed, side) : null;
  diceRoll?.close(); diceRoll = pendingRoll = null;
  pending = null; turnStep = null; setPocketView(''); overShown = false; $('#cover').classList.add('hidden'); $('#cardzoom').classList.add('hidden');
  show('game');
  let agents;
  if (watch) agents = { FP: uiAI, SH: uiAI };
  else if (mode === 'hotseat') agents = { FP: hotseatAgent, SH: hotseatAgent };
  else if (mode === 'online') {
    if (net.link) net.link.send = () => {}; // an old copy of the game (before a resync) must not talk any more
    net.undos = undos; net.talk = newUndoTalk(undos);
    const link = net.link = new Link(undos);
    link.send = m => { if (net.conn && net.connected) net.conn.send(m); };
    link.onWait = s => { net.waiting = s; queueRender(); };
    link.onDesync = onDesync;
    net.waiting = null;
    agents = { [side]: link.local(humanAgent), [other(side)]: link.remote() };
  } else if (mode === 'spectate') {
    net.undos = undos;
    const link = net.link = new Link(undos);
    link.onWait = s => { net.waiting = s; queueRender(); };
    link.onDesync = () => { if (++net.desyncs <= 3) net.conn?.send({ type: 'watch', v: NET_VERSION }); };
    net.waiting = null;
    agents = { FP: link.remote(), SH: link.remote() };
  } else agents = { [side]: humanAgent, [other(side)]: uiAI };
  const g = G = new Game({
    seed, agents, rulesVersion, lords, replay: log, quiet: undoing, skill: mode === 'ai' ? { [other(side)]: levelKey(difficulty) } : null, // watch mode plays at Hard
    onTurnStep: step => { if (G === g) return pauseForTurnStep(step); },
    onEvent: (t, d) => { if (G === g) onEvent(t, d); },
    observe: guide ? (t, d, game) => { if (G === g) guide?.observe(t, d, game); } : null,
  });
  if (undoing) { stopMotion(); pieceSnapshot = null; saveNext = true; } else buildMap(); // an undo keeps the map where it was
  render();
  if (!log || mode === 'online') save();
  if (mode === 'online' && audience.size) audience.tell(watchStart());
  window.G = G;
  g.run().then(() => { if (G === g) render(); }).catch(e => { console.error(e); if (G === g) $('#prompt').textContent = 'Something went wrong: ' + e.message; });
}

// ---------------- online ----------------
function netChip() {
  if (mode === 'spectate') return `<div class="chip net ${net.connected ? 'on' : 'off'}">👀 ${net.connected ? 'Watching live' : 'Reconnecting…'}</div>`;
  if (mode !== 'online') return '';
  const eyes = net.watchers ? ` · 👀 ${net.watchers}` : '';
  return `<div class="chip net ${net.connected ? 'on' : 'off'}" id="chip-net">🌐 ${net.connected ? 'Friend connected' : 'Friend offline'}${eyes}</div>`;
}
function onDesync() {
  net.desyncs++;
  console.warn('online games drifted apart; resyncing from the host');
  if (net.desyncs > 3) toast('Your two games keep drifting apart. Make sure you both have the latest version (refresh the page).');
  if (net.role === 'guest') net.conn && net.conn.send({ type: 'resync' });
  else sendStart();
}
// Heartbeat: a dropped connection doesn't always say so, so each side pings and treats 12 s of silence as a drop.
setInterval(() => {
  audience.beat();
  if (!net.conn || !net.connected) return;
  net.conn.send({ type: 'ping' });
  if (Date.now() - net.heard > 12000) lost(net.conn);
}, 4000);
function lost(c) {
  if (net.conn !== c || !net.connected) return;
  net.connected = false; net.talk?.clear(); queueRender();
  if (net.role === 'host') { toast('Your friend disconnected.'); return; }
  net.conn = null; try { c.close(); } catch (e) { /* gone */ }
  if (net.role === 'spectator') { if (!G?.over) setTimeout(() => watchJoin(net.code, false), 2000); return; }
  net.watchers = 0;
  if (G) toast('Lost the connection — reconnecting…');
  setTimeout(() => guestJoin(net.code, false), 2000);
}
function sendStart(log = G.fullLog()) { if (net.conn && net.connected) net.conn.send({ type: 'start', v: NET_VERSION, seed: G.seed, rulesVersion: G.rulesVersion, lords: G.lords, side: other(human), log, undos: net.undos }); }
const watchStart = () => ({ type: 'watch-start', v: NET_VERSION, seed: G.seed, rulesVersion: G.rulesVersion, lords: G.lords, log: G.fullLog(), undos: net.undos });

// Quick emotes (js/emotes.js): 💬 on the map opens the choices, and a bubble pops up on both screens.
const emotes = new EmoteSender(m => { if (!net.conn || !net.connected) return false; net.conn.send(m); audience.tell({ ...m, side: human }); return true; });
function openEmotes(on) {
  $('#emote-tray').classList.toggle('hidden', !on);
  $('#emote-btn').setAttribute('aria-expanded', on);
}
function renderEmotes() {
  const on = mode === 'online' && net.connected;
  $('#emote-btn').classList.toggle('hidden', !on);
  if (!on) openEmotes(false);
}
function showEmote(e, side) {
  if (!e) return;
  const box = $('#emote-bubbles'), b = el('div', `emote-bubble ${side.toLowerCase()}`, `<span class="emote-icon">${e.icon}</span><span><small>${mode === 'spectate' ? SIDENAME[side] : side === human ? 'You' : 'Your friend'}</small>${e.text}</span>`);
  while (box.children.length > 2) box.firstChild.remove();
  box.appendChild(b);
  setTimeout(() => b.remove(), 4500);
}
function setupEmotes() {
  for (const e of EMOTES) {
    const b = el('button', 'emote', `<span class="emote-icon">${e.icon}</span>${e.text}`); b.type = 'button';
    b.onclick = () => {
      openEmotes(false);
      if (!emotes.say(e.id)) return;
      showEmote(e, human);
      $('#emote-btn').disabled = true; setTimeout(() => { $('#emote-btn').disabled = false; }, emotes.wait());
    };
    $('#emote-tray').appendChild(b);
  }
  $('#emote-btn').onclick = () => openEmotes($('#emote-tray').classList.contains('hidden'));
  document.addEventListener('pointerdown', e => { if (!e.target.closest('#emotes')) openEmotes(false); }, true);
}

function inviteBox(code, watching = false) {
  const w = el('div', 'invite'), link = joinLink(code, watching);
  w.appendChild(el('div', 'hint', watching ? 'Anyone with this link can look on. They see only what both players can see.' : 'Your friend can point their camera at this code, open the link, or type the game code.'));
  const qr = el('div', 'qr hidden'); w.appendChild(qr);
  qrSvg(link).then(svg => { if (svg) { qr.innerHTML = svg; qr.classList.remove('hidden'); } else qr.remove(); });
  w.appendChild(el('div', 'code', code));
  const row = el('div', 'row');
  if (navigator.share) { const b = el('button', 'opt primary', watching ? 'Share the link' : 'Share the invite'); b.onclick = () => navigator.share({ title: 'Mount Doom', text: `${watching ? 'Watch' : 'Join'} my War of the Ring game (code ${code})`, url: link }).catch(() => {}); row.appendChild(b); }
  const cp = el('button', 'opt', 'Copy the link'); cp.onclick = () => { navigator.clipboard && navigator.clipboard.writeText(link); cp.textContent = 'Copied'; }; row.appendChild(cp);
  w.appendChild(row);
  const inp = el('input'); inp.readOnly = true; inp.value = link; inp.onfocus = () => inp.select(); w.appendChild(inp);
  return w;
}
function showNetInfo() {
  const b = el('div');
  b.appendChild(el('p', '', `You are playing the <b>${SIDENAME[human]}</b>. Your friend ${net.connected ? 'is connected' : 'is not connected right now'}.`));
  if (net.role === 'host') b.appendChild(inviteBox(net.code));
  else b.appendChild(el('p', 'hint', `Game code ${net.code}. If your friend's game closes, it reconnects by itself once they open it again.`));
  b.appendChild(el('h4', '', `👀 Spectators${net.watchers ? ` · ${net.watchers} watching` : ''}`));
  b.appendChild(inviteBox(net.code, true));
  openDrawer('Online game', b);
}
function leaveOnline() { const n = new URLSearchParams(location.search).get('net'); location.href = location.pathname + (n ? '?net=' + n : ''); }
function lobby(title, body) {
  show('lobby'); const L = $('#lobby-inner'); L.innerHTML = '';
  L.appendChild(el('h1', '', 'Mount Doom'));
  L.appendChild(el('h2', '', title));
  for (const x of [].concat(body)) L.appendChild(x);
  const back = el('button', 'link-btn', 'Back to the main menu'); back.onclick = leaveOnline;
  L.appendChild(back);
}
const status = (text, cls = 'lobby-status') => el('div', cls, text);

// Host: pick a side, open the game, wait for the friend.
function hostSetup() {
  const pick = el('div', 'side-pick');
  for (const side of ['FP', 'SH']) {
    const b = el('button', `side-card ${side.toLowerCase()}`, `<span class="side-name">${SIDENAME[side]}</span><span class="side-desc">${side === 'FP' ? 'You carry the Ring. Your friend plays the Shadow.' : 'You hunt the Ring. Your friend plays the Free Peoples.'}</span>`);
    b.onclick = () => { const old = loadKey(ONLINE); if (old && !confirm('Start a new online game? Your current online game will be replaced.')) return; hostOpen({ code: newGameCode(), side, seed: (Math.random() * 2 ** 31) | 0, log: null, lords: newLords(), fresh: true }); };
    pick.appendChild(b);
  }
  lobby('Which side will you play?', [pick, ...(lordsOn ? [status('With Lords of Middle-earth. You can turn it off on the main menu.')] : [])]);
}
async function hostOpen({ code, side, seed, log, fresh, rulesVersion = RULES_VERSION, lords = 0, undos = 0 }) {
  Object.assign(net, { role: 'host', code, connected: false });
  if (fresh) lobby('Invite a friend', [status('Opening the game…')]);
  else if (!G) start({ side, seed, log, rulesVersion, lords, undos, gameMode: 'online' }); // resuming: show the board straight away
  let h;
  try { h = net.host = await hostGame(code); }
  catch (e) {
    const retry = el('button', 'opt primary', 'Try again'); retry.onclick = () => hostOpen({ code, side, seed, log, fresh, rulesVersion, lords, undos });
    if (!G) lobby('Invite a friend', [status(e.message, 'lobby-error'), retry]); else { toast(e.message); setTimeout(() => hostOpen({ code, side, seed, log, fresh: false, rulesVersion, lords, undos }), 5000); }
    return;
  }
  if (!G) lobby('Invite a friend', [inviteBox(code), status(`You play the ${SIDENAME[side]}. Waiting for your friend to join…`)]);
  h.onError(msg => toast(msg));
  h.onConnection(c => {
    c.onMessage(m => {
      if (!m || typeof m !== 'object') return;
      if (c === net.conn) net.heard = Date.now();
      audience.heard(c);
      if (m.type === 'watch') {
        if (m.v !== NET_VERSION) { c.send({ type: 'error', message: 'This game runs a different version of Mount Doom. Refresh the page and try again; the players may need to as well.' }); return; }
        if (c === net.conn) return;
        if (!audience.add(c)) { c.send({ type: 'error', message: 'This game already has as many spectators as it can take.' }); return; }
        c.send(G ? watchStart() : { type: 'watch-wait' });
        return;
      }
      if (m.type === 'hello') {
        net.heard = Date.now();
        if (m.v !== NET_VERSION) { c.send({ type: 'error', message: 'Your friend has a different version of Mount Doom. Both of you refresh the page, then try again.' }); return; }
        if (net.conn && net.conn !== c) try { net.conn.close(); } catch (e) { /* gone */ }
        net.conn = c; net.connected = true;
        net.talk?.clear();
        if (!G) { start({ side, seed, log, rulesVersion, lords, undos, gameMode: 'online' }); toast('Your friend joined. The game begins!'); }
        else toast('Your friend is connected.');
        const mine = G.fullLog(), { log: full, undos: u } = reconcile({ log: mine, undos: net.undos }, m.log && { log: m.log, undos: m.undos || 0 });
        // The connection dropped just after the friend agreed to an undo: go back here too.
        if (u !== net.undos) start({ side: human, seed: G.seed, log: full, rulesVersion: G.rulesVersion, lords: G.lords, gameMode: 'online', undoing: true, undos: u });
        else for (let n = mine.length; n < full.length; n++) net.link.receive({ type: 'answer', n, a: full[n], u });
        sendStart(full);
        if (audience.size) c.send({ type: 'watchers', n: audience.size });
        queueRender();
      } else if (c !== net.conn) return;
      else if (m.type === 'answer') net.link.receive(m);
      else if (m.type === 'resync') sendStart();
      else if (m.type === 'emote') { const e = readEmote(m); showEmote(e, other(human)); if (e) audience.tell({ type: 'emote', id: e.id, side: other(human) }); }
      else net.talk?.receive(m, other(human));
    });
    c.onClose(() => { audience.remove(c); lost(c); });
  });
}

// Guest: connect, then play whatever the host sends (and reconnect by itself if the line drops).
async function guestJoin(code, first = true) {
  Object.assign(net, { role: 'guest', code });
  if (first) lobby('Joining your friend', [status('Connecting…')]);
  let c;
  try { c = await joinGame(code); }
  catch (e) {
    if (first && !G) {
      const retry = el('button', 'opt primary', 'Try again'); retry.onclick = () => guestJoin(code, true);
      lobby('Joining your friend', [status(e.message, 'lobby-error'), retry]);
    } else setTimeout(() => guestJoin(code, false), 4000);
    return;
  }
  net.conn = c; net.connected = true; net.heard = Date.now();
  clearJoinFromUrl();
  if (first && !G) lobby('Joining your friend', [status('Connected — setting up the board…')]);
  c.onMessage(m => {
    if (!m || typeof m !== 'object' || c !== net.conn) return;
    net.heard = Date.now();
    if (m.type === 'start') {
      if (m.v !== NET_VERSION) { toast('Your friend has a different version of Mount Doom. Both of you refresh the page.'); return; }
      start({ side: m.side, seed: m.seed, log: m.log, rulesVersion: m.rulesVersion, lords: m.lords || 0, undos: m.undos || 0, gameMode: 'online' });
    } else if (m.type === 'answer') net.link && net.link.receive(m);
    else if (m.type === 'error') { if (G) toast(m.message); else lobby('Joining your friend', [status(m.message, 'lobby-error')]); }
    else if (m.type === 'emote') { if (G) showEmote(readEmote(m), other(human)); }
    else if (m.type === 'watchers') { net.watchers = Math.max(0, m.n | 0); queueRender(); }
    else if (G) net.talk?.receive(m, other(human));
  });
  c.onClose(() => lost(c));
  const saved = loadKey(ONLINE);
  const mine = G ? { log: G.fullLog(), undos: net.undos } : saved && saved.code === code && saved.role === 'guest' ? { log: saved.log, undos: saved.undos || 0 } : { log: null };
  c.send({ type: 'hello', v: NET_VERSION, ...mine });
  if (G) queueRender();
}

// Spectator: connect to the host and follow the game. Nothing is saved, and nothing here can change it.
async function watchJoin(code, first = true) {
  Object.assign(net, { role: 'spectator', code });
  if (first) lobby('Watching a game', [status('Connecting…')]);
  let c;
  const failed = text => { const retry = el('button', 'opt primary', 'Try again'); retry.onclick = () => watchJoin(code, true); lobby('Watching a game', [status(text, 'lobby-error'), retry]); };
  try { c = await joinGame(code); }
  catch (e) { if (first && !G) failed('Can’t find that game. The player who set it up needs to have it open.'); else setTimeout(() => watchJoin(code, false), 4000); return; }
  net.conn = c; net.connected = true; net.heard = Date.now();
  c.onMessage(m => {
    if (!m || typeof m !== 'object' || c !== net.conn) return;
    net.heard = Date.now();
    if (m.type === 'watch-start') start({ side: null, seed: m.seed, log: m.log, rulesVersion: m.rulesVersion, lords: m.lords || 0, undos: m.undos || 0, gameMode: 'spectate' });
    else if (m.type === 'answer') { if (G) net.link.receive(m); }
    else if (m.type === 'watch-wait') { if (!G) lobby('Watching a game', [status('Waiting for both players to arrive. The game shows up here when it begins.')]); }
    else if (m.type === 'emote') { if (G && (m.side === 'FP' || m.side === 'SH')) showEmote(readEmote(m), m.side); }
    else if (m.type === 'error') { net.conn = null; net.connected = false; if (G) toast(m.message); else failed(m.message); c.close(); }
  });
  c.onClose(() => lost(c));
  c.send({ type: 'watch', v: NET_VERSION });
  if (G) queueRender();
}

function joinSetup() {
  const row = el('div', 'join-row');
  const inp = el('input'); inp.placeholder = 'game code'; inp.autocapitalize = 'off'; inp.autocomplete = 'off'; inp.spellcheck = false;
  const go = el('button', 'opt primary', 'Join');
  const look = el('button', 'opt', '👀 Just watch');
  const withCode = fn => () => { const v = inp.value.trim().toLowerCase().replace(/^.*(join|watch)=/, '').replace(/[^a-z0-9]/g, ''); if (v.length >= 4) fn(v); else inp.focus(); };
  const doJoin = withCode(v => guestJoin(v));
  go.onclick = doJoin; look.onclick = withCode(v => watchJoin(v)); inp.onkeydown = e => { if (e.key === 'Enter') doJoin(); };
  row.appendChild(inp); row.appendChild(go); row.appendChild(look);
  lobby('Join or watch a friend’s game', [el('p', 'hint', 'Easiest: open the link your friend sent, or scan their QR code with your camera. Or type the code here.'), row]);
  setTimeout(() => inp.focus(), 50);
}

// ---------------- home ----------------
function home() {
  const s = loadKey(SAVE), o = loadKey(ONLINE);
  if (o) {
    const b = el('button', '', `Continue your online game — ${SIDENAME[o.human]}${o.turn ? `, turn ${o.turn}` : ''}`);
    b.onclick = () => o.role === 'host' ? hostOpen({ code: o.code, side: o.human, seed: o.seed, log: o.log, undos: o.undos || 0, rulesVersion: o.rulesVersion ?? 1, lords: o.lords || 0, fresh: false }) : guestJoin(o.code);
    $('#resume-box').appendChild(b);
  }
  if (s) {
    const b = el('button', '', s.mode === 'hotseat' ? `Continue pass and play — turn ${s.turn || 1}` : `Continue your game — ${SIDENAME[s.human]}, ${LEVELS[levelKey(s.level)].name}, turn ${s.turn || 1}`);
    b.onclick = () => start({ side: s.human, seed: s.seed, log: s.log, rulesVersion: s.rulesVersion ?? 1, lords: s.lords || 0, gameMode: s.mode === 'hotseat' ? 'hotseat' : 'ai', learn: s.learn, difficulty: s.level ?? 'hard' });
    $('#resume-box').appendChild(b);
  }
  const showLevel = () => {
    for (const b of $('#level-pick').children) b.setAttribute('aria-pressed', b.dataset.level === level);
    $('#level-desc').textContent = LEVELS[level].desc;
  };
  for (const [k, l] of Object.entries(LEVELS)) {
    const b = el('button', '', l.name); b.type = 'button'; b.dataset.level = k;
    b.onclick = () => { level = k; try { localStorage.setItem(LEVEL, k); } catch (e) { /* storage unavailable */ } showLevel(); };
    $('#level-pick').appendChild(b);
  }
  showLevel();
  const showLords = () => $('#lords-toggle').setAttribute('aria-checked', lordsOn);
  $('#lords-toggle').onclick = () => { lordsOn = !lordsOn; try { localStorage.setItem(LORDS_KEY, lordsOn ? 'on' : 'off'); } catch (e) { /* storage unavailable */ } showLords(); };
  showLords();
  const fresh = () => !s || confirm('Start a new game? Your saved game will be replaced.');
  document.querySelectorAll('#home .side-card').forEach(b => b.onclick = () => { if (fresh()) start({ side: b.dataset.side, seed: (Math.random() * 2 ** 31) | 0, lords: newLords() }); });
  document.querySelectorAll('#home [data-learn]').forEach(b => b.onclick = () => { if (fresh()) start({ side: b.dataset.learn, seed: (Math.random() * 2 ** 31) | 0, learn: {} }); });
  $('#learn-prev').onclick = () => changeGuide(-1);
  $('#learn-next').onclick = () => changeGuide(1);
  $('#learn-dismiss').onclick = () => {
    if (!guide?.key) return;
    guide.dismissed.add(guide.key);
    save(); renderGuide();
  };
  $('#learn-end').onclick = () => {
    guide = null;
    if (pending?.q.kind === 'action') renderOptions(null);
    save(); renderGuide();
  };
  $('#watch').onclick = () => start({ side: 'FP', seed: (Math.random() * 2 ** 31) | 0, lords: newLords(), gameMode: 'watch' });
  $('#btn-hotseat').onclick = () => { if (fresh()) start({ side: 'FP', seed: (Math.random() * 2 ** 31) | 0, lords: newLords(), gameMode: 'hotseat' }); };
  $('#btn-host').onclick = hostSetup;
  $('#btn-join').onclick = joinSetup;
  $('#menu-btn').onclick = showMenu; $('#log-btn').onclick = showLog;
  $('#drawer-close').onclick = () => $('#drawer').classList.add('hidden');
  $('#drawer').onclick = e => { if (e.target.id === 'drawer') $('#drawer').classList.add('hidden'); };
  window.addEventListener('resize', () => queueRender());
  const j = joinCodeFromUrl(), w = joinCodeFromUrl('watch');
  if (j) guestJoin(j); else if (w) watchJoin(w);
}
setupEmotes();
home();

setupPanZoom($('#map'));
// Pop-ups (turn banner, Hunt, battle) sit over the map, so they never cover the choices.
$('#board').appendChild($('#battlefx'));
