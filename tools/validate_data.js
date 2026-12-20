/* Cosmic Atlas ID — catalogue validator
   Run: node tools/validate_data.js
   Checks every object in js/data.js against the schema documented in README. */
'use strict';

const DATA = require('../js/data.js');

const TIERS = ['solar', 'neighborhood', 'milkyway', 'localgroup', 'cosmicweb'];
const TAGS = ['catalogue', 'reconstructed', 'illustrative'];

let errors = [];
let warnings = [];
function err(msg) { errors.push(msg); }
function warn(msg) { warnings.push(msg); }

const ids = new Set();
DATA.objects.forEach(o => {
  if (!o.id) return err('object missing id: ' + JSON.stringify(o).slice(0, 60));
  if (ids.has(o.id)) err('duplicate id: ' + o.id);
  ids.add(o.id);

  if (!o.name) err(o.id + ': missing name');
  if (!TIERS.includes(o.tier)) err(o.id + ': bad tier "' + o.tier + '"');
  if (!o.objectClass) err(o.id + ': missing objectClass');
  if (!TAGS.includes(o.visualTag)) err(o.id + ': bad visualTag "' + o.visualTag + '"');
  if (![1, 2, 3].includes(o.difficulty)) err(o.id + ': difficulty must be 1-3');
  if (!Array.isArray(o.clues) || o.clues.length < 3) err(o.id + ': needs >= 3 clues');
  if (!o.lore) err(o.id + ': missing lore');
  if (!o.visual || !o.visual.kind) err(o.id + ': missing visual.kind');

  if (o.tier === 'solar') {
    if (!o.orbit) err(o.id + ': solar object missing orbit');
    else if (o.orbit.a < 0 || o.orbit.e < 0 || o.orbit.e >= 1) err(o.id + ': bad orbital elements');
  } else {
    if (!o.coords) err(o.id + ': deep object missing coords');
    else {
      if (!(o.coords.ra >= 0 && o.coords.ra < 24)) err(o.id + ': RA out of range: ' + o.coords.ra);
      if (!(o.coords.dec >= -90 && o.coords.dec <= 90)) err(o.id + ': Dec out of range: ' + o.coords.dec);
      if (!(o.coords.distPc > 0)) err(o.id + ': distPc must be > 0');
    }
  }
});

// Parent references must resolve (or be null for roots)
DATA.objects.forEach(o => {
  if (o.parentId && !ids.has(o.parentId)) err(o.id + ': unknown parentId "' + o.parentId + '"');
});

// Ladders: focus targets must exist, steps well-formed
DATA.ladders.forEach(chain => {
  if (!ids.has(chain.start)) err('ladder ' + chain.id + ': unknown start "' + chain.start + '"');
  if (!chain.steps || !chain.steps.length) err('ladder ' + chain.id + ': no steps');
  chain.steps.forEach((s, i) => {
    if (!ids.has(s.focus)) err('ladder ' + chain.id + ' step ' + i + ': unknown focus "' + s.focus + '"');
    if (!s.question || !s.correct) err('ladder ' + chain.id + ' step ' + i + ': missing question/correct');
    if (!Array.isArray(s.distractors) || s.distractors.length !== 3) err('ladder ' + chain.id + ' step ' + i + ': needs 3 distractors');
    if (s.distractors.includes(s.correct)) err('ladder ' + chain.id + ' step ' + i + ': correct answer duplicated in distractors');
  });
});

// Coverage warnings
const byTier = {};
DATA.objects.forEach(o => { byTier[o.tier] = (byTier[o.tier] || 0) + 1; });
if ((byTier.solar || 0) < 20) warn('solar tier has fewer than 20 objects');
if ((byTier.cosmicweb || 0) < 3) warn('cosmicweb tier has fewer than 3 objects');

console.log('Cosmic Atlas ID — catalogue validation');
console.log('Objects: ' + DATA.objects.length + '  |  Ladders: ' + DATA.ladders.length);
console.log('By tier: ' + Object.entries(byTier).map(([t, n]) => t + '=' + n).join(', '));

if (warnings.length) {
  console.log('\nWarnings:');
  warnings.forEach(w => console.log('  ! ' + w));
}

if (errors.length) {
  console.log('\nErrors (' + errors.length + '):');
  errors.forEach(e => console.log('  ✗ ' + e));
  process.exit(1);
} else {
  console.log('\n✓ Catalogue valid — all schema checks passed.');
}
