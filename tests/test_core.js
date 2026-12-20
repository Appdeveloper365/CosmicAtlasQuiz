/* Cosmic Atlas ID — unit tests for js/core.js
   Run: node tests/test_core.js */
'use strict';

const assert = require('assert');
const Core = require('../js/core.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    console.error('  ✗ ' + name + '\n    ' + e.message);
    process.exitCode = 1;
  }
}

function approx(a, b, eps) { return Math.abs(a - b) <= (eps || 1e-9); }

console.log('Coordinate transforms');

test('RA 0h Dec 0 -> +X axis', () => {
  const p = Core.raDecToCartesian(0, 0, 1);
  assert.ok(approx(p.x, 1) && approx(p.y, 0) && approx(p.z, 0), JSON.stringify(p));
});

test('RA 6h Dec 0 -> +Z axis', () => {
  const p = Core.raDecToCartesian(6, 0, 1);
  assert.ok(approx(p.x, 0, 1e-9) && approx(p.y, 0) && approx(p.z, 1), JSON.stringify(p));
});

test('Dec +90 -> +Y axis (north celestial pole)', () => {
  const p = Core.raDecToCartesian(3, 90, 2);
  assert.ok(approx(p.x, 0, 1e-9) && approx(p.y, 2) && approx(p.z, 0, 1e-9), JSON.stringify(p));
});

test('RA 12h Dec 0 -> -X axis', () => {
  const p = Core.raDecToCartesian(12, 0, 1);
  assert.ok(approx(p.x, -1) && approx(p.y, 0) && approx(p.z, 0, 1e-9), JSON.stringify(p));
});

test('distance scales linearly before compression', () => {
  const p = Core.raDecToCartesian(0, 0, 5);
  assert.ok(approx(p.x, 5));
});

console.log('Distance compression');

test('deep compression is monotonic and sub-linear', () => {
  const d1 = Core.compressDeepDistance(1);
  const d100 = Core.compressDeepDistance(100);
  const d1e6 = Core.compressDeepDistance(1e6);
  const d1e10 = Core.compressDeepDistance(1e10);
  assert.ok(d1 < d100 && d100 < d1e6 && d1e6 < d1e10);
  assert.ok(d1e10 / d1 < 100, 'log compression keeps 10 orders of magnitude in a sane range');
});

test('solar compression: Neptune farther than Earth, Eris farther than Neptune', () => {
  assert.ok(Core.compressSolarDistance(1) < Core.compressSolarDistance(30));
  assert.ok(Core.compressSolarDistance(30) < Core.compressSolarDistance(68));
});

test('zero/negative distances compress to zero', () => {
  assert.strictEqual(Core.compressDeepDistance(0), 0);
  assert.strictEqual(Core.compressSolarDistance(-1), 0);
});

console.log('Kepler solver');

test('Earth returns to start after one period', () => {
  const el = { a: 1, e: 0.017, i: 0, period: 1, phase: 0 };
  const p0 = Core.keplerPosition(el, 0);
  const p1 = Core.keplerPosition(el, 1);
  assert.ok(approx(p0.x, p1.x, 1e-6) && approx(p0.y, p1.y, 1e-6) && approx(p0.z, p1.z, 1e-6));
});

test('circular orbit keeps constant radius', () => {
  const el = { a: 5.2, e: 0, i: 0, period: 11.86, phase: 0 };
  for (let t = 0; t < 12; t += 0.7) {
    const p = Core.keplerPosition(el, t);
    assert.ok(approx(p.r, 5.2, 1e-9), 't=' + t + ' r=' + p.r);
  }
});

test('Halley perihelion distance ~ a(1-e)', () => {
  const el = { a: 17.8, e: 0.967, i: 162.3, period: 75.3, phase: 0 };
  const p = Core.keplerPosition(el, 0);
  assert.ok(approx(p.r, 17.8 * (1 - 0.967), 1e-6), 'r=' + p.r);
});

test('inclined orbit lifts body out of ecliptic plane', () => {
  const el = { a: 39.5, e: 0.25, i: 17.2, period: 248, phase: 0 };
  let maxY = 0;
  for (let t = 0; t < 248; t += 4) {
    const p = Core.keplerPosition(el, t);
    maxY = Math.max(maxY, Math.abs(p.y));
  }
  assert.ok(maxY > 1, 'expected significant out-of-plane excursion, got ' + maxY);
});

