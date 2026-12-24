// The Action roll you can touch: 3D dice wait on a tray, scatter from your finger, bounce to a stop,
// sort themselves by symbol, then fly to where they are used. The engine has already rolled the results;
// each throw is worked out in advance, and its die is painted so the rolled face ends on top.

// ---------- rotations (quaternions [x, y, z, w]) ----------
const mul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1], a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3], a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]];
const norm = q => { const l = Math.hypot(...q) || 1; return q.map(v => v / l); };
const turn = (x, y, z, angle) => { const l = Math.hypot(x, y, z); if (l < 1e-9) return [0, 0, 0, 1]; const s = Math.sin(angle / 2) / l; return [x * s, y * s, z * s, Math.cos(angle / 2)]; };
function slerp(a, b, t) {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (d < 0) { b = b.map(v => -v); d = -d; }
  if (d > 0.9995) return norm(a.map((v, i) => v + (b[i] - v) * t));
  const o = Math.acos(d), s = Math.sin(o), x = Math.sin((1 - t) * o) / s, y = Math.sin(t * o) / s;
  return a.map((v, i) => v * x + b[i] * y);
}
export function rotate(q, v) { const [x, y, z] = mul(mul(q, [...v, 0]), [-q[0], -q[1], -q[2], q[3]]); return [x, y, z]; }
const matrix = ([x, y, z, w]) => `matrix3d(${[
  1 - 2 * (y * y + z * z), 2 * (x * y + z * w), 2 * (x * z - y * w), 0,
  2 * (x * y - z * w), 1 - 2 * (x * x + z * z), 2 * (y * z + x * w), 0,
  2 * (x * z + y * w), 2 * (y * z - x * w), 1 - 2 * (x * x + y * y), 0, 0, 0, 0, 1].map(v => v.toFixed(5)).join()})`;
const Q = Math.PI / 2;
// How each side of the cube is turned from facing you.
const SIDES = [turn(0, 1, 0, 0), turn(0, 1, 0, Q), turn(0, 1, 0, 2 * Q), turn(0, 1, 0, -Q), turn(1, 0, 0, Q), turn(1, 0, 0, -Q)];
export const NORMALS = SIDES.map(q => rotate(q, [0, 0, 1]));
/** The rotation that shows side k flat and upright. */
const upright = k => { const q = SIDES[k]; return [-q[0], -q[1], -q[2], q[3]]; };
export const topSide = q => { const z = NORMALS.map(n => rotate(q, n)[2]); return z.indexOf(Math.max(...z)); };

// ---------- the throw ----------
const STEP = 1 / 60, SUB = 3, LONGEST = 2.6;
/** Works out a whole throw. dice: [{ x, y, q, mine }]. Your dice scatter from `touch`; the others are thrown in from the top.
 *  Returns { frames, top }: frames[f][i] = { x, y, z, q }, and top[i] = the side of die i that ends up facing you. */
