// jsc harness body for Cosmic Atlas ID (no Node.js available).
// Set var __TARGET = '<script path>' in a runner file, then load this.
// Run from the project root:  jsc scratch/run_tests.js
var console = {
  log: function () { print(Array.prototype.join.call(arguments, ' ')); },
  error: function () { print(Array.prototype.join.call(arguments, ' ')); },
  warn: function () { print(Array.prototype.join.call(arguments, ' ')); }
};

var __exitState = { code: 0 };
var process = {
  get exitCode() { return __exitState.code; },
  set exitCode(v) { __exitState.code = v; },
  exit: function (code) { __exitState.code = code; throw { __exit: true }; }
};

var __assertImpl = {
  ok: function (v, m) { if (!v) throw new Error(m || 'assertion failed'); },
  strictEqual: function (a, b, m) { if (a !== b) throw new Error(m || (a + ' !== ' + b)); },
  deepStrictEqual: function (a, b, m) {
    if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(m || 'deepStrictEqual mismatch');
  }
};

var module = { exports: {} };
var require = function (p) {
  if (p === 'assert') return __assertImpl;
  if (/core\.js$/.test(p)) { load('js/core.js'); return module.exports; }
  if (/data\.js$/.test(p)) { load('js/data.js'); return module.exports; }
  throw new Error('unhandled require: ' + p);
};

try {
  load(__TARGET);
} catch (e) {
  if (!(e && e.__exit)) {
    print('SCRIPT ERROR: ' + (e && e.stack ? e.stack : e));
    __exitState.code = 2;
  }
}
print('__EXIT_CODE__=' + __exitState.code);