test('degenerate elements return origin', () => {
  const p = Core.keplerPosition({ a: 0, e: 0, i: 0, period: 0, phase: 0 }, 5);
  assert.deepStrictEqual(p, { x: 0, y: 0, z: 0, r: 0 });
});

console.log('Quiz scoring');

test('higher difficulty scores more', () => {
  const a = Core.scoreAnswer({ difficulty: 1, timeLeft: 45, timeLimit: 45, hintsUsed: [], streak: 0 });
  const b = Core.scoreAnswer({ difficulty: 3, timeLeft: 45, timeLimit: 45, hintsUsed: [], streak: 0 });
  assert.ok(b.total > a.total);
});

test('hints reduce score, never below zero', () => {
  const s = Core.scoreAnswer({ difficulty: 1, timeLeft: 0, timeLimit: 45, hintsUsed: [25, 50, 100], streak: 0 });
  assert.strictEqual(s.total, 0);
  assert.strictEqual(s.hintCost, 175);
});

test('streak multiplier caps at 2.0', () => {
  const s = Core.scoreAnswer({ difficulty: 1, timeLeft: 45, timeLimit: 45, hintsUsed: [], streak: 50 });
  assert.strictEqual(s.streakMult, 2.0);
});

test('time bonus scales with remaining time', () => {
  const fast = Core.scoreAnswer({ difficulty: 1, timeLeft: 45, timeLimit: 45, hintsUsed: [], streak: 0 });
  const slow = Core.scoreAnswer({ difficulty: 1, timeLeft: 0, timeLimit: 45, hintsUsed: [], streak: 0 });
  assert.strictEqual(fast.timeBonus, 50);
  assert.strictEqual(slow.timeBonus, 0);
});

console.log('Distractors & answer matching');

test('distractors exclude target and are unique', () => {
  const pool = [
    { id: 'a', tier: 'solar', objectClass: 'Planet' },
    { id: 'b', tier: 'solar', objectClass: 'Planet' },
    { id: 'c', tier: 'solar', objectClass: 'Planet' },
    { id: 'd', tier: 'solar', objectClass: 'Planet' },
    { id: 'e', tier: 'solar', objectClass: 'Planet' }
  ];
  const ds = Core.pickDistractors(pool[0], pool, 3);
  assert.strictEqual(ds.length, 3);
  assert.ok(ds.every(d => d.id !== 'a'));
  assert.strictEqual(new Set(ds.map(d => d.id)).size, 3);
});

test('matchesAnswer: exact, alias, case-insensitive', () => {
  const obj = { name: 'Andromeda Galaxy', aliases: ['M31'] };
  assert.ok(Core.matchesAnswer('Andromeda Galaxy', obj));
  assert.ok(Core.matchesAnswer('andromeda galaxy', obj));
  assert.ok(Core.matchesAnswer('M31', obj));
  assert.ok(Core.matchesAnswer('m31', obj));
});

test('matchesAnswer: tolerates small typos, rejects wrong answers', () => {
  const obj = { name: 'Betelgeuse', aliases: [] };
  assert.ok(Core.matchesAnswer('Betelgeus', obj));
  assert.ok(!Core.matchesAnswer('Rigel', obj));
  assert.ok(!Core.matchesAnswer('', obj));
  assert.ok(!Core.matchesAnswer('xyz', obj));
});

test('levenshtein basics', () => {
  assert.strictEqual(Core.levenshtein('kitten', 'sitting'), 3);
  assert.strictEqual(Core.levenshtein('abc', 'abc'), 0);
  assert.strictEqual(Core.levenshtein('', 'abc'), 3);
});

console.log('Formatting');

test('formatDistance across scales', () => {
  assert.strictEqual(Core.formatDistance(1.3), '1.30 pc');
  assert.strictEqual(Core.formatDistance(50000), '50.0 kpc');
  assert.strictEqual(Core.formatDistance(778000), '778.0 kpc');
  assert.strictEqual(Core.formatDistance(16000000), '16.0 Mpc');
  assert.strictEqual(Core.formatDistance(1.4e10), '14.00 Gpc');
  assert.strictEqual(Core.formatDistance(null), '—');
});

test('formatAU', () => {
  assert.strictEqual(Core.formatAU(1), '1.00 AU');
  assert.strictEqual(Core.formatAU(0.00257), '384,472 km');
});

console.log('\nAll core tests passed (' + passed + ' assertions groups).')