export function throwDice(dice, { w, h, size, touch, random = Math.random }) {
  const r = size * 0.68, spread = a => (random() - 0.5) * a, pace = Math.sqrt(w * h) * 2.6;
  const D = dice.map(d => {
    let a = d.mine ? Math.atan2(d.y - touch.y, d.x - touch.x) + spread(1) : Q + spread(2.4);
    if (d.mine && Math.hypot(d.y - touch.y, d.x - touch.x) < 4) a = random() * 4 * Q;
    const v = pace * (0.75 + random() * 0.6);
    return { x: d.x, y: d.y, z: 0, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: size * (7 + random() * 5), q: d.q, spin: spread(9) };
  });
  const frames = [D.map(d => ({ x: d.x, y: d.y, z: 0, q: d.q }))], dt = STEP / SUB, gravity = size * 34;
  for (let t = 0, still = false; t < LONGEST && !still; t += STEP) {
    for (let k = 0; k < SUB; k++) {
      for (const d of D) {
        d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.vz -= gravity * dt;
        if (d.z < 0) { d.z = 0; d.vz = d.vz < -size * 1.5 ? -d.vz * 0.5 : 0; }
        const drag = Math.exp(-(d.z > 0 ? 0.7 : 2.4) * dt), v = Math.hypot(d.vx, d.vy), keep = v ? Math.max(0, v * drag - (d.z > 0 ? 0 : 130 * dt)) / v : 0;
        d.vx *= keep; d.vy *= keep; d.spin *= drag;
      }
      collide(D, r);
      for (const d of D) { // the walls of the tray
        if (d.x < r) { d.x = r; d.vx = Math.abs(d.vx) * 0.78; } else if (d.x > w - r) { d.x = w - r; d.vx = -Math.abs(d.vx) * 0.78; }
        if (d.y < r) { d.y = r; d.vy = Math.abs(d.vy) * 0.78; } else if (d.y > h - r) { d.y = h - r; d.vy = -Math.abs(d.vy) * 0.78; }
        const v = Math.hypot(d.vx, d.vy);
        d.q = norm(mul(turn(0, 0, 1, d.spin * dt), mul(turn(-d.vy, d.vx, 0, v / size * 0.75 * dt), d.q)));
      }
    }
    still = D.every(d => !d.z && Math.hypot(d.vx, d.vy) < 1);
    frames.push(D.map(d => ({ x: d.x, y: d.y, z: d.z, q: d.q })));
  }
  // Each die tips onto its nearest side as it slows down.
  const top = D.map(d => topSide(d.q)), n = frames.length - 1;
  D.forEach((d, i) => {
    const v = rotate(d.q, NORMALS[top[i]]), fix = turn(v[1], -v[0], 0, Math.acos(Math.min(1, v[2])));
    let rest = n; // the frame from which it no longer moves
    while (rest > 1 && Math.hypot(frames[rest - 1][i].x - d.x, frames[rest - 1][i].y - d.y) < 0.5 && !frames[rest - 1][i].z) rest--;
    const from = rest * 0.45;
    for (let f = 0; f <= n; f++) if (f > from) frames[f][i].q = mul(slerp([0, 0, 0, 1], fix, ease(Math.min(1, (f - from) / (rest - from)))), frames[f][i].q);
  });
  return { frames, top };
}
function collide(D, r) {
  for (let i = 0; i < D.length; i++) for (let j = i + 1; j < D.length; j++) {
    const a = D[i], b = D[j]; let x = b.x - a.x, y = b.y - a.y, d = Math.hypot(x, y);
    if (d >= 2 * r) continue;
    if (d < 0.01) { x = 1; y = 0; d = 1; }
    x /= d; y /= d;
    const push = (2 * r - d) / 2; a.x -= x * push; a.y -= y * push; b.x += x * push; b.y += y * push;
    const hit = (a.vx - b.vx) * x + (a.vy - b.vy) * y;
    if (hit > 0) { const p = hit * 0.92; a.vx -= x * p; a.vy -= y * p; b.vx += x * p; b.vy += y * p; a.spin += hit / 90; b.spin -= hit / 90; }
  }
}
const ease = t => (t < 0.5 ? 2 * t * t : 1 - (2 - 2 * t) ** 2 / 2);

// ---------- sorting ----------
/** Rows of same-symbol groups, centred in the box. counts: [n, ...]. Returns { size, groups: [{ x, y, slots: [{ x, y }] }] }; (x, y) of a group is its caption. */
export function arrange(counts, { w, top, h, size }) {
  for (let s = size; ; s -= 2) {
    const gap = s * 0.14, between = s * 0.55, line = s + 24, rows = [];
    for (const [g, n] of counts.entries()) {
      const width = Math.max(n * s + (n - 1) * gap, 62), last = rows[rows.length - 1];
      if (last && last.width + between + width <= w - 16) { last.width += between + width; last.list.push({ g, n, width }); }
      else rows.push({ width, list: [{ g, n, width }] });
    }
    if (s > 20 && (rows.length * line > h || rows.some(r => r.width > w - 8))) continue;
    const groups = [];
    rows.forEach((row, i) => {
      let x = (w - row.width) / 2; const y = top + (h - rows.length * line) / 2 + i * line + s / 2;
      for (const { g, n, width } of row.list) {
        const left = x + (width - (n * s + (n - 1) * gap)) / 2 + s / 2;
        groups[g] = { x: x + width / 2, y: y + s / 2 + 12, slots: Array.from({ length: n }, (_, k) => ({ x: left + k * (s + gap), y })) };
        x += width + between;
      }
    });
    return { size: s, groups };
  }
}

