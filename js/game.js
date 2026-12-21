/* ============================================================================
   Cosmic Atlas ID — game.js
   UI + gameplay controller: Spotter Quiz, Scale Ladder, Field Guide,
   telemetry, settings, persistence, sound.
   ============================================================================ */
(function () {
  'use strict';

  var Core = window.CosmicCore;
  var DATA = window.COSMIC_DATA;

  var SAVE_KEY = 'cosmicAtlasSaveV1';
  var QUIZ_TIME = 45;
  var CLUE_COSTS = [25, 50, 100];
  // Clue cost for index i; objects with more than 3 clues keep escalating
  // by 50 rather than printing "undefined pts".
  function clueCost(i) {
    return CLUE_COSTS[i] != null ? CLUE_COSTS[i] : CLUE_COSTS[CLUE_COSTS.length - 1] + 50 * (i - CLUE_COSTS.length + 1);
  }

  var byId = {};
  DATA.objects.forEach(function (o) { byId[o.id] = o; });

  /* --- Save ------------------------------------------------------------------ */

  function defaultSave() {
    return {
      score: 0, streak: 0, best: 0, answered: 0, correct: 0,
      mastery: {},
      settings: { labels: true, orbits: true, trueScale: false, sound: true, typeMode: false }
    };
  }

  function loadSave() {
    try {
      var raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return defaultSave();
      var s = JSON.parse(raw);
      var d = defaultSave();
      Object.keys(d).forEach(function (k) { if (s[k] !== undefined) d[k] = s[k]; });
      d.settings = Object.assign({}, defaultSave().settings, s.settings || {});
      return d;
    } catch (e) { return defaultSave(); }
  }

  var save = loadSave();
  function persist() {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) {}
  }

  /* --- Engine ------------------------------------------------------------------ */

  var engine;
  try {
    engine = new window.CosmicEngine(
      document.getElementById('gl'),
      document.getElementById('labels')
    );
  } catch (err) {
    document.getElementById('intro-note').textContent =
      'Graphics acceleration (WebGL) is unavailable on this device, so the atlas cannot render. Please restart the app or update your device software.';
    throw err;
  }

  // Debug/test hook: lets automated browser tests inspect engine state.
  window.__engine = engine;

  engine.settings.labels = save.settings.labels;
  engine.setOrbitsVisible(save.settings.orbits);
  engine.setTrueScale(save.settings.trueScale);

  /* --- DOM refs ------------------------------------------------------------------ */

  function $(id) { return document.getElementById(id); }
  var els = {
    fade: $('fade'), toast: $('toast'),
    statScore: $('stat-score'), statStreak: $('stat-streak'), statBest: $('stat-best'),
    guide: $('guide'), guideList: $('guide-list'), guideSearch: $('guide-search'), guideChips: $('guide-chips'),
    telemetry: $('telemetry'), telName: $('tel-name'), telBody: $('tel-body'),
    quizCard: $('quiz-card'), quizKicker: $('quiz-kicker'), quizTimer: $('quiz-timer'),
    quizTimerBar: $('quiz-timer-bar'), quizFreeClue: $('quiz-free-clue'), quizClues: $('quiz-clues'),
    quizOptions: $('quiz-options'), quizTypeRow: $('quiz-type-row'), quizTypeInput: $('quiz-type-input'),
    quizFeedback: $('quiz-feedback'), quizNext: $('quiz-next'),
    ladderCard: $('ladder-card'), ladderProgress: $('ladder-progress'),
    ladderQuestion: $('ladder-question'), ladderOptions: $('ladder-options'),
    ladderFeedback: $('ladder-feedback'), ladderPicker: $('ladder-picker'),
    tierBadge: $('tier-badge'),
    timeReadout: $('time-readout')
  };

  var mode = 'free';
  var quiz = null;
  var ladder = null;
  var lastTierSwitch = 0;
  var guideTierFilter = 'all';

  /* --- Sound ---------------------------------------------------------------------- */

  var audioCtx = null;
  function ensureAudio() {
    if (!audioCtx) {
      try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
    }
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
  }
  function tone(freq, dur, type, vol, delay) {
    if (!save.settings.sound || !audioCtx) return;
    var t0 = audioCtx.currentTime + (delay || 0);
    var osc = audioCtx.createOscillator();
    var gain = audioCtx.createGain();
    osc.type = type || 'sine';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(vol || 0.12, t0);
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
    osc.connect(gain); gain.connect(audioCtx.destination);
    osc.start(t0); osc.stop(t0 + dur + 0.02);
  }
  function sfx(name) {
    ensureAudio();
    if (name === 'correct') { tone(660, 0.12, 'sine', 0.14); tone(880, 0.22, 'sine', 0.14, 0.09); }
    else if (name === 'wrong') { tone(150, 0.28, 'sawtooth', 0.1); }
    else if (name === 'click') { tone(1000, 0.05, 'sine', 0.06); }
    else if (name === 'reveal') { tone(520, 0.1, 'triangle', 0.1); tone(780, 0.16, 'triangle', 0.1, 0.08); }
    else if (name === 'step') { tone(440, 0.08, 'triangle', 0.08); tone(660, 0.12, 'triangle', 0.08, 0.07); }
  }

  /* --- HUD / toast ------------------------------------------------------------------- */

  function updateHUD() {
    els.statScore.textContent = save.score.toLocaleString('en-US');
    els.statStreak.textContent = save.streak;
    els.statBest.textContent = save.best;
  }

  var toastTimer = null;
  function toast(msg) {
    els.toast.textContent = msg;
    els.toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { els.toast.classList.add('hidden'); }, 3200);
  }

  function updateTierBadge() {
    els.tierBadge.textContent = engine.tier === 'solar'
      ? 'TIER: SOLAR SYSTEM' : 'TIER: DEEP SKY (LOG SCALE)';
  }

  /* --- Tier transitions --------------------------------------------------------------- */

  function transitionToTier(tier, focusId, distance) {
    lastTierSwitch = performance.now();
    els.fade.classList.add('on');
    setTimeout(function () {
      engine.setTier(tier);
      updateTierBadge();
      if (focusId) engine.flyTo(focusId, { distance: distance, duration: 2.4 });
      setTimeout(function () { els.fade.classList.remove('on'); }, 260);
    }, 360);
  }

  function goToObject(id, distance) {
    var e = engine.getEntry(id);
    if (!e) return;
    if (e.tierGroup !== engine.tier) {
      transitionToTier(e.tierGroup, id, distance);
    } else {
      engine.flyTo(id, { distance: distance });
    }
  }

  /* --- Modes ------------------------------------------------------------------------------ */

  function setMode(m, quizId) {
    mode = m;
    // Body class lets CSS shift the Field Guide out from under the
    // quiz / ladder card (they share the same top-left slot).
    document.body.classList.toggle('in-mode', m !== 'free');
    document.querySelectorAll('.mode-btn').forEach(function (b) {
      b.classList.toggle('active', b.getAttribute('data-mode') === m);
    });
    els.quizCard.classList.toggle('hidden', m !== 'quiz');
    els.ladderCard.classList.toggle('hidden', m !== 'ladder');
    // A live question must never sit next to the panel that names the
    // answer; telemetry reopens automatically when the quiz is answered.
    if (m !== 'free') {
      els.telemetry.classList.add('hidden');
      $('tel-toggle').classList.add('hidden');
    }
    // Always tear down the other mode's state: an abandoned quiz must not
    // keep its 45s timer running in the background (phantom timeout).
    if (m !== 'quiz') cleanupQuiz();
    if (m !== 'ladder') cleanupLadder();
    if (m === 'quiz') startQuiz(quizId);
    else if (m === 'ladder') startLadder();
  }

  /* --- Spotter Quiz ------------------------------------------------------------------------- */

  function pickQuizTarget(forcedId) {
    if (forcedId && byId[forcedId]) return byId[forcedId];
    var unmastered = DATA.objects.filter(function (o) { return !save.mastery[o.id]; });
    if (unmastered.length && Math.random() < 0.6) {
      return unmastered[Math.floor(Math.random() * unmastered.length)];
    }
    return DATA.objects[Math.floor(Math.random() * DATA.objects.length)];
  }

  function startQuiz(forcedId) {
    cleanupQuiz();
    var target = pickQuizTarget(forcedId);

    // Generate a dynamic question (identify, distance, period, class, parent, tier, comparison, ordinal)
    var qData = Core.generateQuestion(target, DATA.objects, byId, DATA.tiers);
    if (!qData) {
      // Fallback to classic identify
      qData = {
        type: 'identify', question: 'Which object is this?',
        correct: target.name, correctId: target.id,
        distractors: Core.pickDistractors(target, DATA.objects, 3).map(function (o) { return o.name; }),
        distractorIds: null, clues: target.clues || [], difficulty: target.difficulty || 1
      };
    }

    quiz = {
      target: target, qData: qData, answered: false, hintsUsed: [],
      deadline: performance.now() + QUIZ_TIME * 1000,
      revealedClues: 0
    };

    // Show the question prompt
    els.quizKicker.textContent = 'SPOTTER QUIZ · ' + (save.answered + 1) + ' asked';

    // Free clue: for identify type show class/tier/parent; for others show a contextual hint
    if (qData.type === 'identify') {
      var parentName = target.parentId && byId[target.parentId] ? byId[target.parentId].name : null;
      els.quizFreeClue.textContent =
        target.objectClass + '  ·  ' + DATA.tiers[target.tier] +
        (parentName ? '  ·  inside ' + parentName : '');
    } else {
      els.quizFreeClue.textContent = qData.question;
    }

    // Paid clue buttons
    els.quizClues.innerHTML = '';
    var clues = qData.clues || [];
    clues.forEach(function (clue, i) {
      var btn = document.createElement('button');
      btn.className = 'clue-btn';
      btn.textContent = 'Reveal clue ' + (i + 1) + '  ·  ' + clueCost(i) + ' pts';
      btn.addEventListener('click', function () { revealClue(i, btn); });
      els.quizClues.appendChild(btn);
    });

    // Options (or type input)
    renderQuizOptions();

    els.quizFeedback.classList.add('hidden');
    els.quizNext.classList.add('hidden');
    els.quizTypeInput.disabled = false;

    // Camera + mystery silhouette (only for identify type)
    goToObject(target.id);
    if (qData.type === 'identify') {
      engine.setMystery(target.id, true);
    }
    sfx('reveal');
  }

  function renderQuizOptions() {
    var qData = quiz.qData;
    var typeMode = save.settings.typeMode && qData.type === 'identify';
    els.quizTypeRow.classList.toggle('hidden', !typeMode);
    els.quizOptions.classList.toggle('hidden', typeMode);
    if (typeMode) {
      els.quizTypeInput.value = '';
      setTimeout(function () { els.quizTypeInput.focus(); }, 300);
      return;
    }

    // Build options array: correct + 3 distractors, shuffled
    var options = [{ label: qData.correct, isCorrect: true, id: qData.correctId }];
    qData.distractors.forEach(function (d, i) {
      options.push({ label: d, isCorrect: false, id: qData.distractorIds ? qData.distractorIds[i] : null });
    });
    options = Core.shuffle(options);

    els.quizOptions.innerHTML = '';
    options.forEach(function (opt, i) {
      var btn = document.createElement('button');
      btn.className = 'option-btn';
      btn.innerHTML = '<span class="opt-key">' + (i + 1) + '</span>' + opt.label;
      btn.addEventListener('click', function () { answerQuiz(opt, false); });
      els.quizOptions.appendChild(btn);
    });
  }

  function revealClue(i, btn) {
    if (!quiz || quiz.answered || quiz.revealedClues > i) return;
    quiz.revealedClues = i + 1;
    quiz.hintsUsed.push(clueCost(i));
    var line = document.createElement('p');
    line.className = 'clue-line';
    line.textContent = 'Clue ' + (i + 1) + ': ' + quiz.qData.clues[i];
    els.quizClues.appendChild(line);
    btn.disabled = true;
    btn.textContent = 'Clue ' + (i + 1) + ' revealed (−' + clueCost(i) + ' pts)';
    sfx('click');
  }

  function answerQuiz(opt, viaType) {
    if (!quiz || quiz.answered) return;
    quiz.answered = true;
    var target = quiz.target;
    var qData = quiz.qData;
    var correct;
    if (viaType) {
      correct = Core.matchesAnswer(els.quizTypeInput.value, target);
    } else {
      correct = opt && opt.isCorrect;
    }

    engine.setMystery(target.id, false);
    save.answered++;

    var fb = els.quizFeedback;
    fb.classList.remove('hidden');

    if (correct) {
      var timeLeft = Math.max(0, (quiz.deadline - performance.now()) / 1000);
      var sc = Core.scoreAnswer({
        difficulty: qData.difficulty || target.difficulty, timeLeft: timeLeft, timeLimit: QUIZ_TIME,
        hintsUsed: quiz.hintsUsed, streak: save.streak
      });
      save.score += sc.total;
      save.streak++;
      save.best = Math.max(save.best, save.streak);
      save.correct++;
      save.mastery[target.id] = (save.mastery[target.id] || 0) + 1;
      fb.className = 'feedback good';
      fb.innerHTML = '<strong>✓ Correct!</strong> +' + sc.total + ' pts' +
        ' <span class="fb-sub">(base ' + sc.base + ' + time ' + sc.timeBonus +
        (sc.hintCost ? ' − hints ' + sc.hintCost : '') + ' × streak ' + sc.streakMult.toFixed(1) + ')</span>' +
        '<span class="fb-lore">' + target.lore + '</span>';
      sfx('correct');
    } else {
      save.streak = 0;
      fb.className = 'feedback bad';
      fb.innerHTML = '<strong>✗ ' + (viaType ? 'Not quite.' : 'Wrong.') +
        '</strong> The answer is <strong>' + qData.correct + '</strong>.' +
        '<span class="fb-lore">' + target.lore + '</span>';
      sfx('wrong');
    }

    // Disable options
    els.quizOptions.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
    els.quizTypeInput.disabled = true;
    els.quizNext.classList.remove('hidden');
    updateHUD();
    persist();
    renderGuide();
    // Load the answer's details into the gear pill instead of popping the
    // panel open — the user opens it only if they tap the gear.
    showInfo(target.id, false);
  }

  function quizTimeout() {
    if (!quiz || quiz.answered) return;
    quiz.answered = true;
    engine.setMystery(quiz.target.id, false);
    save.answered++;
    save.streak = 0;
    var fb = els.quizFeedback;
    fb.classList.remove('hidden');
    fb.className = 'feedback bad';
    fb.innerHTML = '<strong>⏱ Time\u2019s up!</strong> The answer is <strong>' + quiz.qData.correct + '</strong>.' +
      '<span class="fb-lore">' + quiz.target.lore + '</span>';
    els.quizOptions.querySelectorAll('button').forEach(function (b) { b.disabled = true; });
    els.quizTypeInput.disabled = true;
    els.quizNext.classList.remove('hidden');
    updateHUD();
    persist();
    sfx('wrong');
  }

  // Don't burn quiz time while the tab is in the background: rAF pauses,
  // but performance.now() keeps running, so a hidden tab would come back
  // to an instant "Time's up". Extend the deadline by the hidden span.
  var hiddenAt = 0;
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      hiddenAt = performance.now();
    } else if (hiddenAt) {
      if (quiz && !quiz.answered) quiz.deadline += performance.now() - hiddenAt;
      hiddenAt = 0;
    }
  });

  function updateQuizTimer(now) {
    var remaining = Math.max(0, (quiz.deadline - now) / 1000);
    els.quizTimer.textContent = Math.ceil(remaining);
    els.quizTimerBar.style.width = (remaining / QUIZ_TIME * 100).toFixed(1) + '%';
    if (remaining <= 0) quizTimeout();
  }

  function cleanupQuiz() {
    if (quiz && quiz.target) engine.setMystery(quiz.target.id, false);
    quiz = null;
  }

  /* --- Scale Ladder ---------------------------------------------------------------------------- */

  function startLadder() {
    cleanupLadder();
    ladder = { chain: null, step: 0, earned: 0 };
    els.ladderPicker.innerHTML = '';
    els.ladderQuestion.classList.add('hidden');
    els.ladderOptions.classList.add('hidden');
    els.ladderFeedback.classList.add('hidden');
    els.ladderProgress.textContent = 'CHOOSE A LADDER';
    DATA.ladders.forEach(function (chain) {
      var btn = document.createElement('button');
      btn.className = 'ladder-pick';
      btn.innerHTML = '<strong>' + chain.title + '</strong><span>' + chain.steps.length + ' steps · ' +
        byId[chain.start].name + ' → Observable Universe</span>';
      btn.addEventListener('click', function () { pickChain(chain); });
      els.ladderPicker.appendChild(btn);
    });
    els.ladderPicker.classList.remove('hidden');
  }

  function pickChain(chain) {
    ladder.chain = chain;
    ladder.step = 0;
    ladder.earned = 0;
    els.ladderPicker.classList.add('hidden');
    els.ladderQuestion.classList.remove('hidden');
    els.ladderOptions.classList.remove('hidden');
    goToObject(chain.start, 18);
    showLadderStep();
  }

  function showLadderStep() {
    var step = ladder.chain.steps[ladder.step];
    els.ladderProgress.textContent = 'STEP ' + (ladder.step + 1) + ' / ' + ladder.chain.steps.length +
      '  ·  +' + ladder.earned + ' pts';
    els.ladderQuestion.textContent = step.question;
    els.ladderFeedback.classList.add('hidden');

    var options = Core.shuffle([step.correct].concat(step.distractors));
    els.ladderOptions.innerHTML = '';
    options.forEach(function (text, i) {
      var btn = document.createElement('button');
      btn.className = 'option-btn';
      btn.innerHTML = '<span class="opt-key">' + (i + 1) + '</span>' + text;
      btn.addEventListener('click', function () { answerLadder(text, btn); });
      els.ladderOptions.appendChild(btn);
    });

    // Fly to the container for this step
    var e = engine.getEntry(step.focus);
    if (e && e.tierGroup !== engine.tier) {
      transitionToTier(step.tier, step.focus, step.distance);
    } else {
      engine.flyTo(step.focus, { distance: step.distance });
    }
  }

  function answerLadder(text, btn) {
    var step = ladder.chain.steps[ladder.step];
    var fb = els.ladderFeedback;
    fb.classList.remove('hidden');
    if (text === step.correct) {
      ladder.earned += 150;
      save.score += 150;
      sfx('step');
      fb.className = 'feedback good';
      fb.textContent = '✓ Correct! +' + 150 + ' pts — zooming out…';
      updateHUD(); persist();
      ladder.step++;
      setTimeout(function () {
        // Guard: the player may have ended/left ladder mode during the
        // 1100ms wait, in which case cleanupLadder() nulled this out.
        if (!ladder || !ladder.chain) return;
        if (ladder.step >= ladder.chain.steps.length) ladderComplete();
        else showLadderStep();
      }, 1100);
    } else {
      ladder.earned = Math.max(0, ladder.earned - 25);
      save.score = Math.max(0, save.score - 25); // make the penalty real
      save.streak = 0;
      btn.disabled = true;
      fb.className = 'feedback bad';
      fb.textContent = '✗ Not quite (−25 pts). Try again — look at what contains this view.';
      sfx('wrong');
      updateHUD(); persist();
    }
  }

  function ladderComplete() {
    var bonus = 250;
    save.score += bonus;
    updateHUD(); persist();
    els.ladderProgress.textContent = 'LADDER COMPLETE';
    els.ladderQuestion.textContent = 'You climbed from ' + byId[ladder.chain.start].name +
      ' to the edge of the observable universe.';
    els.ladderOptions.innerHTML = '';
    var fb = els.ladderFeedback;
    fb.classList.remove('hidden');
    fb.className = 'feedback good';
    fb.textContent = '🏆 Complete! Step points +' + ladder.earned + ' + completion bonus +' + bonus + ' pts.';
    var again = document.createElement('button');
    again.className = 'option-btn';
    again.textContent = '↺ Play another ladder';
    again.addEventListener('click', function () { startLadder(); });
    els.ladderOptions.appendChild(again);
    sfx('correct');
  }

  function cleanupLadder() { ladder = null; }

  /* --- Field Guide ------------------------------------------------------------------------------ */

  function renderGuideChips() {
    var tiers = ['all', 'solar', 'neighborhood', 'milkyway', 'localgroup', 'cosmicweb'];
    els.guideChips.innerHTML = '';
    tiers.forEach(function (t) {
      var btn = document.createElement('button');
      btn.className = 'chip' + (t === guideTierFilter ? ' active' : '');
      btn.textContent = t === 'all' ? 'All' : DATA.tiers[t].split(' ')[0];
      btn.addEventListener('click', function () {
        guideTierFilter = t;
        renderGuideChips();
        renderGuide();
      });
      els.guideChips.appendChild(btn);
    });
  }

  function renderGuide() {
    var q = Core.normalizeName(els.guideSearch.value);
    els.guideList.innerHTML = '';
    var shown = 0;
    DATA.objects.forEach(function (o) {
      if (guideTierFilter !== 'all' && o.tier !== guideTierFilter) return;
      if (q) {
        var hay = Core.normalizeName(o.name + ' ' + (o.aliases || []).join(' ') + ' ' + o.objectClass);
        if (hay.indexOf(q) === -1) return;
      }
      shown++;
      var m = save.mastery[o.id] || 0;
      var item = document.createElement('button');
      item.className = 'guide-item';
      item.innerHTML = '<span class="gi-name">' + o.name + '</span>' +
        '<span class="gi-class">' + o.objectClass + '</span>' +
        '<span class="gi-mastery">' + (m > 0 ? '★'.repeat(Math.min(m, 3)) : 'new') + '</span>';
      item.addEventListener('click', function () {
        goToObject(o.id);
        showInfo(o.id);
        sfx('click');
      });
      els.guideList.appendChild(item);
    });
    if (!shown) {
      els.guideList.innerHTML = '<p class="guide-empty">No objects match.</p>';
    }
  }

  /* --- Telemetry / info panel ---------------------------------------------------------------------- */

  // The details panel auto-collapses to a small gear pill after a short
  // display so it never lingers over the atlas; the gear reopens it.
  var TEL_AUTOHIDE_MS = 8000;
  var telHideTimer = null;
  var telLastId = null;

  function scheduleTelAutoHide() {
    if (telHideTimer) clearTimeout(telHideTimer);
    telHideTimer = setTimeout(function () {
      telHideTimer = null;
      els.telemetry.classList.add('hidden');
      if (telLastId) $('tel-toggle').classList.remove('hidden');
    }, TEL_AUTOHIDE_MS);
  }

  function cancelTelAutoHide() {
    if (telHideTimer) { clearTimeout(telHideTimer); telHideTimer = null; }
  }

  function showTelGear() {
    cancelTelAutoHide();
    els.telemetry.classList.add('hidden');
    if (telLastId) $('tel-toggle').classList.remove('hidden');
  }

  function showInfo(id, autoOpen) {
    var o = byId[id];
    if (!o) return;
    els.telName.textContent = o.name;
    var parentName = o.parentId && byId[o.parentId] ? byId[o.parentId].name : '—';
    var distLine;
    if (o.coords && o.coords.distPc > 0.01) distLine = 'Distance from Sol: ' + Core.formatDistance(o.coords.distPc);
    else if (o.orbit && o.orbit.a > 0) distLine = 'Semi-major axis: ' + Core.formatAU(o.orbit.a) + ' · Period: ' + o.orbit.period + ' yr';
    else distLine = '—';

    var tagDesc = {
      catalogue: 'Catalogue-positioned — coordinates from real catalogues.',
      reconstructed: 'Reconstructed — composite imagery / model, positions catalogue-based.',
      illustrative: 'Illustrative — approximate or inferred; not to scale.'
    }[o.visualTag] || '';

    var m = save.mastery[o.id] || 0;
    els.telBody.innerHTML =
      '<p class="tel-class">' + o.objectClass + '</p>' +
      '<dl>' +
      '<dt>Tier</dt><dd>' + DATA.tiers[o.tier] + '</dd>' +
      '<dt>Contains / parent</dt><dd>' + parentName + '</dd>' +
      '<dt>' + (o.coords ? 'Position' : 'Orbit') + '</dt><dd>' + distLine + '</dd>' +
      '<dt>Mastery</dt><dd>' + (m > 0 ? '★'.repeat(Math.min(m, 3)) + ' (' + m + '× identified)' : 'Not yet identified') + '</dd>' +
      '</dl>' +
      '<p class="tag-badge tag-' + o.visualTag + '">' + o.visualTag.toUpperCase() + '</p>' +
      '<p class="tag-desc">' + tagDesc + '</p>' +
      '<p class="tel-lore">' + o.lore + '</p>' +
      '<button id="tel-quiz" class="primary">🎯 Quiz me on this</button>';
    var qb = $('tel-quiz');
    // Pass the id through setMode: calling setMode('quiz') *and* startQuiz(id)
    // would start a second random quiz whose delayed tier transition can
    // hijack the camera and scene mid-flight.
    if (qb) qb.addEventListener('click', function () { setMode('quiz', id); });
    telLastId = id;
    if (autoOpen === false) {
      // Keep the panel collapsed; just arm the gear so the user can open it.
      $('tel-toggle').classList.remove('hidden');
      return;
    }
    els.telemetry.classList.remove('hidden');
    $('tel-toggle').classList.add('hidden');
    scheduleTelAutoHide();
  }

  /* --- Selection by clicking ------------------------------------------------------------------------ */

  // Pointer events (not mouse events) so tap-to-select works on touch
  // screens too. The 5px threshold still distinguishes taps from drags.
  var downPos = null;
  engine.canvas.addEventListener('pointerdown', function (ev) { downPos = [ev.clientX, ev.clientY]; });
  engine.canvas.addEventListener('pointerup', function (ev) {
    if (!downPos) return;
    var dx = ev.clientX - downPos[0], dy = ev.clientY - downPos[1];
    downPos = null;
    if (dx * dx + dy * dy > 25) return; // was a drag
    if (mode !== 'free') return;
    var id = engine.pick(ev.clientX, ev.clientY);
    if (id) {
      sfx('click');
      // Selecting an object generates a spotter question about it: the
      // camera flies to the target and a quiz starts on that exact
      // object. Telemetry (which would spoil the name) stays closed
      // until the question is answered — the gear pill then arms with
      // the answer's details, and the user taps it to open the panel.
      setMode('quiz', id);
    }
  });

  // Surface a lost GPU context instead of freezing on a dead canvas.
  engine.canvas.addEventListener('webglcontextlost', function (ev) {
    ev.preventDefault();
    toast('Graphics context was lost — reload the page to restore the atlas.');
  });

  /* --- Settings & controls ---------------------------------------------------------------------------- */

  function bindToggle(id, key, onChange) {
    var el = $(id);
    el.checked = !!save.settings[key];
    el.addEventListener('change', function () {
      save.settings[key] = el.checked;
      persist();
      if (onChange) onChange(el.checked);
    });
  }

  bindToggle('tgl-labels', 'labels', function (v) { engine.settings.labels = v; });
  bindToggle('tgl-orbits', 'orbits', function (v) { engine.setOrbitsVisible(v); });
  bindToggle('tgl-scale', 'trueScale', function (v) {
    engine.setTrueScale(v);
    toast(v ? 'True relative sizes ON — distances remain compressed for visibility.'
            : 'Locator markers ON — sizes exaggerated so objects stay findable.');
  });
  bindToggle('tgl-sound', 'sound', null);
  $('quiz-type-toggle').checked = !!save.settings.typeMode;
  $('quiz-type-toggle').addEventListener('change', function () {
    save.settings.typeMode = this.checked;
    persist();
    if (quiz && !quiz.answered) renderQuizOptions();
  });

  $('btn-pause').addEventListener('click', function () {
    engine.paused = !engine.paused;
    this.textContent = engine.paused ? '▶' : '⏸';
  });
  $('time-speed').addEventListener('change', function () {
    engine.timeScale = parseFloat(this.value);
  });
  $('time-scrub').addEventListener('input', function () {
    engine.simYears = 2026 + parseFloat(this.value);
  });

  $('btn-tier-solar').addEventListener('click', function () {
    transitionToTier('solar', 'sun', 42);
    toast('Entering the Solar System tier…');
  });
  $('btn-tier-deep').addEventListener('click', function () {
    transitionToTier('deep', 'sol-marker', 140);
    toast('Crossing into the Local Interstellar Neighborhood…');
  });

  /* --- Buttons: modes, guide, quiz, ladder --------------------------------------------------------------- */

  document.querySelectorAll('.mode-btn').forEach(function (b) {
    b.addEventListener('click', function () { setMode(b.getAttribute('data-mode')); sfx('click'); });
  });

  $('guide-toggle').addEventListener('click', function () {
    els.guide.classList.toggle('hidden');
    renderGuide();
  });
  $('guide-close').addEventListener('click', function () { els.guide.classList.add('hidden'); });
  els.guideSearch.addEventListener('input', renderGuide);

  $('tel-close').addEventListener('click', showTelGear);
  $('tel-toggle').addEventListener('click', function () {
    if (telLastId) showInfo(telLastId);
  });
  // Reading pauses the auto-collapse; leaving the panel restarts it.
  els.telemetry.addEventListener('pointerenter', cancelTelAutoHide);
  els.telemetry.addEventListener('pointerleave', function () {
    if (!els.telemetry.classList.contains('hidden')) scheduleTelAutoHide();
  });

  $('quiz-next').addEventListener('click', function () { startQuiz(); });
  $('quiz-quit').addEventListener('click', function () { setMode('free'); });
  $('quiz-type-go').addEventListener('click', function () { answerQuiz(null, true); });
  els.quizTypeInput.addEventListener('keydown', function (ev) {
    if (ev.key === 'Enter') answerQuiz(null, true);
  });

  $('ladder-quit').addEventListener('click', function () { setMode('free'); });

  /* --- Keyboard ------------------------------------------------------------------------------- */

  document.addEventListener('keydown', function (ev) {
    var tag = (ev.target && ev.target.tagName) || '';
    var typing = tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA';
    if (ev.key === 'Escape') {
      els.guide.classList.add('hidden');
      if (telLastId && !els.telemetry.classList.contains('hidden')) showTelGear();
      else { cancelTelAutoHide(); els.telemetry.classList.add('hidden'); }
      if (mode !== 'free') setMode('free');
      else engine.releaseFocus();
      return;
    }
    if (typing) return;
    if (ev.key === ' ') {
      ev.preventDefault();
      engine.paused = !engine.paused;
      $('btn-pause').textContent = engine.paused ? '▶' : '⏸';
    } else if (ev.key === 'g' || ev.key === 'G') {
      els.guide.classList.toggle('hidden');
      renderGuide();
    } else if (ev.key === 'l' || ev.key === 'L') {
      var t = $('tgl-labels'); t.checked = !t.checked; t.dispatchEvent(new Event('change'));
    } else if (ev.key === 'o' || ev.key === 'O') {
      var t2 = $('tgl-orbits'); t2.checked = !t2.checked; t2.dispatchEvent(new Event('change'));
    } else if (ev.key >= '1' && ev.key <= '4') {
      var idx = parseInt(ev.key, 10) - 1;
      if (mode === 'quiz' && quiz && !quiz.answered && !save.settings.typeMode) {
        var btns = els.quizOptions.querySelectorAll('button');
        if (btns[idx]) btns[idx].click();
      } else if (mode === 'ladder' && ladder && ladder.chain) {
        var btns2 = els.ladderOptions.querySelectorAll('button');
        if (btns2[idx]) btns2[idx].click();
      }
    }
  });

  /* --- Intro -------------------------------------------------------------------------------------- */

  document.querySelectorAll('[data-start]').forEach(function (b) {
    b.addEventListener('click', function () {
      $('intro').classList.add('hidden');
      ensureAudio();
      setMode(b.getAttribute('data-start'));
    });
  });

  /* --- Main loop ----------------------------------------------------------------------------------- */

  // Readiness signal for the native iOS loading overlay (ContentView.swift
  // polls window.__COSMIC_READY__). Set once the engine has rendered its
  // first frame, so the splash hides exactly when the atlas is on screen —
  // not merely when the HTML finished parsing (the 1.4 MB bundle with
  // inlined base64 textures keeps decoding well after that).
  var readySignaled = false;
  function signalReady() {
    if (readySignaled) return;
    readySignaled = true;
    window.__COSMIC_READY__ = true;
  }

  var lastT = performance.now();
  function frame(now) {
    var dt = Math.min(0.05, (now - lastT) / 1000);
    lastT = now;
    engine.update(dt);
    signalReady();

    if (quiz && !quiz.answered) updateQuizTimer(now);

    // Auto tier transitions in free flight
    if (mode === 'free' && now - lastTierSwitch > 4000) {
      var d = engine.camera.position.distanceTo(engine.controls.target);
      if (engine.tier === 'solar' && d > 640) {
        transitionToTier('deep', 'sol-marker', 140);
        toast('Zooming out — crossing into the Local Interstellar Neighborhood…');
      } else if (engine.tier === 'deep') {
        var sol = engine.getWorldPos('sol-marker');
        if (sol && engine.camera.position.distanceTo(sol) < 13) {
          transitionToTier('solar', 'sun', 42);
          toast('Entering the Solar System…');
        }
      }
    }

    els.timeReadout.textContent = engine.simYears.toFixed(1);
    requestAnimationFrame(frame);
  }

  /* --- Init --------------------------------------------------------------------------------------- */

  renderGuideChips();
  renderGuide();
  updateHUD();
  updateTierBadge();
  requestAnimationFrame(frame);
})();
