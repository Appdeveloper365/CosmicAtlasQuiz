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

  /* --- Dynamic Question Generator ---------------------------------------- */

  // Generates a question about `target` using its attributes and the pool.
  // Returns { type, question, correct, distractors[], clues[] } or null if
  // no viable question type can be produced.
  //
  // Question types:
  //   identify       – "Which object is this?" (classic spotter)
  //   distance       – "How far is X from ...?"
  //   period         – "What is the orbital period of X?"
  //   class          – "What class of object is X?"
  //   parent         – "What does X orbit inside / belong to?"
  //   tier           – "Which region of the atlas contains X?"
  //   comparison     – "Which is farther from the Sun: A or B?"
  //   ordinal        – "Which is the Nth planet/moon from the Sun?"
  //
  function generateQuestion(target, pool, byId, tierNames) {
    var types = [];

    // Always available: identify
    types.push('identify');

    // Distance question (deep-sky objects with coords)
    if (target.coords && target.coords.distPc > 0) types.push('distance');

    // Orbital period (solar tier with orbit)
    if (target.orbit && target.orbit.period > 0) types.push('period');

    // Class question
    if (target.objectClass) types.push('class');

    // Parent question
    if (target.parentId && byId && byId[target.parentId]) types.push('parent');

    // Tier question
    if (target.tier && tierNames && tierNames[target.tier]) types.push('tier');

    // Comparison (needs at least one other object in same tier with coords or orbit)
    var peers = pool.filter(function (o) {
      return o.id !== target.id && o.tier === target.tier;
    });
    if (peers.length >= 1) types.push('comparison');

    // Ordinal (solar tier: rank by semi-major axis among same-class siblings)
    if (target.tier === 'solar' && target.orbit && target.orbit.a > 0) types.push('ordinal');

    // Pick a random type (weighted: identify is less frequent to encourage variety)
    var weights = { identify: 2, distance: 3, period: 3, class: 2, parent: 2, tier: 1, comparison: 3, ordinal: 2 };
    var totalW = 0;
    types.forEach(function (t) { totalW += (weights[t] || 1); });
    var roll = Math.random() * totalW;
    var chosen = types[0];
    var acc = 0;
    for (var i = 0; i < types.length; i++) {
      acc += (weights[types[i]] || 1);
      if (roll < acc) { chosen = types[i]; break; }
    }

    // Build the question
    var q = buildQuestion(chosen, target, pool, byId, tierNames);
    return q;
  }

  function buildQuestion(type, target, pool, byId, tierNames) {
    switch (type) {
      case 'identify': return qIdentify(target, pool);
      case 'distance': return qDistance(target, pool, byId);
      case 'period': return qPeriod(target, pool);
      case 'class': return qClass(target, pool);
      case 'parent': return qParent(target, byId);
      case 'tier': return qTier(target, tierNames, pool);
      case 'comparison': return qComparison(target, pool);
      case 'ordinal': return qOrdinal(target, pool);
      default: return qIdentify(target, pool);
    }
  }

  function qIdentify(target, pool) {
    var distractors = pickDistractors(target, pool, 3);
    return {
      type: 'identify',
      question: 'Which object is this?',
      correct: target.name,
      correctId: target.id,
      distractors: distractors.map(function (o) { return o.name; }),
      distractorIds: distractors.map(function (o) { return o.id; }),
      clues: target.clues || [],
      difficulty: target.difficulty || 1
    };
  }

  function qDistance(target, pool, byId) {
    var distPc = target.coords.distPc;
    var correct = formatDistance(distPc);
    // Generate plausible wrong answers by scaling
    var factors = [0.01, 0.1, 0.3, 3, 10, 100];
    var wrongSet = [];
    var seen = {};
    seen[correct] = true;
    // Pick 3 random factors
    var shuffled = shuffle(factors);
    for (var i = 0; i < shuffled.length && wrongSet.length < 3; i++) {
      var alt = formatDistance(distPc * shuffled[i]);
      if (!seen[alt]) { seen[alt] = true; wrongSet.push(alt); }
    }
    // Fallback if not enough unique
    while (wrongSet.length < 3) {
      var fallback = formatDistance(distPc * (1 + wrongSet.length * 7.3));
      if (!seen[fallback]) { seen[fallback] = true; wrongSet.push(fallback); }
    }
    var parentName = target.parentId && byId[target.parentId] ? byId[target.parentId].name : 'the Sun';
    return {
      type: 'distance',
      question: 'How far is ' + target.name + ' from ' + parentName + '?',
      correct: correct,
      correctId: target.id,
      distractors: wrongSet,
      distractorIds: null,
      clues: target.clues || [],
      difficulty: 2
    };
  }

  function qPeriod(target, pool) {
    var period = target.orbit.period;
    var correct = formatPeriod(period);
    var factors = [0.1, 0.25, 0.5, 2, 4, 10];
    var wrongSet = [];
    var seen = {};
    seen[correct] = true;
    var shuffled = shuffle(factors);
    for (var i = 0; i < shuffled.length && wrongSet.length < 3; i++) {
      var alt = formatPeriod(period * shuffled[i]);
      if (!seen[alt]) { seen[alt] = true; wrongSet.push(alt); }
    }
    while (wrongSet.length < 3) {
      var fb = formatPeriod(period * (1 + wrongSet.length * 3.7));
      if (!seen[fb]) { seen[fb] = true; wrongSet.push(fb); }
    }
    return {
      type: 'period',
      question: 'What is the orbital period of ' + target.name + '?',
      correct: correct,
      correctId: target.id,
      distractors: wrongSet,
      distractorIds: null,
      clues: target.clues || [],
      difficulty: 2
    };
  }

  function qClass(target, pool) {
    var correct = target.objectClass;
    // Distractors: other classes from pool
    var classSet = {};
    classSet[correct] = true;
    pool.forEach(function (o) { if (o.objectClass) classSet[o.objectClass] = true; });
    var allClasses = Object.keys(classSet);
    var wrong = shuffle(allClasses.filter(function (c) { return c !== correct; })).slice(0, 3);
    while (wrong.length < 3) wrong.push('Unknown class ' + (wrong.length + 1));
    return {
      type: 'class',
      question: 'What class of object is ' + target.name + '?',
      correct: correct,
      correctId: target.id,
      distractors: wrong,
      distractorIds: null,
      clues: target.clues || [],
      difficulty: 1
    };
  }

  function qParent(target, byId) {
    var parent = byId[target.parentId];
    var correct = parent.name;
    // Distractors: other objects in same tier
    var wrongSet = [];
    var seen = {};
    seen[correct] = true;
    // Pick from pool excluding target and parent
    var candidates = [];
    Object.keys(byId).forEach(function (k) {
      if (k !== target.id && k !== target.parentId) candidates.push(byId[k]);
    });
    var shuf = shuffle(candidates);
    for (var i = 0; i < shuf.length && wrongSet.length < 3; i++) {
      if (!seen[shuf[i].name]) { seen[shuf[i].name] = true; wrongSet.push(shuf[i].name); }
    }
    return {
      type: 'parent',
      question: 'What does ' + target.name + ' orbit inside / belong to?',
      correct: correct,
      correctId: target.id,
      distractors: wrongSet,
      distractorIds: null,
      clues: target.clues || [],
      difficulty: 1
    };
  }

  function qTier(target, tierNames, pool) {
    var correct = tierNames[target.tier] || target.tier;
    var allTiers = [];
    Object.keys(tierNames).forEach(function (k) { allTiers.push(tierNames[k]); });
    var wrong = shuffle(allTiers.filter(function (t) { return t !== correct; })).slice(0, 3);
    while (wrong.length < 3) wrong.push('Region ' + (wrong.length + 1));
    return {
      type: 'tier',
      question: 'Which region of the atlas contains ' + target.name + '?',
      correct: correct,
      correctId: target.id,
      distractors: wrong,
      distractorIds: null,
      clues: target.clues || [],
      difficulty: 1
    };
  }

  function qComparison(target, pool) {
    // Compare distance from Sun (solar) or distance in pc (deep)
    var peer = shuffle(pool.filter(function (o) {
      return o.id !== target.id && o.tier === target.tier &&
        ((o.coords && o.coords.distPc > 0) || (o.orbit && o.orbit.a > 0));
    }))[0];
    if (!peer) return qIdentify(target, pool); // fallback

    var tDist = getDistForComparison(target);
    var pDist = getDistForComparison(peer);
    if (tDist == null || pDist == null || tDist === pDist) return qIdentify(target, pool);

    var targetFarther = tDist > pDist;
    var correct = target.name + ' is ' + (targetFarther ? 'farther' : 'closer');
    var wrong1 = peer.name + ' is ' + (targetFarther ? 'farther' : 'closer');
    var wrong2 = 'They are equidistant';
    var wrong3 = 'Cannot be determined';
    return {
      type: 'comparison',
      question: 'Which statement is true about ' + target.name + ' and ' + peer.name + '?',
      correct: correct,
      correctId: target.id,
      distractors: [wrong1, wrong2, wrong3],
      distractorIds: null,
      clues: target.clues || [],
      difficulty: 2
    };
  }

  function qOrdinal(target, pool) {
    // Rank among solar-tier objects by semi-major axis
    var solarObjects = pool.filter(function (o) {
      return o.tier === 'solar' && o.orbit && o.orbit.a > 0;
    });
    solarObjects.sort(function (a, b) { return a.orbit.a - b.orbit.a; });
    var rank = -1;
    for (var i = 0; i < solarObjects.length; i++) {
      if (solarObjects[i].id === target.id) { rank = i + 1; break; }
    }
    if (rank < 1) return qIdentify(target, pool);

    var correct = rank + (ordinalSuffix(rank));
    var wrongSet = [];
    var seen = {};
    seen[correct] = true;
    for (var n = 1; n <= solarObjects.length && wrongSet.length < 3; n++) {
      var s = n + ordinalSuffix(n);
      if (n !== rank && !seen[s]) { seen[s] = true; wrongSet.push(s); }
    }
    while (wrongSet.length < 3) {
      var extra = (rank + wrongSet.length + 5) + ordinalSuffix(rank + wrongSet.length + 5);
      if (!seen[extra]) { seen[extra] = true; wrongSet.push(extra); }
    }
    return {
      type: 'ordinal',
      question: 'What is ' + target.name + "\u2019s position from the Sun among catalogued bodies?",
      correct: correct,
      correctId: target.id,
      distractors: wrongSet,
      distractorIds: null,
      clues: target.clues || [],
      difficulty: 2
    };
  }

  function getDistForComparison(obj) {
    if (obj.coords && obj.coords.distPc > 0) return obj.coords.distPc;
    if (obj.orbit && obj.orbit.a > 0) return obj.orbit.a;
    return null;
  }

  function formatPeriod(years) {
    if (years < 1) {
      var days = years * 365.25;
      return days < 1 ? Math.round(days * 24) + ' hours' : Math.round(days) + ' days';
    }
    if (years < 2) return (years * 365.25).toFixed(0) + ' days';
    return years.toFixed(years < 10 ? 2 : 1) + ' years';
  }

  function ordinalSuffix(n) {
    var s = ['th', 'st', 'nd', 'rd'];
    var v = n % 100;
    return s[(v - 20) % 10] || s[v] || s[0];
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
    generateQuestion: generateQuestion,
    formatDistance: formatDistance,
    formatAU: formatAU,
    formatPeriod: formatPeriod,
    ordinalSuffix: ordinalSuffix
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CosmicCore = api;
})(typeof window !== 'undefined' ? window : this);