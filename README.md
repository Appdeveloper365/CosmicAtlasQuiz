# Cosmic Atlas ID

A 3D space identification game spanning the Solar System → Local Interstellar
Neighborhood → Milky Way → Local Group → Cosmic Web / observable universe.
Built as a dependency-light web app (Three.js, vendored locally — works offline).

## Run it

**Easiest:** open `cosmic-atlas-id.html` — a single self-contained build
(everything inlined, zero dependencies). It works double-clicked from disk,
in sandboxed previews, or anywhere else. Regenerate it after editing sources:

```bash
python3 tools/build_single_file.py
```

**Dev version (multi-file):** any static file server works:

```bash
cd cosmic-atlas-id
python3 -m http.server 8000
# open http://localhost:8000
```

Note: `index.html` references sibling files, so it only works when served
over HTTP — opening it directly from disk (or in a file viewer) will show a
dead intro screen. Use `cosmic-atlas-id.html` for that.

## Controls

| Input | Action |
|---|---|
| Drag / scroll / right-drag | Orbit / zoom / pan (OrbitControls) |
| Touch: one-finger drag / pinch | Orbit / zoom (OrbitControls) |
| Click / tap an object (mouse or touch) | Fly to it + generate a Spotter Quiz question about it |
| Field Guide item | Fly to it + open telemetry (browsing path, no question) |
| Zoom far out (Solar tier) | Auto-cross into the Deep Sky tier |
| Zoom into the Sol marker (Deep tier) | Auto-enter the Solar System tier |
| `Space` | Pause / resume time |
| `G` | Field Guide · `L` labels · `O` orbits |
| `1–4` | Answer quiz / ladder options |
| `Esc` | Close panels / release focus / exit mode |

## Game modes

- **Spotter Quiz** — the target renders as a pulsing silhouette. A free clue
  (class · tier · parent) is always shown; buy up to 3 deeper clues at
  escalating point cost. 45-second timer, streak multiplier, optional
  type-the-name mode (alias + typo tolerant). Score, streaks, and per-object
  mastery persist in `localStorage`.
- **Scale Ladder** — start at Europa / the Moon / Proxima / the Orion Nebula
  and zoom outward through every containing structure, naming each one.
  Correct answers advance the camera (including tier crossings); wrong
  answers cost points and you retry the step.
- **Free Fly + Field Guide** — search/filter all objects by tier, click to
  fly to them, and read telemetry: class, parent, real distance, mastery,
  and an accuracy badge.

## Scale engineering (the core trick)

No single linear coordinate system can render a moon orbit and a galaxy
filament without floating-point precision loss, so the atlas uses **two
scene tiers** with compressed distances inside each:

| Tier | Scene | Distance mapping |
|---|---|---|
| Solar System | `sceneSolar` | `6 · AU^0.62` (power law) |
| Deep Sky | `sceneDeep` | `45 · log10(1 + pc)` (logarithmic) |

Deep-sky **direction** comes from real RA/Dec (`raDecToCartesian` in
`js/core.js`); only the **distance** is compressed, monotonically. The Sun
sits at the origin of both tiers, so tier crossings are continuous camera
flights. Moon orbits and planet sizes use "locator" exaggeration by default;
the **True scale** toggle restores true *relative sizes* (distances stay
compressed — the UI says so).

**Accuracy badges** (shown in telemetry): `catalogue` (positions from real
catalogues), `reconstructed` (composite imagery/models, catalogue positions),
`illustrative` (approximate/inferred — e.g. 'Oumuamua's trajectory, the Oort
Cloud, belt populations).

## Project structure

```
cosmic-atlas-id/
├── index.html            UI shell + HUD
├── css/style.css         glassmorphism HUD, responsive
├── js/
│   ├── core.js           pure math + quiz logic (browser + Node, unit-tested)
│   ├── data.js           unified object schema + catalogue + ladders
│   ├── textures_real.js  real NASA-derived maps (inline base64, CC BY 4.0)
│   ├── textures.js       procedural canvas textures (no external assets)
│   ├── engine.js         Three.js tiers, Kepler solar system, deep-sky atlas
│   └── game.js           modes, quiz/ladder controllers, guide, persistence
├── vendor/               three.min.js (r128) + OrbitControls (local)
├── tests/test_core.js    node unit tests for core.js
└── tools/validate_data.js  catalogue schema validator
```

## Adding catalogue shards

Append objects to `OBJECTS` in `js/data.js` following the schema:

```js
{ id: 'my-object', name: 'My Object', aliases: ['MO'], tier: 'milkyway',
  objectClass: 'Emission nebula', parentId: 'milky-way',
  coords: { ra: 5.5, dec: -5.0, distPc: 400 },   // deep tier (RA h, Dec deg, pc)
  // — or for solar tier: orbit: { a: 1.0, e: 0.01, i: 0, period: 1.0, phase: 0 }
  visualTag: 'reconstructed',                     // catalogue | reconstructed | illustrative
  visual: { kind: 'nebula', palette: ['#ff5a3c','#ffb03a'], size: 14, seed: 5 },
  difficulty: 2,                                  // 1-3
  clues: ['clue 1', 'clue 2', 'clue 3'],
  lore: 'One-line field note.' }
```

`visual.kind` options: `planet`/`moon` (texture key), `band`, `shell`,
`probe`, `comet`, `star`, `nebula`, `galaxy`, `cluster`, `blackhole`,
`region`. Then run the validator and tests:

```bash
node tools/validate_data.js
node tests/test_core.js
```

## Data sources & honesty

Seed values are hand-curated approximations from public catalogues
(JPL/SBDB orbital elements, SIMBAD/Gaia subsets, NASA Exoplanet Archive,
NED redshifts) — suitable for identification gameplay, **not** navigation.
Positions of deep-sky objects are real (RA/Dec/distance); the *display*
distances are log-compressed, and nebula/galaxy imagery is procedurally
generated in the style of composite survey images.

**Real planetary texture maps** (Sun, Mercury, Venus, Earth, Mars, Jupiter,
Saturn, Uranus, Neptune, Moon) are derived from the
[Solar System Scope texture set](https://www.solarsystemscope.com/textures/),
which is based on NASA public-domain imagery and licensed
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) — bundled inline
in `js/textures_real.js` at 1024×512. All other bodies use procedural
canvas textures.

## Porting to Unity/Godot

`js/core.js` (coordinate transforms, Kepler solver, scoring, answer
matching) and `js/data.js` (schema + catalogue) are engine-agnostic and
port directly. The tier/compression approach maps to Unity's
floating-origin or Godot's large-world-coordinates patterns.
