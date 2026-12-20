/* ============================================================================
   Cosmic Atlas ID — core.js
   Pure math + game logic. No DOM, no THREE. Runs in the browser
   (window.CosmicCore) and under Node (module.exports) so it can be
   unit-tested. See tests/test_core.js.
   ============================================================================ */
(function (root) {
  'use strict';

  var DEG = Math.PI / 180;
  var TAU = Math.PI * 2;

  /* --- Coordinate transforms ------------------------------------------- */

  // Equatorial (RA hours, Dec degrees, distance pc) -> Cartesian.
  // Convention: +X toward the vernal equinox (RA 0h, Dec 0 deg),
  // +Y toward the north celestial pole, +Z toward RA 6h on the equator
  // (so RA increases counter-clockwise seen from the north pole).
  function raDecToCartesian(raHours, decDeg, distPc) {
    var ra = raHours * 15 * DEG;
    var dec = decDeg * DEG;
    var cd = Math.cos(dec);
    return {
      x: distPc * cd * Math.cos(ra),
      y: distPc * Math.sin(dec),
      z: distPc * cd * Math.sin(ra)
    };
  }

  // Logarithmic compression so 1 pc and 14 Gpc can share one scene.
  // This is the "floating-point scale engineering" that lets a moon orbit
  // and a galaxy filament coexist: direction comes from RA/Dec, distance
  // is compressed monotonically (log scale), never linear.
  function compressDeepDistance(pc) {
    if (!(pc > 0)) return 0;
    return 45 * Math.log10(1 + pc);
  }

  // Power-law compression for the Solar System (AU -> scene units).
  function compressSolarDistance(au) {
    if (!(au > 0)) return 0;
    return 6 * Math.pow(au, 0.62);
  }

  /* --- Orbital mechanics ------------------------------------------------ */

  // Keplerian position in AU (ecliptic frame, +Y up after inclination).
  // el: { a (AU), e, i (deg), period (yr), phase (rad at t = 0) }
  // Solves Kepler's equation E - e*sin(E) = M by Newton iteration.
  function keplerPosition(el, tYears) {
    var a = el.a, e = el.e || 0, inc = (el.i || 0) * DEG;
    if (!a || !el.period) return { x: 0, y: 0, z: 0, r: 0 };
    var n = TAU / el.period;
    var M = ((el.phase || 0) + n * tYears) % TAU;
    if (M < 0) M += TAU;
    var E = M;
    for (var k = 0; k < 10; k++) {
      E = E - (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    }
    var cosE = Math.cos(E), sinE = Math.sin(E);
    var denom = 1 - e * cosE;
    var cosNu = (cosE - e) / denom;
    var sinNu = (Math.sqrt(Math.max(0, 1 - e * e)) * sinE) / denom;
    var r = a * denom;
    var x = r * cosNu, y = r * sinNu;
    return { x: x, y: y * Math.cos(inc), z: y * Math.sin(inc), r: r };
  }

  /* --- Quiz logic -------------------------------------------------------- */

  // Score for one correct answer.
  // opts: { difficulty 1-3, timeLeft, timeLimit, hintsUsed [costs], streak }
  function scoreAnswer(opts) {
    var base = 100 * (opts.difficulty || 1);
    var frac = Math.max(0, Math.min(1, (opts.timeLeft || 0) / (opts.timeLimit || 45)));
    var timeBonus = Math.round(50 * frac);
    var hintCost = 0;
    (opts.hintsUsed || []).forEach(function (c) { hintCost += c; });
    var streakMult = 1 + Math.min(opts.streak || 0, 10) * 0.1;
    var total = Math.max(0, Math.round((base + timeBonus - hintCost) * streakMult));
    return { base: base, timeBonus: timeBonus, hintCost: hintCost, streakMult: streakMult, total: total };
  }

  // Pick n distractors, preferring same tier, then same class.
  function pickDistractors(target, pool, n) {
    n = n || 3;
    var scored = [];
    pool.forEach(function (o) {
      if (o.id === target.id) return;
      var s = Math.random() * 0.5;
      if (o.tier === target.tier) s += 2;
      if (o.objectClass === target.objectClass) s += 1;
      scored.push({ o: o, s: s });
    });
    scored.sort(function (a, b) { return b.s - a.s; });
    return scored.slice(0, n).map(function (x) { return x.o; });
  }

  function shuffle(arr) {
    var a = arr.slice();
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }

  function normalizeName(s) {
    return String(s == null ? '' : s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function levenshtein(a, b) {
    var m = a.length, n = b.length;
    if (m === 0) return n;
    if (n === 0) return m;
    var prev = [], cur = [], i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur[0] = i;
      for (j = 1; j <= n; j++) {
        var cost = a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1;
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      }
      var tmp = prev; prev = cur; cur = tmp;
    }
    return prev[n];
  }

  // Free-text answer check: exact, alias, or small-typo tolerant.
  function matchesAnswer(input, obj) {
    var norm = normalizeName(input);
    if (!norm) return false;
    var names = [obj.name].concat(obj.aliases || []);
    for (var i = 0; i < names.length; i++) {
      var cand = normalizeName(names[i]);
      if (!cand) continue;
      if (norm === cand) return true;
      if (cand.length >= 4 && norm.length >= 4) {
        var tol = Math.max(1, Math.floor(cand.length / 6));
        if (levenshtein(norm, cand) <= tol) return true;
      }
    }
    return false;
  }

  /* --- Formatting --------------------------------------------------------- */

  function formatDistance(pc) {
    if (pc == null || !(pc > 0)) return '—';
    if (pc < 1000) return (pc < 10 ? pc.toFixed(2) : pc.toFixed(1)) + ' pc';
    if (pc < 1e6) return (pc / 1e3).toFixed(pc < 1e4 ? 2 : 1) + ' kpc';
    if (pc < 1e9) return (pc / 1e6).toFixed(pc < 1e7 ? 2 : 1) + ' Mpc';
    return (pc / 1e9).toFixed(2) + ' Gpc';
  }

  function formatAU(au) {
    if (au == null || !(au > 0)) return '—';
    if (au < 1) return Math.round(au * 149.6e6).toLocaleString('en-US') + ' km';
    return au.toFixed(au < 10 ? 2 : 1) + ' AU';
  }

  var api = {
    raDecToCartesian: raDecToCartesian,
    compressDeepDistance: compressDeepDistance,
    compressSolarDistance: compressSolarDistance,
    keplerPosition: keplerPosition,
    scoreAnswer: scoreAnswer,
    pickDistractors: pickDistractors,
    shuffle: shuffle,
    normalizeName: normalizeName,
    levenshtein: levenshtein,
    matchesAnswer: matchesAnswer,
    formatDistance: formatDistance,
    formatAU: formatAU
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CosmicCore = api;
})(typeof window !== 'undefined' ? window : this);