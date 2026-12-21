/* ============================================================================
   Cosmic Atlas ID — textures.js
   Procedural canvas textures: planets, nebulae, galaxies, glows, rings.
   Everything is generated at runtime (seeded RNG) so the game needs no
   external image assets and works fully offline.
   ============================================================================ */
(function (root) {
  'use strict';

  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = seed + 0x6D2B79F5 | 0;
      var t = Math.imul(seed ^ seed >>> 15, 1 | seed);
      t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
      return ((t ^ t >>> 14) >>> 0) / 4294967296;
    };
  }

  function makeCanvas(w, h) {
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    return c;
  }

  // '#rrggbb' + alpha -> rgba() string
  function rgba(hex, a) {
    var r = parseInt(hex.slice(1, 3), 16);
    var g = parseInt(hex.slice(3, 5), 16);
    var b = parseInt(hex.slice(5, 7), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }

  function blob(ctx, x, y, r, color, alpha) {
    if (r <= 0) return;
    var g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, rgba(color, alpha));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  function toTexture(canvas) {
    var t = new THREE.CanvasTexture(canvas);
    t.wrapS = THREE.RepeatWrapping;
    return t;
  }

  // Real planetary maps (js/textures_real.js) take precedence over the
  // procedural painter. Data URIs decode locally — no network, fully offline.
  function realPlanetTexture(key) {
    var real = root.COSMIC_REAL_TEXTURES;
    if (!real || !real[key] || typeof THREE === 'undefined') return null;
    var img = new Image();
    var t = new THREE.Texture(img);
    img.onload = function () { t.needsUpdate = true; };
    img.src = real[key];
    t.wrapS = THREE.RepeatWrapping;
    return t;
  }

  /* --- Planets ---------------------------------------------------------- */

  var PLANET_PAINT = {
    sun:      { base: '#f7a832', bands: ['#ffb03a', '#e8891a', '#ffd27a'], blotch: ['#e8891a', '#ffd27a'], blotches: 90, seed: 3 },
    mercury:  { base: '#8a8378', bands: [], blotch: ['#6a645a', '#a89f92', '#5a554d'], blotches: 160, seed: 5 },
    venus:    { base: '#d9b06a', bands: ['#e8c98a', '#c99a4a', '#e0bd78'], blotch: ['#c99a4a', '#e8c98a'], blotches: 60, seed: 7 },
    earth:    { base: '#2a5aa8', bands: [], blotch: ['#3a7a3a', '#2a6a4a', '#c8b88a', '#ffffff'], blotches: 70, seed: 11, clouds: true },
    mars:     { base: '#b85a2a', bands: ['#a04a22', '#c86a3a'], blotch: ['#8a3a1a', '#d88a4a', '#6a2a12'], blotches: 90, seed: 13 },
    jupiter:  { base: '#d8b88a', bands: ['#c8a06a', '#e8d0a8', '#b88a5a', '#f0e0c0'], blotch: ['#c8a06a', '#e8d0a8'], blotches: 40, seed: 17, spot: { x: 0.68, y: 0.62, r: 0.09, color: '#c85a2a' } },
    saturn:   { base: '#e0c898', bands: ['#d0b078', '#ecd8a8', '#c8a868'], blotch: ['#d0b078', '#ecd8a8'], blotches: 30, seed: 19 },
    uranus:   { base: '#9ad0d8', bands: ['#8ac0c8', '#a8dde8'], blotch: ['#8ac0c8'], blotches: 20, seed: 23 },
    neptune:  { base: '#3a5ac8', bands: ['#2a4ab0', '#4a6ad8', '#2a3a98'], blotch: ['#4a6ad8', '#2a4ab0'], blotches: 40, seed: 29, spot: { x: 0.4, y: 0.45, r: 0.07, color: '#1a2a78' } },
    pluto:    { base: '#c8a87a', bands: [], blotch: ['#a8885a', '#e0c8a0', '#8a6a4a'], blotches: 70, seed: 31, spot: { x: 0.5, y: 0.4, r: 0.16, color: '#e8d8b8' } },
    eris:     { base: '#c8b8a0', bands: [], blotch: ['#a89880', '#e0d0b8'], blotches: 50, seed: 37 },
    haumea:   { base: '#d8c8b0', bands: [], blotch: ['#b8a890', '#e8dcc8'], blotches: 50, seed: 41 },
    makemake: { base: '#b87a4a', bands: [], blotch: ['#9a5f3a', '#d89a6a'], blotches: 60, seed: 43 },
    ceres:    { base: '#8a8078', bands: [], blotch: ['#6a6058', '#a89f92'], blotches: 80, seed: 47 },
    moon:     { base: '#9a9a9a', bands: [], blotch: ['#7a7a7a', '#b8b8b8', '#6a6a6a'], blotches: 120, seed: 53 },
    europa:   { base: '#e0d0b8', bands: ['#d0bfa8'], blotch: ['#c8a888', '#f0e8d8'], blotches: 60, seed: 59, cracks: true },
    io:       { base: '#e8d05a', bands: [], blotch: ['#d8a83a', '#f0e8a0', '#c85a2a', '#a86a1a'], blotches: 90, seed: 61 },
    ganymede: { base: '#9a8a78', bands: [], blotch: ['#7a6a5a', '#b8a890', '#6a5a4a'], blotches: 100, seed: 67 },
    titan:    { base: '#e8a83a', bands: ['#d8982a', '#f0bc4a'], blotch: ['#d8982a'], blotches: 30, seed: 71 },
    enceladus: { base: '#f0f0f0', bands: [], blotch: ['#d8d8d8', '#ffffff'], blotches: 40, seed: 73 },
    triton:   { base: '#e0b8a0', bands: [], blotch: ['#c89880', '#f0d0b8'], blotches: 60, seed: 79 },
    charon:   { base: '#a89888', bands: [], blotch: ['#8a7a6a', '#c0b0a0', '#7a4a3a'], blotches: 70, seed: 83 },
    callisto: { base: '#6a6258', bands: [], blotch: ['#4a443c', '#8a8278', '#3a352e'], blotches: 150, seed: 89 },
    phobos:   { base: '#7a7268', bands: [], blotch: ['#5a5248', '#9a9288'], blotches: 90, seed: 97 },
    deimos:   { base: '#8a8278', bands: [], blotch: ['#6a6258', '#a8a098'], blotches: 70, seed: 101 },
    mimas:    { base: '#c8c4bc', bands: [], blotch: ['#a8a49c', '#e0dcd4', '#5a564e'], blotches: 130, seed: 103, spot: { x: 0.42, y: 0.45, r: 0.16, color: '#6a665e' } },
    tethys:   { base: '#d8dce0', bands: [], blotch: ['#b8bcc0', '#f0f4f8'], blotches: 60, seed: 107 },
    dione:    { base: '#ccd0d4', bands: [], blotch: ['#acb0b4', '#e8ecf0'], blotches: 70, seed: 109 },
    rhea:     { base: '#c4c8cc', bands: [], blotch: ['#a4a8ac', '#e0e4e8'], blotches: 90, seed: 113 },
    iapetus:  { base: '#b0a898', bands: [], blotch: ['#8a8272', '#d8d0c0', '#3a352c'], blotches: 80, seed: 127 },
    phoebe:   { base: '#5a5248', bands: [], blotch: ['#4a4238', '#6a6258'], blotches: 60, seed: 131 },
    ariel:    { base: '#c8c4bc', bands: [], blotch: ['#a8a49c', '#e0dcd4', '#8a6a5a'], blotches: 70, seed: 137 },
    umbriel:  { base: '#4a463e', bands: [], blotch: ['#3a362e', '#5a564e', '#8a4a3a'], blotches: 60, seed: 139 },
    titania:  { base: '#b8b0a4', bands: [], blotch: ['#98908a', '#d0c8bc', '#7a5a4a'], blotches: 80, seed: 149 },
    oberon:   { base: '#9a9288', bands: [], blotch: ['#7a7268', '#b8b0a4'], blotches: 100, seed: 151 },
    miranda:  { base: '#b0aca4', bands: ['#9a968e', '#c8c4bc'], blotch: ['#8a867e', '#d0ccc4'], blotches: 70, seed: 157 },
    nereid:   { base: '#a89888', bands: [], blotch: ['#8a7a6a', '#c8b8a8'], blotches: 50, seed: 163 },
    vesta:    { base: '#9a948a', bands: [], blotch: ['#7a746a', '#c0bab0', '#5a544a'], blotches: 110, seed: 167, spot: { x: 0.5, y: 0.85, r: 0.1, color: '#e8e4dc' } },
    pallas:   { base: '#7a766e', bands: [], blotch: ['#5a564e', '#9a968e'], blotches: 90, seed: 173 },
    hygiea:   { base: '#5a5852', bands: [], blotch: ['#4a4842', '#6a6862'], blotches: 70, seed: 179 },
    bennu:    { base: '#3a3630', bands: [], blotch: ['#2a2620', '#4a463e'], blotches: 80, seed: 181 },
    ryugu:    { base: '#42403a', bands: [], blotch: ['#32302a', '#52504a'], blotches: 80, seed: 191 },
    psyche:   { base: '#8a8a92', bands: [], blotch: ['#6a6a72', '#aaabb4', '#4a4a52'], blotches: 60, seed: 193 },
    eros:     { base: '#8a7a68', bands: [], blotch: ['#6a5a48', '#aa9a88'], blotches: 90, seed: 197 }
  };

  function planetTexture(key) {
    // Prefer a real NASA-derived map when one exists for this body.
    var real = realPlanetTexture(key);
    if (real) return real;

    var p = PLANET_PAINT[key] || PLANET_PAINT.moon;
    var w = 256, h = 128;
    var c = makeCanvas(w, h);
    var ctx = c.getContext('2d');
    var rng = mulberry32(p.seed * 7919 + 13);

    ctx.fillStyle = p.base;
    ctx.fillRect(0, 0, w, h);

    // Horizontal bands (gas giants)
    if (p.bands && p.bands.length) {
      var y = 0;
      while (y < h) {
        var bh = 4 + rng() * 14;
        ctx.fillStyle = p.bands[Math.floor(rng() * p.bands.length)];
        ctx.globalAlpha = 0.35 + rng() * 0.4;
        ctx.fillRect(0, y, w, bh);
        y += bh;
      }
      ctx.globalAlpha = 1;
    }

    // Blotches (continents, craters, clouds...)
    for (var i = 0; i < p.blotches; i++) {
      var bx = rng() * w, by = rng() * h;
      var br = 3 + rng() * (p.blotches > 80 ? 10 : 22);
      var col = p.blotch[Math.floor(rng() * p.blotch.length)];
      blob(ctx, bx, by, br, col, 0.18 + rng() * 0.35);
    }

    // Clouds for Earth
    if (p.clouds) {
      for (var j = 0; j < 40; j++) {
        blob(ctx, rng() * w, rng() * h, 8 + rng() * 20, '#ffffff', 0.10 + rng() * 0.18);
      }
    }

    // Cracks for Europa
    if (p.cracks) {
      ctx.strokeStyle = 'rgba(160,90,50,0.55)';
      for (var k = 0; k < 26; k++) {
        ctx.lineWidth = 0.6 + rng() * 1.2;
        ctx.beginPath();
        var cx = rng() * w, cy = rng() * h;
        ctx.moveTo(cx, cy);
        for (var s = 0; s < 4; s++) {
          cx += (rng() - 0.5) * 40; cy += (rng() - 0.5) * 20;
          ctx.lineTo(cx, cy);
        }
        ctx.stroke();
      }
    }

    // Feature spot (Great Red Spot, Pluto's heart...)
    if (p.spot) {
      blob(ctx, p.spot.x * w, p.spot.y * h, p.spot.r * w, p.spot.color, 0.85);
      blob(ctx, p.spot.x * w, p.spot.y * h, p.spot.r * w * 0.6, p.spot.color, 0.9);
    }

    // Polar shading
    var grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0, 'rgba(0,0,0,0.35)');
    grad.addColorStop(0.18, 'rgba(0,0,0,0)');
    grad.addColorStop(0.82, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(0,0,0,0.35)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    return toTexture(c);
  }

  /* --- Sprites ------------------------------------------------------------ */

  function glowTexture(color) {
    var s = 64;
    var c = makeCanvas(s, s);
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, rgba(color, 0.9));
    g.addColorStop(0.6, rgba(color, 0.25));
    g.addColorStop(1, rgba(color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    return toTexture(c);
  }

  function silhouetteTexture() {
    var s = 64;
    var c = makeCanvas(s, s);
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(4,6,12,1)');
    g.addColorStop(0.7, 'rgba(4,6,12,0.95)');
    g.addColorStop(1, 'rgba(4,6,12,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    return toTexture(c);
  }

  function beaconTexture() {
    // Flashing navigation-bulb: white core, cyan halo, 4-ray cross flare.
    var s = 128;
    var c = makeCanvas(s, s);
    var ctx = c.getContext('2d');
    var cx = s / 2, cy = s / 2;
    blob(ctx, cx, cy, 60, '#6ee7ff', 0.45);
    blob(ctx, cx, cy, 26, '#9ff2ff', 0.75);
    blob(ctx, cx, cy, 12, '#ffffff', 1);
    // Horizontal flare
    var gh = ctx.createLinearGradient(0, 0, s, 0);
    gh.addColorStop(0, 'rgba(255,255,255,0)');
    gh.addColorStop(0.5, 'rgba(255,255,255,0.95)');
    gh.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gh;
    ctx.fillRect(0, cy - 1.5, s, 3);
    // Vertical flare
    var gv = ctx.createLinearGradient(0, 0, 0, s);
    gv.addColorStop(0, 'rgba(255,255,255,0)');
    gv.addColorStop(0.5, 'rgba(255,255,255,0.95)');
    gv.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gv;
    ctx.fillRect(cx - 1.5, 0, 3, s);
    // Diagonal wisps
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(Math.PI / 4);
    ctx.globalAlpha = 0.5;
    ctx.fillRect(-34, -1, 68, 2);
    ctx.rotate(Math.PI / 2);
    ctx.fillRect(-34, -1, 68, 2);
    ctx.restore();
    return toTexture(c);
  }

  function ringMarkerTexture() {
    var s = 128;
    var c = makeCanvas(s, s);
    var ctx = c.getContext('2d');
    ctx.strokeStyle = 'rgba(110,231,255,0.95)';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s / 2 - 8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(110,231,255,0.35)';
    ctx.lineWidth = 10;
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s / 2 - 8, 0, Math.PI * 2);
    ctx.stroke();
    return toTexture(c);
  }

  function nebulaTexture(palette, seed, opts) {
    opts = opts || {};
    var s = 256;
    var c = makeCanvas(s, s);
    var ctx = c.getContext('2d');
    var rng = mulberry32(seed * 104729 + 7);
    var cx = s / 2, cy = s / 2;

    // Base glow
    for (var i = 0; i < 26; i++) {
      var col = palette[Math.floor(rng() * palette.length)];
      blob(ctx, cx + (rng() - 0.5) * s * 0.7, cy + (rng() - 0.5) * s * 0.7,
           30 + rng() * 70, col, 0.10 + rng() * 0.16);
    }
    // Bright filaments
    for (var j = 0; j < 34; j++) {
      var col2 = palette[Math.floor(rng() * palette.length)];
      blob(ctx, cx + (rng() - 0.5) * s * 0.55, cy + (rng() - 0.5) * s * 0.55,
           8 + rng() * 26, col2, 0.22 + rng() * 0.3);
    }
    // Dark dust lanes
    for (var k = 0; k < 14; k++) {
      blob(ctx, cx + (rng() - 0.5) * s * 0.6, cy + (rng() - 0.5) * s * 0.6,
           12 + rng() * 30, '#000000', 0.20 + rng() * 0.25);
    }
    // Bright core
    blob(ctx, cx, cy, 34, palette[0], 0.5);
    blob(ctx, cx, cy, 16, '#ffffff', 0.35);

    // Ring (planetary nebulae)
    if (opts.ring) {
      ctx.strokeStyle = rgba(palette[0], 0.5);
      ctx.lineWidth = 10;
      ctx.beginPath();
      ctx.arc(cx, cy, 62, 0, Math.PI * 2);
      ctx.stroke();
      ctx.strokeStyle = rgba(palette[1] || palette[0], 0.35);
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(cx, cy, 78, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Dark silhouette (Horsehead / Cone)
    if (opts.dark) {
      ctx.fillStyle = 'rgba(2,2,4,0.85)';
      ctx.beginPath();
      ctx.ellipse(cx - 10, cy + 6, 52, 30, 0.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(cx + 34, cy - 16, 26, 16, 0.5, 0, Math.PI * 2);
      ctx.fill();
    }

    return toTexture(c);
  }

  function galaxyTexture(morphology, palette, seed) {
    var s = 256;
    var c = makeCanvas(s, s);
    var ctx = c.getContext('2d');
    var rng = mulberry32(seed * 15485863 + 3);
    var cx = s / 2, cy = s / 2;
    var main = palette[0], second = palette[1] || palette[0], third = palette[2] || palette[0];

    if (morphology === 'spiral' || morphology === 'whirlpool') {
      // Core
      blob(ctx, cx, cy, 30, '#fff6e8', 0.95);
      blob(ctx, cx, cy, 52, main, 0.55);
      // Arms
      var arms = morphology === 'whirlpool' ? 2 : 3;
      for (var a = 0; a < arms; a++) {
        for (var t = 0; t <= 1.0001; t += 0.03) {
          var ang = a * (Math.PI * 2 / arms) + t * 4.4;
          var r = 12 + t * 100;
          var x = cx + Math.cos(ang) * r;
          var y = cy + Math.sin(ang) * r * 0.82;
          blob(ctx, x, y, 5 + (1 - t) * 9, t < 0.4 ? main : second, 0.16 + (1 - t) * 0.3);
        }
      }
      // Star-forming knots
      for (var k = 0; k < 26; k++) {
        var ang2 = rng() * Math.PI * 2;
        var r2 = 20 + rng() * 90;
        blob(ctx, cx + Math.cos(ang2) * r2, cy + Math.sin(ang2) * r2 * 0.82, 3 + rng() * 5, third, 0.5);
      }
      if (morphology === 'whirlpool') {
        // Companion galaxy
        blob(ctx, cx + 92, cy - 70, 20, main, 0.7);
        blob(ctx, cx + 92, cy - 70, 9, '#fff6e8', 0.8);
      }
    } else if (morphology === 'elliptical') {
      blob(ctx, cx, cy, 78, main, 0.8);
      blob(ctx, cx, cy, 46, '#fff6e8', 0.85);
      blob(ctx, cx, cy, 22, '#ffffff', 0.9);
      // Dust lane (Centaurus A style)
      ctx.fillStyle = 'rgba(60,40,20,0.5)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, 84, 10, 0.35, 0, Math.PI * 2);
      ctx.fill();
    } else if (morphology === 'sombrero') {
      // Bulge
      blob(ctx, cx, cy - 8, 40, '#fff6e8', 0.95);
      blob(ctx, cx, cy - 8, 62, main, 0.5);
      // Disk
      ctx.fillStyle = rgba(second, 0.5);
      ctx.beginPath();
      ctx.ellipse(cx, cy + 10, 110, 16, 0, 0, Math.PI * 2);
      ctx.fill();
      // Dust lane
      ctx.fillStyle = 'rgba(40,26,12,0.75)';
      ctx.beginPath();
      ctx.ellipse(cx, cy + 8, 104, 6, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (morphology === 'tadpole') {
      blob(ctx, cx - 30, cy, 34, '#fff6e8', 0.9);
      blob(ctx, cx - 30, cy, 52, main, 0.5);
      // Tail
      for (var t2 = 0; t2 <= 1.0001; t2 += 0.04) {
        var x2 = cx - 30 + t2 * 130;
        var y2 = cy + Math.sin(t2 * 5) * 16 * t2;
        blob(ctx, x2, y2, 4 + rng() * 7, second, 0.3);
      }
      for (var k2 = 0; k2 < 18; k2++) {
        blob(ctx, cx + rng() * 110, cy + (rng() - 0.5) * 40, 3 + rng() * 5, third, 0.55);
      }
    } else {
      // Irregular (Magellanic Clouds)
      for (var i = 0; i < 40; i++) {
        var col = palette[Math.floor(rng() * palette.length)];
        blob(ctx, cx + (rng() - 0.5) * 150, cy + (rng() - 0.5) * 110, 8 + rng() * 26, col, 0.2 + rng() * 0.3);
      }
      blob(ctx, cx, cy, 40, main, 0.5);
      blob(ctx, cx, cy, 18, '#fff6e8', 0.6);
      for (var k3 = 0; k3 < 20; k3++) {
        blob(ctx, cx + (rng() - 0.5) * 120, cy + (rng() - 0.5) * 90, 2 + rng() * 4, '#ffffff', 0.6);
      }
    }

    return toTexture(c);
  }

  function pointTexture() {
    // Soft round star sprite for point clouds. Without a map, THREE.Points
    // draws hard squares — fine at a distance, blocky up close.
    var s = 32;
    var c = makeCanvas(s, s);
    var ctx = c.getContext('2d');
    var g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.85)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    return toTexture(c);
  }

  function ringTexture() {
    // Radial stripes for Saturn's rings (RingGeometry UVs are planar).
    var s = 256;
    var c = makeCanvas(s, s);
    var ctx = c.getContext('2d');
    var rng = mulberry32(999);
    var cx = s / 2, cy = s / 2;
    ctx.clearRect(0, 0, s, s);
    var tones = ['#d8c8a0', '#c0a878', '#e8dcc0', '#a89060', '#f0e8d0'];
    for (var r = 66; r < 126; r += 2) {
      ctx.strokeStyle = tones[Math.floor(rng() * tones.length)];
      ctx.globalAlpha = 0.25 + rng() * 0.65;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    return toTexture(c);
  }

  var api = {
    planetTexture: planetTexture,
    glowTexture: glowTexture,
    silhouetteTexture: silhouetteTexture,
    beaconTexture: beaconTexture,
    ringMarkerTexture: ringMarkerTexture,
    nebulaTexture: nebulaTexture,
    galaxyTexture: galaxyTexture,
    pointTexture: pointTexture,
    ringTexture: ringTexture
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.CosmicTextures = api;
})(typeof window !== 'undefined' ? window : this);
