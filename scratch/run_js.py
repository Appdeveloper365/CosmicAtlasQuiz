#!/usr/bin/env python3
"""Run a Node-style script under macOS jsc (no Node.js installed).

Resolves relative requires for js/core.js and js/data.js, inlines them,
and wraps everything in an IIFE with shims for require/assert/console/process.

Usage: python3 scratch/run_js.py <script.js>
"""
import pathlib, re, subprocess, sys, tempfile

ROOT = pathlib.Path(__file__).resolve().parent.parent
JSC = "/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc"

def load_source(rel):
    return (ROOT / rel).read_text(encoding="utf-8")

def main():
    target = sys.argv[1]
    target_path = (ROOT / target).resolve()
    # Map every relative require in the target (and deps) to a project file
    sources = {}
    def collect(path):
        text = path.read_text(encoding="utf-8")
        for m in re.finditer(r"""require\(\s*['"]([^'"]+)['"]\s*\)""", text):
            dep = m.group(1)
            if dep == "assert":
                continue
            dep_path = (path.parent / dep).resolve()
            if str(dep_path) not in sources:
                sources[str(dep_path)] = dep_path
                collect(dep_path)
    collect(target_path)

    parts = [
        "(function () {",
        "  var __console = { log: print, error: print, warn: print };",
        "  var __exit = { code: 0 };",
        "  var __process = {",
        "    get exitCode() { return __exit.code; },",
        "    set exitCode(v) { __exit.code = v; },",
        "    exit: function (c) { __exit.code = c; throw { __exit: true }; }",
        "  };",
        "  function __fail(m) { throw new Error(m || 'assertion failed'); }",
        "  var __assert = {",
        "    ok: function (v, m) { if (!v) __fail(m); },",
        "    strictEqual: function (a, b, m) { if (a !== b) __fail(m || (a + ' !== ' + b)); },",
        "    deepStrictEqual: function (a, b, m) {",
        "      if (JSON.stringify(a) !== JSON.stringify(b)) __fail(m || 'deepStrictEqual mismatch');",
        "    }",
        "  };",
        "  var __mods = {};",
        "  function require(p) {",
        "    if (p === 'assert') return __assert;",
        "    var key = String(p);",
        "    if (!__mods[key]) {",
        "      var src = __srcs[key];",
        "      if (!src) throw new Error('unhandled require: ' + key);",
        "      var mod = { exports: null };",
        "      var fn = new Function('require', 'module', 'exports', 'console', 'process', 'window', src);",
        "      fn(require, mod, mod.exports, __console, __process, undefined);",
        "      __mods[key] = mod.exports;",
        "    }",
        "    return __mods[key];",
        "  }",
        "  var __srcs = {",
    ]
    # register sources under both the raw require string and resolved path
    registry = {}
    for resolved, path in sources.items():
        registry[resolved] = path
    # also allow the exact strings used in requires
    for path in [target_path] + list(sources.values()):
        text = path.read_text(encoding="utf-8")
        for m in re.finditer(r"""require\(\s*['"]([^'"]+)['"]\s*\)""", text):
            dep = m.group(1)
            if dep == "assert":
                continue
            registry.setdefault(str((path.parent / dep).resolve()), path.parent / dep)
    for key, path in registry.items():
        if not path.exists():
            continue
        body = path.read_text(encoding="utf-8")
        # escape for JS string embedding via JSON
        parts.append("    %s: %s," % (json_str(key), json_str(body)))
    parts.append("  };")
    parts.append("  try {")
    parts.append("    var __main = new Function('require', 'module', 'exports', 'console', 'process', 'window', %s);" % json_str(load_source(target)))
    parts.append("    var __mod = { exports: null };")
    parts.append("    __main(require, __mod, __mod.exports, __console, __process, undefined);")
    parts.append("  } catch (e) {")
    parts.append("    if (e && e.__exit) { /* process.exit */ }")
    parts.append("    else { print('SCRIPT ERROR: ' + (e && e.stack ? e.stack : e)); __exit.code = 2; }")
    parts.append("  }")
    parts.append("  print('__EXIT_CODE__=' + __exit.code);")
    parts.append("})();")

    with tempfile.NamedTemporaryFile("w", suffix=".js", delete=False, encoding="utf-8") as f:
        f.write("\n".join(parts))
        tmp = f.name
    r = subprocess.run([JSC, tmp], capture_output=True, text=True)
    sys.stdout.write(r.stdout)
    sys.stderr.write(r.stderr)
    pathlib.Path(tmp).unlink()
    # propagate exit code from the __EXIT_CODE__ marker
    m = re.search(r"__EXIT_CODE__=(\d+)", r.stdout)
    sys.exit(int(m.group(1)) if m else (r.returncode or 1))

def json_str(s):
    import json
    return json.dumps(s)

if __name__ == "__main__":
    main()