// ---------- the tray on screen ----------
const make = (cls, parent, text) => { const e = document.createElement('div'); e.className = cls; if (text) e.textContent = text; parent?.appendChild(e); return e; };
export class DiceRoll {
  /** board: element the tray covers. layer: full-screen element the dice live in. dice: [{ key, side, face, mine }] in sorted order;
   *  a die with its own six results also has { special: its name, faces }, and is captioned with name(special).
   *  paint(side, face): the picture on one side of a die. faces: { FP, SH } six faces each. name(face): its caption.
   *  target(die): { x, y, size, fade } on screen, asked when the dice leave the tray. landed(die): it got there. */
  constructor(o) {
    Object.assign(this, o); this.landed = new Set(); this.state = 'waiting';
    this.done = new Promise(res => { this.resolve = res; });
    this.tray = make('roll-tray', this.board);
    this.tray.setAttribute('role', 'button'); this.tray.tabIndex = 0; this.tray.setAttribute('aria-label', 'Roll the dice');
    make('roll-title', this.tray, this.title);
    this.call = make('roll-call', this.tray, this.auto ? '' : 'Tap the dice to roll');
    this.note = make('roll-note', this.tray, this.before);
    this.field = make('roll-field', this.layer);
    this.items = this.dice.map((d, i) => {
      const e = make(`roll-die ${d.side.toLowerCase()}`, this.field), shade = make('roll-shade', e), cube = make('roll-cube', e);
      const sides = SIDES.map((_, k) => make(`roll-side s${k}`, cube));
      return { ...d, i, e, shade, cube, sides, q: norm([Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]) };
    });
    this.items.forEach(it => this.dress(it, Math.floor(Math.random() * 6), null));
    this.tray.addEventListener('pointerdown', ev => { ev.preventDefault(); this.roll({ x: ev.clientX, y: ev.clientY }); });
    this.tray.addEventListener('keydown', ev => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); this.roll(); } });
    this.resize = () => { if (this.state === 'waiting') this.place(); };
    addEventListener('resize', this.resize);
    this.place(); this.loop();
    if (this.auto) this.timer = setTimeout(() => this.roll(), 500);
  }
  /** Paint the die so side k shows `face` (or anything, before the roll). */
  dress(it, k, face) {
    const list = [...(it.faces || this.faces[it.side])];
    if (face) { const j = list.indexOf(face);[list[k], list[j]] = [list[j], list[k]]; }
    it.sides.forEach((s, n) => s.replaceChildren(this.paint(it.side, list[n], it.special)));
  }
  /** Where the dice wait: the other side's in a row near the top, yours in the middle under the call to roll. */
  place() {
    const b = this.board.getBoundingClientRect();
    this.box = { x: b.left, y: b.top, w: b.width, h: b.height };
    this.size = Math.max(26, Math.min(68, Math.sqrt(b.width * b.height / (this.items.length * 6.4))));
    for (const it of this.items) for (const e of [it.cube, it.shade]) e.style.setProperty('--s', `${this.size}px`);
    const step = this.size * 1.5, edge = {}; // where each side's rows end, to fit the call between them
    for (const mine of [true, false]) {
      const l = this.items.filter(it => it.mine === mine);
      const per = Math.max(1, Math.min(l.length, Math.floor((b.width - 12) / step))), half = Math.ceil(l.length / per) * step / 2;
      const middle = mine ? Math.min(b.height * 0.66, b.height - 34 - half) : Math.max(b.height * 0.24, 34 + half);
      l.forEach((it, i) => {
        const row = Math.floor(i / per), n = Math.min(per, l.length - row * per);
        it.x = b.width / 2 + (i % per - (n - 1) / 2) * step;
        it.y = middle - half + (row + 0.5) * step;
      });
      edge[mine] = mine ? middle - half : middle + half;
    }
    this.call.style.top = `${(edge.true + edge.false) / 2}px`;
  }
  roll(point) {
    if (this.state !== 'waiting') return;
    this.place(); this.state = 'rolling'; this.began = null;
    this.tray.classList.add('rolling'); this.call.textContent = ''; this.note.textContent = '';
    const mine = this.items.filter(it => it.mine), { x, y, w, h } = this.box;
    const touch = point ? { x: point.x - x, y: point.y - y } : { x: mine.reduce((s, d) => s + d.x, 0) / mine.length, y: mine[0].y + 20 };
    this.throw = throwDice(this.items.map(it => ({ x: it.x, y: it.y, q: it.held || it.q, mine: it.mine })), { w, h, size: this.size, touch });
    this.items.forEach((it, i) => { this.dress(it, this.throw.top[i], it.face); it.up = upright(this.throw.top[i]); });
    this.onroll?.();
  }
  sort() {
    this.state = 'sorting'; this.began = null;
    const { w, h } = this.box, last = this.throw.frames[this.throw.frames.length - 1], captions = [];
    const head = 34, foot = 34, half = (h - head - foot) / 2;
    [false, true].forEach((mine, part) => {
      const l = this.items.filter(it => it.mine === mine), kind = it => it.special || it.face, kinds = [...new Set(l.map(kind))]; if (!l.length) return;
      const plan = arrange(kinds.map(f => l.filter(it => kind(it) === f).length), { w, top: head + part * half, h: half, size: this.size });
      kinds.forEach((f, g) => {
        l.filter(it => kind(it) === f).forEach((it, k) => { it.slot = { ...plan.groups[g].slots[k], size: plan.size }; });
        const c = make(`roll-cap ${l[0].side.toLowerCase()}`, this.tray, this.name(f)); c.style.left = `${plan.groups[g].x}px`; c.style.top = `${plan.groups[g].y}px`; captions.push(c);
      });
    });
    this.captions = captions;
    this.items.forEach((it, i) => { it.from = last[i]; });
    this.note.textContent = this.after;
  }
  fly() {
    this.state = 'flying'; this.began = null; this.tray.classList.add('leaving');
    for (const it of this.items) it.goal = this.target(it);
  }
  draw(it, x, y, size, q, lift = 0) {
    const s = this.size, k = size / s;
    if (this.state !== 'flying') { // however high it bounces, a die is never drawn outside the tray (or under the notch)
      const room = s * 0.8 * 700 / (700 - Math.min(lift, 300)), { w, h } = this.box, within = (v, max) => Math.max(room, Math.min(max - room, v));
      if (lift) { x = within(x, w); y = within(y - lift * 0.35, h) + lift * 0.35; }
    }
    it.e.style.transform = `translate3d(${(x + this.box.x).toFixed(2)}px, ${(y + this.box.y).toFixed(2)}px, 0) scale(${k.toFixed(4)})`;
    it.cube.style.transform = `translate3d(0, ${(-lift * 0.35).toFixed(2)}px, ${(lift - s / 2).toFixed(2)}px) ${matrix(q)}`;
    it.shade.style.transform = `translate(${(lift * 0.25).toFixed(1)}px, ${(3 + lift * 0.3).toFixed(1)}px) scale(${(1 + lift / s * 0.25).toFixed(3)})`;
    it.shade.style.opacity = Math.max(0.12, 0.55 - lift / s * 0.2).toFixed(2);
  }
  frame(now) {
    this.began ??= now;
    const t = now - this.began;
    if (this.state === 'waiting') {
      for (const it of this.items) { // turning gently, as if held in the hand
        const a = t / 1000 + it.i * 1.7;
        it.held = mul(turn(Math.sin(it.i), Math.cos(it.i * 2), 0.4, t / 1500), it.q);
        this.draw(it, it.x + Math.sin(a * 1.3) * 2, it.y + Math.cos(a * 1.7) * 3, this.size, it.held, 4);
      }
    } else if (this.state === 'rolling') {
      const f = Math.min(this.throw.frames.length - 1, t / 1000 / STEP), a = Math.floor(f), b = Math.min(this.throw.frames.length - 1, a + 1), u = f - a;
      this.items.forEach((it, i) => {
        const p = this.throw.frames[a][i], n = this.throw.frames[b][i];
        this.draw(it, p.x + (n.x - p.x) * u, p.y + (n.y - p.y) * u, this.size, slerp(p.q, n.q, u), p.z + (n.z - p.z) * u);
      });
      if (t > this.throw.frames.length * STEP * 1000 + 350) this.sort(); // a moment to see how they fell
    } else if (this.state === 'sorting') {
      const slide = 620, gap = 45; let end = 0;
      for (const it of this.items) {
        const u = ease(Math.max(0, Math.min(1, (t - it.i * gap) / slide))); end = it.i * gap + slide;
        this.draw(it, it.from.x + (it.slot.x - it.from.x) * u, it.from.y + (it.slot.y - it.from.y) * u, this.size + (it.slot.size - this.size) * u, slerp(it.from.q, it.up, u), Math.sin(u * Math.PI) * this.size * 0.7);
        it.e.style.zIndex = u > 0 && u < 1 ? 2 : 1;
      }
      if (t > end) for (const c of this.captions) c.classList.add('on');
      if (t > end + 1000) this.fly();
    } else if (this.state === 'flying') {
      const time = 620, gap = 35; let left = 0;
      for (const it of this.items) {
        const raw = (t - it.i * gap) / time, u = ease(Math.max(0, Math.min(1, raw)));
        if (raw < 1) left++;
        else if (!this.landed.has(it.key)) { this.landed.add(it.key); it.e.remove(); this.arrived(it); continue; }
        const gx = it.goal.x - this.box.x, gy = it.goal.y - this.box.y;
        this.draw(it, it.slot.x + (gx - it.slot.x) * u, it.slot.y + (gy - it.slot.y) * u - Math.sin(u * Math.PI) * 26, it.slot.size + (it.goal.size - it.slot.size) * u, it.up, Math.sin(u * Math.PI) * this.size * 0.5);
        it.e.style.opacity = it.goal.fade ? 1 - u : 1; it.e.style.zIndex = 1;
      }
      if (!left) this.finish();
    }
  }
  loop() { this.raf = requestAnimationFrame(now => { if (this.state === 'over') return; this.frame(now); if (this.state !== 'over') this.loop(); }); }
  close() {
    if (this.state === 'over') return false;
    this.state = 'over'; cancelAnimationFrame(this.raf); clearTimeout(this.timer); removeEventListener('resize', this.resize);
    this.tray.remove(); this.field.remove(); return true;
  }
  /** Jump to the end: everything is in place and the turn goes on. */
  finish() { if (this.close()) this.resolve(); }
}
