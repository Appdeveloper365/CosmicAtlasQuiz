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

console.log('Dynamic Question Generator');

// Minimal pool for testing
var testPool = [
  { id: 'sun', name: 'Sun', aliases: [], tier: 'solar', objectClass: 'G-type main-sequence star',
    parentId: null, orbit: { a: 0, e: 0, i: 0, period: 0, phase: 0 },
    visualTag: 'catalogue', visual: { kind: 'planet', texture: 'sun', radius: 6 },
    difficulty: 1, clues: ['c1', 'c2', 'c3'], lore: 'L1' },
  { id: 'earth', name: 'Earth', aliases: ['Terra'], tier: 'solar', objectClass: 'Terrestrial planet',
    parentId: 'sun', orbit: { a: 1.0, e: 0.017, i: 0, period: 1.0, phase: 0 },
    visualTag: 'catalogue', visual: { kind: 'planet', texture: 'earth', radius: 1.5 },
    difficulty: 1, clues: ['e1', 'e2', 'e3'], lore: 'L2' },
  { id: 'mars', name: 'Mars', aliases: [], tier: 'solar', objectClass: 'Terrestrial planet',
    parentId: 'sun', orbit: { a: 1.524, e: 0.093, i: 1.9, period: 1.881, phase: 4.2 },
    visualTag: 'catalogue', visual: { kind: 'planet', texture: 'mars', radius: 1.1 },
    difficulty: 1, clues: ['m1', 'm2', 'm3'], lore: 'L3' },
  { id: 'jupiter', name: 'Jupiter', aliases: [], tier: 'solar', objectClass: 'Gas giant',
    parentId: 'sun', orbit: { a: 5.203, e: 0.049, i: 1.3, period: 11.86, phase: 1.1 },
    visualTag: 'catalogue', visual: { kind: 'planet', texture: 'jupiter', radius: 4.5 },
    difficulty: 1, clues: ['j1', 'j2', 'j3'], lore: 'L4' },
  { id: 'andromeda', name: 'Andromeda Galaxy', aliases: ['M31'], tier: 'localgroup',
    objectClass: 'Spiral galaxy', parentId: null,
    coords: { ra: 0.7, dec: 41.3, distPc: 780000 },
    visualTag: 'catalogue', visual: { kind: 'galaxy', palette: ['#fff','#aaf'], size: 30 },
    difficulty: 2, clues: ['a1', 'a2', 'a3'], lore: 'L5' }
];
var testById = {};
testPool.forEach(function (o) { testById[o.id] = o; });
var testTiers = { solar: 'Solar System', localgroup: 'Local Group', milkyway: 'Milky Way', neighborhood: 'Neighborhood', cosmicweb: 'Cosmic Web' };

test('generateQuestion returns valid structure', () => {
  for (var i = 0; i < 50; i++) {
    var q = Core.generateQuestion(testPool[1], testPool, testById, testTiers);
    assert.ok(q, 'question is null');
    assert.ok(q.question && typeof q.question === 'string', 'missing question text');
    assert.ok(q.correct && typeof q.correct === 'string', 'missing correct answer');
    assert.ok(Array.isArray(q.distractors) && q.distractors.length === 3, 'need 3 distractors, got ' + (q.distractors || []).length);
    assert.ok(q.clues && Array.isArray(q.clues), 'missing clues array');
    assert.ok(typeof q.difficulty === 'number', 'missing difficulty');
    // correct must not appear in distractors
    assert.ok(q.distractors.indexOf(q.correct) === -1, 'correct answer duplicated in distractors: ' + q.correct);
  }
});

test('generateQuestion produces variety of types', () => {
  var typesSeen = {};
  for (var i = 0; i < 500; i++) {
    var target = testPool[i % testPool.length];
    var q = Core.generateQuestion(target, testPool, testById, testTiers);
    typesSeen[q.type] = true;
  }
  // Should see at least identify, class, parent, tier, period, ordinal
  assert.ok(typesSeen.identify, 'never generated identify');
  assert.ok(typesSeen.class, 'never generated class');
  assert.ok(typesSeen.parent, 'never generated parent');
  assert.ok(typesSeen.tier, 'never generated tier');
  assert.ok(typesSeen.period, 'never generated period');
  assert.ok(typesSeen.ordinal, 'never generated ordinal');
});

test('distance question only for objects with coords', () => {
  var solarQ = null;
  for (var i = 0; i < 200; i++) {
    var q = Core.generateQuestion(testPool[1], testPool, testById, testTiers); // earth (no coords)
    if (q.type === 'distance') { solarQ = q; break; }
  }
  assert.strictEqual(solarQ, null, 'solar object should never get distance question');

  var deepQ = null;
  for (var j = 0; j < 200; j++) {
    var q2 = Core.generateQuestion(testPool[4], testPool, testById, testTiers); // andromeda (has coords)
    if (q2.type === 'distance') { deepQ = q2; break; }
  }
  assert.ok(deepQ, 'deep object should eventually get distance question');
  assert.ok(deepQ.correct.indexOf('kpc') !== -1 || deepQ.correct.indexOf('Mpc') !== -1 || deepQ.correct.indexOf('pc') !== -1,
    'distance answer should have unit: ' + deepQ.correct);
});

test('formatPeriod handles various scales', () => {
  assert.strictEqual(Core.formatPeriod(0.241), '88 days');
  assert.strictEqual(Core.formatPeriod(1.0), '365 days');
  assert.strictEqual(Core.formatPeriod(11.86), '11.9 years');
  assert.strictEqual(Core.formatPeriod(0.0027), '24 hours');
});

test('ordinalSuffix produces correct strings', () => {
  assert.strictEqual(Core.ordinalSuffix(1), 'st');
  assert.strictEqual(Core.ordinalSuffix(2), 'nd');
  assert.strictEqual(Core.ordinalSuffix(3), 'rd');
  assert.strictEqual(Core.ordinalSuffix(4), 'th');
  assert.strictEqual(Core.ordinalSuffix(11), 'th');
  assert.strictEqual(Core.ordinalSuffix(21), 'st');
  assert.strictEqual(Core.ordinalSuffix(22), 'nd');
});

console.log('\nAll core tests passed (' + passed + ' assertions groups).')
