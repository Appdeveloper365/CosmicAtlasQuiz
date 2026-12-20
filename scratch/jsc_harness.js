// jsc harness: run Cosmic Atlas ID node-style scripts without Node.js
// Usage: jsc scratch/jsc_harness.js <script>   (run from project root)
var __args = (typeof scriptArguments !== 'undefined') ? scriptArguments : [];

var console = {
  log: function () { print(Array.prototype.join.call(arguments, ' ')); },
  error: function () { print(Array.prototype.join.call(arguments, ' ')); },
  warn: function () { print(Array.prototype.join.call(arguments, ' ')); }
};

var __exitCode = 0;
var process = {
  get exitCode() { return __exitCode; },
  set exitCode(v) { __exitCode = v; },
  exit: function (code) { __exitCode = code; throw { __exit: true }; }
};

function __fail(msg) { throw new Error(msg || 'assertion failed'); }
var assert = {
  ok: function (v, m) { if (!v) __fail(m); },
  strictEqual: function (a, b, m) { if (a !== b) __fail(m || (a + ' !== ' + b)); },
  deepStrictEqual: function (a, b, m) {
    if (JSON.stringify(a) !== JSON.stringify(b)) __fail(m || 'deepStrictEqual mismatch');
  }
};

var module = { exports: null };
function require(p) {
  if (p === 'assert') return assert;
  if (/core\.js$/.test(p)) { load('js/core.js'); return module.exports; }
  if (/data\.js$/.test(p)) { load('js/data.js'); return module.exports; }
  throw new Error('unhandled require: ' + p);
}

try {
  load(__args[0]);
} catch (e) {
  if (e && e.__exit) { /* process.exit called */ }
  else { print('HARNESS ERROR: ' + (e && e.stack ? e.stack : e)); __exitCode = 2; }
}
print('__EXIT_CODE__=' + __exitCode);