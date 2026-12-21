#!/usr/bin/env python3
"""Build a single self-contained cosmic-atlas-id.html from the project sources.

Inlines CSS + all JS (Three.js, OrbitControls, game code) into one HTML file
so it works everywhere: the workspace file viewer (sandboxed iframe, no
network), file://, or any static server. Re-run after editing sources:

    python3 tools/build_single_file.py
"""
import pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent

html = (ROOT / 'index.html').read_text(encoding='utf-8')
css = (ROOT / 'css/style.css').read_text(encoding='utf-8')

# 1. Inline the stylesheet
old_link = '<link rel="stylesheet" href="css/style.css">'
assert old_link in html, 'stylesheet link not found'
html = html.replace(old_link, '<style>\n' + css + '\n</style>')

# 2. Inline every script (in original order)
SCRIPTS = [
    'vendor/three.min.js',
    'vendor/OrbitControls.js',
    'js/core.js',
    'js/data.js',
    'js/textures_real.js',
    'js/textures.js',
    'js/engine.js',
    'js/game.js',
]
for s in SCRIPTS:
    code = (ROOT / s).read_text(encoding='utf-8')
    # Safety: never let a JS payload terminate the script element early.
    code = code.replace('</script', '<\\/script')
    tag = '<script src="%s"></script>' % s
    assert tag in html, 'script tag not found: ' + s
    html = html.replace(tag, '<script>\n' + code + '\n</script>')

# 3. Error surface: report startup failures inside the intro card instead of
#    failing silently (e.g. WebGL unavailable).
handler = (
    '<script>window.addEventListener("error",function(e){'
    'var n=document.getElementById("intro-note");'
    'if(n)n.textContent="Something failed to start: "+(e.message||"unknown error")'
    '+". Please restart the app or use a recent browser with WebGL enabled.";});</script>'
)
html = html.replace('<body>', '<body>\n' + handler, 1)

out = ROOT / 'cosmic-atlas-id.html'
out.write_text(html, encoding='utf-8')
print('built %s (%.0f KB)' % (out, len(html) / 1024))

# Sanity: no external references should remain
for needle in ['src="vendor', 'src="js/', 'href="css/']:
    assert needle not in html, 'external reference remains: ' + needle
print('sanity OK: fully self-contained, no external refs')
