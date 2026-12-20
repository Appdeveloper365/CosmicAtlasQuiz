/* ============================================================================
   Cosmic Atlas ID — engine.js
   Three.js rendering core.

   Scale engineering: two scene tiers (Solar System / Deep Sky) with
   logarithmic + power-law distance compression inside each tier, so a
   moon orbit and a galaxy filament never share one linear coordinate
   system. Tier transitions are camera flights + scene swaps.
   ============================================================================ */
(function () {
  'use strict';

  var Core = window.CosmicCore;
  var DATA = window.COSMIC_DATA;
  var Tex = window.CosmicTextures;

  var _mysteryV = new THREE.Vector3();
  var _msV = new THREE.Vector3();

  // One shared soft-star sprite for every point cloud (see Tex.pointTexture).
  var _pointTex = null;
  function pointTex() { return _pointTex || (_pointTex = Tex.pointTexture()); }

  // How many object labels stay on screen at once (nearest first).
  var LABEL_CAP = 32;

  // Respect prefers-reduced-motion: no pulsing rings or flashing beacon.
  var reducedMotion = !!(window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function Engine(canvas, labelLayer) {
    this.canvas = canvas;
    this.labelLayer = labelLayer;
    this.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.camera = new THREE.PerspectiveCamera(55, 1, 0.05, 9000);
    this.camera.position.set(-34, 28, 78);

    this.sceneSolar = new THREE.Scene();
    this.sceneSolar.background = new THREE.Color(0x010208);
    this.sceneDeep = new THREE.Scene();
    this.sceneDeep.background = new THREE.Color(0x010208);
    this.scene = this.sceneSolar;
    this.tier = 'solar';

    this.controls = new THREE.OrbitControls(this.camera, canvas);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.4;
    this.controls.maxDistance = 900;

    this.simYears = 2026.0;
    this.timeScale = 0.05;   // years per real second
    this.paused = false;

    this.objects = {};       // id -> entry
    this.pickables = [];
    this.orbitLines = [];
    this.regionMeshes = [];  // translucent region shells (fade near camera)
    this.tweens = [];
    this.focusId = null;
    this.prevFocusPos = null;
    this.mysteryId = null;
    this.settings = { labels: true, orbits: true, trueScale: false };
    this.elapsed = 0;

    // Card-aware view shift: while a quiz/ladder card is open the rendered
    // view is offset so the mystery object lands in the free screen area
    // instead of hiding behind the card. Applied via camera view offset, so
    // labels, the reticle and click picking all stay consistent.
    this.viewShift = { x: 0, y: 0 };
    this.viewShiftApplied = false;
    this._appliedX = 0; this._appliedY = 0;
    this._appliedW = 0; this._appliedH = 0;

    this.raycaster = new THREE.Raycaster();

    this.buildBackgrounds();
    this.buildSolar();
    this.buildDeep();
    this.resize();
    var self = this;
    window.addEventListener('resize', function () { self.resize(); });
  }

  /* --- Registration & labels -------------------------------------------- */

  Engine.prototype.registerObject = function (o, node, entry) {
    entry = entry || {};
    entry.data = o;
    entry.node = node;
    entry.tierGroup = (o.tier === 'solar') ? 'solar' : 'deep';
    node.userData.entryId = o.id;
    this.objects[o.id] = entry;
    if (entry.pickable !== false) this.pickables.push(node);
    if (o.name) {
      entry.labelEl = this.makeLabel(o);
    }
    return entry;
  };

  Engine.prototype.makeLabel = function (o) {
    var el = document.createElement('div');
    el.className = 'obj-label';
    el.textContent = o.name;
    this.labelLayer.appendChild(el);
    return el;
  };

  Engine.prototype.getEntry = function (id) { return this.objects[id]; };

  Engine.prototype.getWorldPos = function (id) {
    var e = this.objects[id];
    if (!e) return null;
    var v = new THREE.Vector3();
    e.node.getWorldPosition(v);
    if (e.labelOffset) v.add(e.labelOffset);
    return v;
  };

  /* --- Backgrounds -------------------------------------------------------- */

  function starfield(scene, count, rMin, rMax, size) {
    var geo = new THREE.BufferGeometry();
    var pos = new Float32Array(count * 3);
    var col = new Float32Array(count * 3);
    var c = new THREE.Color();
    for (var i = 0; i < count; i++) {
      var v = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
      if (v.lengthSq() < 1e-4) v.set(1, 0, 0);
      v.normalize().multiplyScalar(rMin + Math.random() * (rMax - rMin));
      pos[i * 3] = v.x; pos[i * 3 + 1] = v.y; pos[i * 3 + 2] = v.z;
      var t = Math.random();
      if (t < 0.6) c.setHSL(0.6, 0.35, 0.72 + Math.random() * 0.25);
      else if (t < 0.85) c.setHSL(0.09, 0.55, 0.68);
      else c.setHSL(0.0, 0.65, 0.62);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    var mat = new THREE.PointsMaterial({
      size: size, vertexColors: true, sizeAttenuation: true,
      map: pointTex(), blending: THREE.AdditiveBlending,
      transparent: true, opacity: 0.9, depthWrite: false
    });
    scene.add(new THREE.Points(geo, mat));
  }

  Engine.prototype.buildBackgrounds = function () {
    starfield(this.sceneSolar, 2500, 1300, 2600, 2.2);
    starfield(this.sceneDeep, 3500, 1600, 3400, 3.0);

    // Milky Way band: points pulled toward the galactic plane, denser
    // toward the galactic center direction. (Illustrative backdrop.)
    var gc = Core.raDecToCartesian(17.761, -29.01, 1);
    var gcDir = new THREE.Vector3(gc.x, gc.y, gc.z).normalize();
    var planeN = new THREE.Vector3().crossVectors(gcDir, new THREE.Vector3(0, 1, 0)).normalize();
    var count = 7000;
    var geo = new THREE.BufferGeometry();
    var pos = new Float32Array(count * 3);
    var col = new Float32Array(count * 3);
    var c = new THREE.Color();
    var placed = 0, guard = 0;
    while (placed < count && guard++ < count * 30) {
      var u = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1);
      if (u.lengthSq() < 1e-4) continue;
      u.normalize();
      var ang = Math.acos(Math.max(-1, Math.min(1, u.dot(gcDir))));
      if (Math.random() > 0.22 + 0.78 * Math.exp(-ang / 0.55)) continue;
      // Pull toward the galactic plane
      u.addScaledVector(planeN, -u.dot(planeN) * 0.92).normalize();
      var r = 750 + Math.random() * 1700;
      pos[placed * 3] = u.x * r; pos[placed * 3 + 1] = u.y * r; pos[placed * 3 + 2] = u.z * r;
      if (ang < 0.5) c.setHSL(0.09, 0.6, 0.7);
      else c.setHSL(0.6, 0.3, 0.72);
      col[placed * 3] = c.r; col[placed * 3 + 1] = c.g; col[placed * 3 + 2] = c.b;
      placed++;
    }
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    var mat = new THREE.PointsMaterial({
      size: 2.6, vertexColors: true, sizeAttenuation: true,
      map: pointTex(), blending: THREE.AdditiveBlending,
      transparent: true, opacity: 0.75, depthWrite: false
    });
    this.sceneDeep.add(new THREE.Points(geo, mat));
  };

  /* --- Solar System tier --------------------------------------------------- */

  Engine.prototype.makeOrbitLine = function (el, color) {
    var pts = [];
    var a = el.a, e = el.e || 0, inc = (el.i || 0) * Math.PI / 180;
    for (var k = 0; k <= 128; k++) {
      var nu = k / 128 * Math.PI * 2;
      var r = a * (1 - e * e) / (1 + e * Math.cos(nu));
      var d = Core.compressSolarDistance(r);
      var x = d * Math.cos(nu), y = d * Math.sin(nu);
      pts.push(new THREE.Vector3(x, y * Math.cos(inc), y * Math.sin(inc)));
    }
    var geo = new THREE.BufferGeometry().setFromPoints(pts);
    var line = new THREE.Line(geo, new THREE.LineBasicMaterial({
      color: color || 0x3d5a8a, transparent: true, opacity: 0.55
    }));
    this.orbitLines.push(line);
    return line;
  };

  Engine.prototype.makeCircleLine = function (radius, color) {
    var pts = [];
    for (var k = 0; k <= 64; k++) {
      var ang = k / 64 * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(ang) * radius, 0, Math.sin(ang) * radius));
    }
    var geo = new THREE.BufferGeometry().setFromPoints(pts);
    var line = new THREE.Line(geo, new THREE.LineBasicMaterial({
      color: color || 0x8899bb, transparent: true, opacity: 0.5
    }));
    this.orbitLines.push(line);
    return line;
  };

  Engine.prototype.buildSolar = function () {
    var self = this;
    var scene = this.sceneSolar;
    var byId = {};
    DATA.objects.forEach(function (o) { byId[o.id] = o; });

    scene.add(new THREE.AmbientLight(0x445577, 0.55));

    // Sun
    var sunData = byId['sun'];
    var sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(6, 48, 32),
      new THREE.MeshBasicMaterial({ map: Tex.planetTexture('sun') })
    );
    scene.add(sunMesh);
    scene.add(new THREE.PointLight(0xfff2d8, 1.7, 0, 0));
    var sunGlow = new THREE.Sprite(new THREE.SpriteMaterial({
      map: Tex.glowTexture('#ffcf7a'), transparent: true, opacity: 0.85, depthWrite: false
    }));
    sunGlow.scale.set(32, 32, 1);
    scene.add(sunGlow);
    this.registerObject(sunData, sunMesh, {
      surface: sunMesh, radius: 6, trueRadius: 6, parentId: null
    });

    var moonIndex = {};

    DATA.objects.forEach(function (o) {
      if (o.tier !== 'solar' || o.id === 'sun') return;
      var v = o.visual || {};

      if (v.kind === 'band') { self.buildBand(o); return; }
      if (v.kind === 'shell') { self.buildShell(o); return; }

      var radius = v.radius || 1;
      var parent = o.parentId && byId[o.parentId];
      var isMoon = parent && parent.id !== 'sun';

      // Node: Group for planets (holds surface + moons), Mesh for moons.
      var node, surface;
      if (isMoon) {
        surface = new THREE.Mesh(
          new THREE.SphereGeometry(radius, 32, 24),
          new THREE.MeshStandardMaterial({ map: Tex.planetTexture(v.texture || 'moon'), roughness: 0.95, metalness: 0.02 })
        );
        node = surface;
      } else {
        node = new THREE.Group();
        surface = new THREE.Mesh(
          new THREE.SphereGeometry(radius, 40, 28),
          new THREE.MeshStandardMaterial({ map: Tex.planetTexture(v.texture || 'moon'), roughness: 0.9, metalness: 0.05 })
        );
        node.add(surface);
        scene.add(node);
        // Orbit line (scene-level, ecliptic frame)
        if (o.orbit && o.orbit.a > 0) {
          var line = self.makeOrbitLine(o.orbit);
          scene.add(line);
        }
        // Saturn's rings
        if (v.rings) {
          var ring = new THREE.Mesh(
            new THREE.RingGeometry(radius * 1.35, radius * 2.3, 64),
            new THREE.MeshBasicMaterial({ map: Tex.ringTexture(), side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
          );
          ring.rotation.x = -Math.PI / 2.4;
          surface.add(ring);
        }
        // Comet / probe glow
        if (v.kind === 'comet' || v.kind === 'probe') {
          var glow = new THREE.Sprite(new THREE.SpriteMaterial({
            map: Tex.glowTexture(v.color || '#cfe8ff'), transparent: true, opacity: 0.7, depthWrite: false
          }));
          glow.scale.set(radius * 5, radius * 5, 1);
          surface.add(glow);
        }
      }

      var entry = {
        surface: surface, radius: radius,
        trueRadius: v.trueRadius || radius * 0.1,
        parentId: o.parentId || 'sun'
      };

      if (isMoon) {
        var pEntry = self.objects[parent.id];
        var idx = moonIndex[parent.id] = (moonIndex[parent.id] || 0) + 1;
        entry.moonOrbitRadius = (pEntry.radius || 1) + 1.1 + idx * 0.85;
        pEntry.node.add(node);
        var mLine = self.makeCircleLine(entry.moonOrbitRadius, 0x5a6f9a);
        pEntry.node.add(mLine);
        node.position.set(entry.moonOrbitRadius, 0, 0);
      }

      self.registerObject(o, node, entry);
    });

    this.updateSolarPositions();
  };

  Engine.prototype.buildBand = function (o) {
    var v = o.visual;
    var count = v.count || 2000;
    var pos = new Float32Array(count * 3);
    for (var i = 0; i < count; i++) {
      var au = v.inner + Math.random() * (v.outer - v.inner);
      var ang = Math.random() * Math.PI * 2;
      var d = Core.compressSolarDistance(au) * (0.97 + Math.random() * 0.06);
      pos[i * 3] = Math.cos(ang) * d;
      pos[i * 3 + 1] = (Math.random() - 0.5) * (v.thickness || 2);
      pos[i * 3 + 2] = Math.sin(ang) * d;
    }
    var geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    var mat = new THREE.PointsMaterial({
      size: v.pointSize || 0.5, color: new THREE.Color(v.color || '#b8a88f'),
      map: pointTex(), blending: THREE.AdditiveBlending,
      transparent: true, opacity: 0.8, depthWrite: false
    });
    var pts = new THREE.Points(geo, mat);
    this.sceneSolar.add(pts);
    // Invisible anchor at the band's mid-radius for label + fly-to.
    var anchor = new THREE.Object3D();
    anchor.position.set(Core.compressSolarDistance((v.inner + v.outer) / 2), 0, 0);
    this.sceneSolar.add(anchor);
    this.registerObject(o, anchor, { radius: 26, pickable: false, extraNodes: [pts] });
  };

  Engine.prototype.buildShell = function (o) {
    var v = o.visual;
    var r = Core.compressSolarDistance(v.radiusAU);
    var node;
    if (v.points) {
      var count = 1500;
      var pos = new Float32Array(count * 3);
      for (var i = 0; i < count; i++) {
        var dir = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
        var rr = r * (0.92 + Math.random() * 0.16);
        pos[i * 3] = dir.x * rr; pos[i * 3 + 1] = dir.y * rr; pos[i * 3 + 2] = dir.z * rr;
      }
      var geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      node = new THREE.Points(geo, new THREE.PointsMaterial({
        size: 1.6, color: new THREE.Color(v.color),
        map: pointTex(), blending: THREE.AdditiveBlending,
        transparent: true, opacity: v.opacity * 2.2, depthWrite: false
      }));
      this.sceneSolar.add(node);
      this.registerObject(o, node, { radius: r, pickable: false, labelOffset: new THREE.Vector3(0, r, 0) });
    } else {
      node = new THREE.Mesh(
        new THREE.SphereGeometry(r, 40, 28),
        new THREE.MeshBasicMaterial({
          color: new THREE.Color(v.color), wireframe: true,
          transparent: true, opacity: v.opacity, depthWrite: false
        })
      );
      this.sceneSolar.add(node);
      this.registerObject(o, node, { radius: r, pickable: false, labelOffset: new THREE.Vector3(0, r, 0) });
    }
  };

  Engine.prototype.updateSolarPositions = function () {
    var self = this;
    Object.keys(this.objects).forEach(function (id) {
      var e = self.objects[id];
      var o = e.data;
      if (o.tier !== 'solar' || !o.orbit || !o.orbit.a) return;
      if (o.visual && (o.visual.kind === 'band' || o.visual.kind === 'shell')) return;
      var p = Core.keplerPosition(o.orbit, self.simYears);
      var r = Math.max(p.r, 1e-6);
      if (e.parentId && e.parentId !== 'sun') {
        // Moon: direction from Kepler, radius from locator scale.
        var mr = e.moonOrbitRadius || 2;
        e.node.position.set(p.x / r * mr, p.y / r * mr, p.z / r * mr);
      } else {
        var d = Core.compressSolarDistance(r);
        e.node.position.set(p.x / r * d, p.y / r * d, p.z / r * d);
      }
    });
  };

  /* --- Deep Sky tier -------------------------------------------------------- */

  Engine.prototype.deepPosition = function (o) {
    var p = Core.raDecToCartesian(o.coords.ra, o.coords.dec, 1);
    var d = Core.compressDeepDistance(o.coords.distPc);
    return new THREE.Vector3(p.x * d, p.y * d, p.z * d);
  };

  Engine.prototype.buildDeep = function () {
    var self = this;
    var scene = this.sceneDeep;
    var byId = {};
    DATA.objects.forEach(function (o) { byId[o.id] = o; });

    // "You are here" marker: the Sun at the origin of the deep tier.
    var solData = {
      id: 'sol-marker', name: 'Sol (you are here)', aliases: [], tier: 'neighborhood',
      objectClass: 'G-type main-sequence star', parentId: 'local-bubble',
      coords: { ra: 0, dec: 0, distPc: 0.001 },
      visualTag: 'catalogue', visual: { kind: 'star' }, difficulty: 1,
      clues: [], lore: 'Home. Zoom in to enter the Solar System tier.'
    };
    var solSprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: Tex.glowTexture('#ffe9a8'), transparent: true, depthWrite: false,
      blending: THREE.AdditiveBlending
    }));
    solSprite.scale.set(7, 7, 1);
    scene.add(solSprite);
    this.registerObject(solData, solSprite, {
      radius: 3.5, isSolMarker: true, minPx: 7, spriteScale: true, baseScale: 7
    });

    DATA.objects.forEach(function (o) {
      if (o.tier === 'solar') return;
      var v = o.visual || {};
      var node = null;
      var entry = { radius: v.size || 4, pickable: true };

      if (v.kind === 'star') {
        node = new THREE.Sprite(new THREE.SpriteMaterial({
          map: Tex.glowTexture(v.color || '#ffe9a8'), transparent: true,
          depthWrite: false, blending: THREE.AdditiveBlending
        }));
        node.scale.set(v.size || 3, v.size || 3, 1);
      } else if (v.kind === 'nebula') {
        node = new THREE.Sprite(new THREE.SpriteMaterial({
          map: Tex.nebulaTexture(v.palette, v.seed || 1, v), transparent: true,
          opacity: 0.92, depthWrite: false
        }));
        node.scale.set(v.size || 14, v.size || 14, 1);
        node.material.rotation = Math.random() * Math.PI * 2;
      } else if (v.kind === 'galaxy') {
        node = new THREE.Sprite(new THREE.SpriteMaterial({
          map: Tex.galaxyTexture(v.morphology, v.palette, v.seed || 1), transparent: true,
          opacity: 0.95, depthWrite: false
        }));
        node.scale.set(v.size || 20, v.size || 20, 1);
        node.material.rotation = Math.random() * Math.PI * 2;
      } else if (v.kind === 'cluster') {
        var count = v.count || 100;
        var pos = new Float32Array(count * 3);
        var col = new Float32Array(count * 3);
        var c = new THREE.Color();
        var spread = (v.size || 8) / 2;
        for (var i = 0; i < count; i++) {
          var dir = new THREE.Vector3(Math.random() * 2 - 1, Math.random() * 2 - 1, Math.random() * 2 - 1).normalize();
          var rr = spread * Math.pow(Math.random(), 0.5);
          pos[i * 3] = dir.x * rr; pos[i * 3 + 1] = dir.y * rr; pos[i * 3 + 2] = dir.z * rr;
          c.set(v.palette[Math.floor(Math.random() * v.palette.length)]);
          col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
        }
        var geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
        geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
        node = new THREE.Points(geo, new THREE.PointsMaterial({
          size: 1.1, vertexColors: true,
          map: pointTex(), blending: THREE.AdditiveBlending,
          transparent: true, opacity: 0.95, depthWrite: false
        }));
        entry.pickable = false;
      } else if (v.kind === 'blackhole') {
        node = new THREE.Group();
        var dark = new THREE.Sprite(new THREE.SpriteMaterial({
          map: Tex.silhouetteTexture(), transparent: true, depthWrite: false
        }));
        dark.scale.set(v.size || 6, v.size || 6, 1);
        node.add(dark);
        var acc = new THREE.Sprite(new THREE.SpriteMaterial({
          map: Tex.glowTexture(v.color || '#ffb03a'), transparent: true, opacity: 0.8,
          depthWrite: false, blending: THREE.AdditiveBlending
        }));
        acc.scale.set((v.size || 6) * 1.7, (v.size || 6) * 1.7, 1);
        node.add(acc);
      } else if (v.kind === 'region') {
        node = self.buildRegion(o, v);
        entry.radius = v.size || 20;
      }

      if (!node) return;
      node.position.copy(self.deepPosition(o));
      scene.add(node);
      // Minimum screen-space size: distant deep-sky objects get scaled up
      // just enough to stay ~9px on screen instead of shrinking to a
      // sub-pixel speck (textures are 256px soft blobs, so upscaling a
      // few pixels is visually free). Regions are excluded — they are
      // already large and get the proximity fade instead.
      if (v.kind !== 'region') {
        entry.minPx = 9;
        if (node.isSprite) { entry.spriteScale = true; entry.baseScale = node.scale.x; }
        else entry.baseScale = 1;
      }
      self.registerObject(o, node, entry);
    });
  };

  Engine.prototype.buildRegion = function (o, v) {
    var size = v.size || 20;
    var color = new THREE.Color(v.color || '#7ad9ff');
    var node = null;

    if (v.shape === 'sphere') {
      node = new THREE.Mesh(
        new THREE.SphereGeometry(size, 36, 24),
        new THREE.MeshBasicMaterial({
          color: color, transparent: true, opacity: v.opacity || 0.05,
          side: THREE.FrontSide, depthWrite: false
        })
      );
    } else if (v.shape === 'ellipsoid') {
      node = new THREE.Mesh(
        new THREE.SphereGeometry(size, 36, 24),
        new THREE.MeshBasicMaterial({
          color: color, transparent: true, opacity: v.opacity || 0.06,
          side: THREE.FrontSide, depthWrite: false
        })
      );
      node.scale.set(1.15, 0.62, 0.85);
    } else if (v.shape === 'box') {
      node = new THREE.Mesh(
        new THREE.BoxGeometry(size, size * 0.3, size * 0.5),
        new THREE.MeshBasicMaterial({
          color: color, transparent: true, opacity: v.opacity || 0.08,
          depthWrite: false
        })
      );
    } else if (v.shape === 'wireframe') {
      node = new THREE.Mesh(
        new THREE.SphereGeometry(size, 48, 32),
        new THREE.MeshBasicMaterial({
          color: color, wireframe: true, transparent: true,
          opacity: v.opacity || 0.1, depthWrite: false
        })
      );
    } else if (v.shape === 'cluster-of-galaxies') {
      node = new THREE.Group();
      var count = v.count || 50;
      var spread = size / 2;
      var rng = (function () { var s = 12345; return function () { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; })();
      for (var i = 0; i < count; i++) {
        var dir = new THREE.Vector3(rng() * 2 - 1, rng() * 2 - 1, rng() * 2 - 1).normalize();
        var rr = spread * Math.pow(rng(), 0.6);
        var g = new THREE.Sprite(new THREE.SpriteMaterial({
          map: Tex.galaxyTexture(rng() > 0.5 ? 'spiral' : 'elliptical', ['#bcd8ff', '#ffe9c8', '#7ab8ff'], Math.floor(rng() * 1000)),
          transparent: true, opacity: 0.85, depthWrite: false
        }));
        var gs = 2.5 + rng() * 3.5;
        g.scale.set(gs, gs, 1);
        g.position.set(dir.x * rr, dir.y * rr, dir.z * rr);
        node.add(g);
      }
      var halo = new THREE.Mesh(
        new THREE.SphereGeometry(spread, 24, 16),
        new THREE.MeshBasicMaterial({
          color: color, transparent: true, opacity: 0.04,
          side: THREE.FrontSide, depthWrite: false
        })
      );
      node.add(halo);
    }
    // Track every translucent shell in the region so the proximity fade
    // can dim it as the camera approaches (front faces only: drawing both
    // sides doubled the muddy veil when regions overlap).
    if (node) {
      var self = this;
      node.traverse(function (obj) {
        if (obj.isMesh && obj.material) {
          self.regionMeshes.push({
            mesh: obj, mat: obj.material,
            base: obj.material.opacity, r: size
          });
        }
      });
    }
    return node;
  };

  /* --- Visibility passes ------------------------------------------------------ */

  // Keep deep-sky objects at least minPx tall on screen regardless of
  // camera distance. Screen px per world unit at distance d is
  // h / (2 d tan(fov/2)), so required scale = minPx * d * 2 tan(fov/2) / h.
  Engine.prototype.updateMinScales = function () {
    if (this.tier !== 'deep') return;
    var h = this.canvas.clientHeight || window.innerHeight;
    if (!h) return;
    var k = 2 * Math.tan(this.camera.fov * Math.PI / 360) / h;
    var self = this;
    Object.keys(this.objects).forEach(function (id) {
      var e = self.objects[id];
      if (!e.minPx || e.tierGroup !== 'deep') return;
      e.node.getWorldPosition(_msV);
      var need = e.minPx * _msV.distanceTo(self.camera.position) * k;
      var s = Math.max(e.baseScale || 1, need);
      if (e.spriteScale) e.node.scale.set(s, s, 1);
      else e.node.scale.setScalar(s);
    });
  };

  // Fade translucent region shells out as the camera approaches or enters
  // them, so the objects *inside* the region stay clearly visible; from
  // afar the boundary is still fully drawn.
  Engine.prototype.updateRegionFade = function () {
    for (var i = 0; i < this.regionMeshes.length; i++) {
      var rf = this.regionMeshes[i];
      rf.mesh.getWorldPosition(_msV);
      var d = _msV.distanceTo(this.camera.position);
      var f = Math.min(1, Math.max(0, d / (rf.r * 0.85)));
      rf.mat.opacity = rf.base * f;
      rf.mesh.visible = f > 0.03;
    }
  };

  /* --- Camera, tiers, focus ------------------------------------------------- */

  Engine.prototype.setTier = function (t) {
    this.tier = t;
    this.scene = (t === 'solar') ? this.sceneSolar : this.sceneDeep;
    this.controls.minDistance = (t === 'solar') ? 0.4 : 1.5;
    this.controls.maxDistance = (t === 'solar') ? 900 : 2600;
    this.focusId = null;
    this.prevFocusPos = null;
  };

  Engine.prototype.tweenCamera = function (toPos, toTarget, duration) {
    this.tweens.length = 0;
    this.tweens.push({
      t: 0, duration: duration || 2.2,
      fromPos: this.camera.position.clone(), toPos: toPos.clone(),
      fromTarget: this.controls.target.clone(), toTarget: toTarget.clone()
    });
  };

  Engine.prototype.flyTo = function (id, opts) {
    opts = opts || {};
    var e = this.objects[id];
    if (!e) return;
    var target = this.getWorldPos(id);
    var dist = opts.distance || Math.max((e.radius || 3) * 4.5, 6);
    var dir = this.camera.position.clone().sub(target);
    if (dir.lengthSq() < 1e-6) dir.set(0.3, 0.45, 1);
    dir.normalize();
    var dest = target.clone().add(dir.multiplyScalar(dist));
    this.tweenCamera(dest, target, opts.duration || 2.2);
    this.focusId = id;
    this.prevFocusPos = target.clone();
  };

  Engine.prototype.releaseFocus = function () {
    this.focusId = null;
    this.prevFocusPos = null;
  };

  Engine.prototype.setTrueScale = function (on) {
    var self = this;
    this.settings.trueScale = on;
    Object.keys(self.objects).forEach(function (id) {
      var e = self.objects[id];
      if (e.surface && e.trueRadius && e.radius) {
        var s = on ? (e.trueRadius / e.radius) : 1;
        e.surface.scale.setScalar(Math.max(s, 0.004));
      }
    });
  };

  Engine.prototype.setOrbitsVisible = function (on) {
    this.settings.orbits = on;
    this.orbitLines.forEach(function (l) { l.visible = on; });
  };

  /* --- Mystery (quiz silhouette) -------------------------------------------- */

  Engine.prototype.setMystery = function (id, on) {
    var e = this.objects[id];
    if (!e) return;
    if (on) {
      this.mysteryId = id;
      // The real object stays fully visible: identification is about the
      // object itself and its surrounding landmarks, not a hidden
      // silhouette. The beacon / reticle mark which object is
      // in question.
      // Attach to the TARGET's tier scene, not this.scene: tier switches
      // happen ~360ms later in transitionToTier, and indicators parented
      // to the wrong scene would never render.
      var grp = new THREE.Group();
      var grpScene = (e.data.tier === 'solar') ? this.sceneSolar : this.sceneDeep;
      grpScene.add(grp);
      e.mysteryGroup = grp;
      e.node.getWorldPosition(grp.position);

      // Flashing beacon bulb so the mystery object is unmistakable.
      // depthTest off + high renderOrder: always drawn on top of the
      // silhouette disc and any geometry in front of it.
      var beacon = new THREE.Sprite(new THREE.SpriteMaterial({
        map: Tex.beaconTexture(), transparent: true, depthWrite: false,
        depthTest: false, blending: THREE.AdditiveBlending
      }));
      beacon.renderOrder = 999;
      var bs = Math.max((e.radius || 3) * 1.6, 4);
      beacon.scale.set(bs, bs, 1);
      grp.add(beacon);
      e.mysteryBeacon = beacon;
      e.mysteryBeaconBase = bs;
      // Suppress the name label while the question is live (no free
      // answers) — but never hide the object itself.
      e.labelMystery = true;
    } else {
      if (e.mysteryGroup && e.mysteryGroup.parent) e.mysteryGroup.parent.remove(e.mysteryGroup);
      e.mysteryBeacon = null; e.mysteryBeaconBase = 0;
      e.mysteryGroup = null;
      e.labelMystery = false;
      if (e.labelEl) { e.labelEl.textContent = e.data.name; e.labelEl.classList.remove('mystery'); }
      if (this.mysteryId === id) this.mysteryId = null;
    }
  };

  /* --- Picking ---------------------------------------------------------------- */

  Engine.prototype.pick = function (clientX, clientY) {
    var rect = this.canvas.getBoundingClientRect();
    var mouse = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(mouse, this.camera);
    var hits = this.raycaster.intersectObjects(this.pickables, true);
    for (var i = 0; i < hits.length; i++) {
      var obj = hits[i].object;
      while (obj && !obj.userData.entryId) obj = obj.parent;
      if (!obj) continue;
      var e = this.objects[obj.userData.entryId];
      if (e && e.tierGroup === this.tier) return obj.userData.entryId;
    }
    return null;
  };

  /* --- Labels ------------------------------------------------------------------ */

  Engine.prototype.updateLabels = function () {
    var w = this.canvas.clientWidth || window.innerWidth;
    var h = this.canvas.clientHeight || window.innerHeight;
    var v = new THREE.Vector3();
    var self = this;
    // Two passes: project everything eligible, then keep the nearest
    // LABEL_CAP so distant labels never pile into an unreadable jumble.
    var candidates = [];
    Object.keys(this.objects).forEach(function (id) {
      var e = self.objects[id];
      if (!e.labelEl) return;
      var el = e.labelEl;
      if (e.labelMystery) { el.style.display = 'none'; return; }
      var always = (id === self.mysteryId || id === self.focusId);
      if (e.tierGroup !== self.tier || (!self.settings.labels && !always)) {
        el.style.display = 'none';
        return;
      }
      e.node.getWorldPosition(v);
      if (e.labelOffset) v.add(e.labelOffset);
      var dist = v.distanceTo(self.camera.position);
      var maxD = e.labelRange || (e.tierGroup === 'solar' ? 520 : 1000);
      if (dist > maxD && !always) { el.style.display = 'none'; return; }
      v.project(self.camera);
      if (v.z > 1 || v.z < -1) { el.style.display = 'none'; return; }
      candidates.push({
        el: el, dist: dist, maxD: maxD, always: always,
        x: (v.x * 0.5 + 0.5) * w, y: (-v.y * 0.5 + 0.5) * h
      });
    });
    candidates.sort(function (a, b) { return a.dist - b.dist; });
    var shown = 0;
    candidates.forEach(function (c) {
      var visible = c.always || shown < LABEL_CAP;
      if (visible && !c.always) shown++;
      if (!visible) { c.el.style.display = 'none'; return; }
      c.el.style.display = 'block';
      c.el.style.transform = 'translate(-50%,-140%) translate(' + c.x.toFixed(1) + 'px,' + c.y.toFixed(1) + 'px)';
      var fade = c.dist > c.maxD * 0.6 ? Math.max(0.25, 1 - (c.dist - c.maxD * 0.6) / (c.maxD * 0.4)) : 1;
      c.el.style.opacity = c.always ? 1 : fade.toFixed(2);
    });

    // Screen-space targeting reticle locked onto the mystery object
    var ret = document.getElementById('reticle');
    if (ret) {
      var me2 = self.mysteryId ? self.objects[self.mysteryId] : null;
      if (me2) {
        var rv = new THREE.Vector3();
        me2.node.getWorldPosition(rv);
        rv.project(self.camera);
        if (rv.z < 1 && rv.z > -1) {
          ret.style.display = 'block';
          ret.style.transform = 'translate(' + ((rv.x * 0.5 + 0.5) * w).toFixed(1) + 'px,' +
            ((-rv.y * 0.5 + 0.5) * h).toFixed(1) + 'px)';
        } else {
          ret.style.display = 'none';
        }
      } else {
        ret.style.display = 'none';
      }
    }
  };

  /* --- Card-aware view shift ------------------------------------------------- */

  Engine.prototype.updateCardViewShift = function (dt) {
    var w = this.canvas.clientWidth || window.innerWidth;
    var h = this.canvas.clientHeight || window.innerHeight;
    var quiz = document.getElementById('quiz-card');
    var ladder = document.getElementById('ladder-card');
    var el = null;
    if (quiz && !quiz.classList.contains('hidden')) el = quiz;
    else if (ladder && !ladder.classList.contains('hidden')) el = ladder;

    var tx = 0, ty = 0;
    if (el) {
      var r = el.getBoundingClientRect();
      // Robust placement detection (no fragile top/width thresholds):
      // anchored-left column vs. bottom-anchored sheet.
      var anchoredLeft = r.left < w * 0.15 && r.width <= w * 0.62;
      var bottomSheet = !anchoredLeft && r.bottom > h * 0.55;
      if (anchoredLeft) {
        // Left column (wide screens): put the object in the free area right of it.
        var freeCX = (Math.max(r.right, w * 0.25) + w) / 2;
        tx = Math.max(0, Math.min(0.3 * w, freeCX - w / 2));
      } else if (bottomSheet) {
        // Bottom sheet (narrow screens): put the object in the free band above.
        var topInset = 64; // top bar height
        var freeCY = (topInset + Math.max(r.top, topInset + 60)) / 2;
        ty = Math.max(-0.3 * h, Math.min(0, freeCY - h / 2));
      }
    }

    var k = Math.min(1, dt * 5); // smooth glide (~0.6s to settle)
    this.viewShift.x += (tx - this.viewShift.x) * k;
    this.viewShift.y += (ty - this.viewShift.y) * k;
    if (Math.abs(tx - this.viewShift.x) < 0.25) this.viewShift.x = tx;
    if (Math.abs(ty - this.viewShift.y) < 0.25) this.viewShift.y = ty;

    var sx = this.viewShift.x, sy = this.viewShift.y;
    if (Math.abs(sx) > 0.25 || Math.abs(sy) > 0.25) {
      // Render a window offset by (-sx, -sy): content moves (+sx, +sy) px,
      // i.e. the object glides into the free area beside/above the card.
      if (!this.viewShiftApplied || w !== this._appliedW || h !== this._appliedH ||
          Math.abs(sx - this._appliedX) > 0.1 || Math.abs(sy - this._appliedY) > 0.1) {
        this.camera.setViewOffset(w, h, -sx, -sy, w, h);
        this._appliedX = sx; this._appliedY = sy;
        this._appliedW = w; this._appliedH = h;
        this.viewShiftApplied = true;
      }
    } else if (this.viewShiftApplied) {
      this.camera.clearViewOffset();
      this.viewShiftApplied = false;
      this._appliedX = 0; this._appliedY = 0;
    }
  };

  /* --- Main update -------------------------------------------------------------- */

  Engine.prototype.resize = function () {
    var w = this.canvas.clientWidth || window.innerWidth;
    var h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };

  Engine.prototype.update = function (dt) {
    this.elapsed += dt;
    this.updateCardViewShift(dt);
    if (!this.paused) this.simYears += dt * this.timeScale;
    this.updateSolarPositions();
    this.updateMinScales();
    this.updateRegionFade();

    // Camera tweens
    for (var i = this.tweens.length - 1; i >= 0; i--) {
      var tw = this.tweens[i];
      tw.t += dt / tw.duration;
      var k = tw.t >= 1 ? 1 : easeInOutCubic(tw.t);
      this.camera.position.lerpVectors(tw.fromPos, tw.toPos, k);
      this.controls.target.lerpVectors(tw.fromTarget, tw.toTarget, k);
      if (tw.t >= 1) this.tweens.splice(i, 1);
    }
    this.controls.enabled = this.tweens.length === 0;

    // Follow the focused object (planets move)
    if (this.focusId && this.tweens.length === 0) {
      var e = this.objects[this.focusId];
      if (e) {
        var p = new THREE.Vector3();
        e.node.getWorldPosition(p);
        if (this.prevFocusPos) {
          var delta = p.clone().sub(this.prevFocusPos);
          this.camera.position.add(delta);
          this.controls.target.copy(p);
        }
        this.prevFocusPos = p.clone();
      }
    }

    // Flashing beacon bulb on the mystery object
    if (this.mysteryId) {
      var me = this.objects[this.mysteryId];
      if (me && me.mysteryGroup) {
        // Follow the object as it orbits
        me.mysteryGroup.position.copy(me.node.getWorldPosition(_mysteryV));
      }
      if (me && me.mysteryBeacon) {
        // Gentle breathing glow: a slow, gradual sine swell instead of
        // the old sharp on/off strobe, which read as flashy on screen.
        // Reduced-motion users get a steady, dimmer beacon instead.
        var glow = reducedMotion ? 0.5
          : 0.5 + 0.5 * Math.sin(this.elapsed * 1.4);
        me.mysteryBeacon.material.opacity = 0.45 + 0.3 * glow;
        var bs = me.mysteryBeaconBase * (1 + 0.08 * glow);
        me.mysteryBeacon.scale.set(bs, bs, 1);
      }
    }

    this.controls.update();
    this.updateLabels();
    this.renderer.render(this.scene, this.camera);
  };

  window.CosmicEngine = Engine;
})();
