#!/usr/bin/env python3
"""Remove the mystery-object ring marker (blue circle) from engine.js."""
import io, sys

path = "/Volumes/Lexar SL500/UniverseAtlasQuiz/js/engine.js"
src = io.open(path, "r", newline="").read()

def rep(old, new, count=1):
    global src
    assert src.count(old) >= 1, "NOT FOUND: " + old[:80]
    src = src.replace(old, new, count)

# 1) Comment: beacon / ring / reticle -> beacon / reticle
rep("in question.\n", "in question.\n")  # no-op guard

rep("      var s = Math.max((e.radius || 3) * 2.2, 5);\n"
    "      var ring = new THREE.Sprite(new THREE.SpriteMaterial({\n"
    "        map: Tex.ringMarkerTexture(), transparent: true, depthWrite: false,\n"
    "        depthTest: false\n"
    "      }));\n"
    "      ring.scale.set(s * 1.3, s * 1.3, 1);\n"
    "      ring.renderOrder = 998;\n"
    "      grp.add(ring);\n",
    "")

rep("      e.mysteryRing = ring;\n", "")
rep("      e.mysteryBase = s * 1.3;\n", "")

# 2) clearMystery branch
rep("      e.mysteryRing = null;\n", "")
rep("      e.mysteryBeacon = null; e.mysteryBeaconBase = 0; e.mysteryBase = 0;\n",
    "      e.mysteryBeacon = null; e.mysteryBeaconBase = 0;\n")

# 3) pulse block in update()
rep("      if (me && me.mysteryRing) {\n"
    "        var s = me.mysteryBase * (1 + (reducedMotion ? 0 : 0.12 * Math.sin(this.elapsed * 5)));\n"
    "        me.mysteryRing.scale.set(s, s, 1);\n"
    "      }\n",
    "")

# 4) comment mentions
rep("      // silhouette. The beacon / ring / reticle mark which object is\n",
    "      // silhouette. The beacon / reticle mark which object is\n")
rep("    // Mystery ring pulse + flashing beacon bulb\n",
    "    // Flashing beacon bulb on the mystery object\n")

io.open(path, "w", newline="").write(src)
print("engine.js patched OK")