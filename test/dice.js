// The Action roll on screen: every throw stays in the tray, ends flat and apart, and sorts into place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { throwDice, arrange, rotate, NORMALS, topSide } from '../js/dice.js';

const trays = [[390, 420], [390, 300], [820, 700], [500, 270]];
test('Dice stay in the tray, come to rest on one side and never on top of each other', () => {
  for (const [w, h] of trays) for (let n = 0; n < 60; n++) {
    const size = Math.max(26, Math.min(68, Math.sqrt(w * h / (16 * 6.4))));
    const dice = Array.from({ length: 16 }, (_, i) => ({ x: 30 + (i % 8) * (w - 60) / 7, y: i < 8 ? h * 0.24 : h * 0.66, q: [0.5, 0.5, -0.5, 0.5], mine: i > 7 }));
    const { frames, top } = throwDice(dice, { w, h, size, touch: { x: Math.random() * w, y: Math.random() * h } });
    assert.ok(frames.length > 30 && frames.length < 170, `${frames.length} frames`);
    for (const f of frames) for (const d of f) assert.ok(d.x >= 0 && d.x <= w && d.y >= 0 && d.y <= h && Number.isFinite(d.q[0]));
    const end = frames[frames.length - 1];
    end.forEach((d, i) => {
      assert.equal(topSide(d.q), top[i]);
      assert.ok(rotate(d.q, NORMALS[top[i]])[2] > 0.9999 && d.z < size * 0.1);
      for (const o of end.slice(i + 1)) assert.ok(Math.hypot(d.x - o.x, d.y - o.y) > size * 1.1, 'overlap');
    });
  }
});
test('Sorted groups fit their half of the tray', () => {
  for (const [w, h] of trays) for (const counts of [[1, 2, 1, 1, 1], [2, 1, 2, 2, 2, 1], [10], [1]]) {
    const top = 34, half = (h - 68) / 2, { size, groups } = arrange(counts, { w, top, h: half, size: 41 });
    groups.forEach((g, i) => {
      assert.equal(g.slots.length, counts[i]);
      for (const s of g.slots) assert.ok(s.x >= size / 2 && s.x <= w - size / 2 && s.y >= top + size / 2 - 1 && g.y <= top + half + 1, JSON.stringify({ w, h, counts, size, s }));
    });
  }
});
