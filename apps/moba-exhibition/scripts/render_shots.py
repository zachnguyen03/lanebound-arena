"""Render what flies or stands on the ground in the effects, one still each, into one sheet.

Camera, light, materials and dark edge are those of render_minions.py. Flying things point along +x;
the stage turns them into the flight direction.

  python render_shots.py                  # render the sheet (needs: bpy numpy pillow)
  python render_shots.py --out /some/dir
  python render_shots.py --check          # validate the committed sheet (needs: numpy pillow)
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import numpy as np
from PIL import Image

sys.dont_write_bytecode = True  # no __pycache__ beside the scripts
import render_minions as minions  # noqa: E402

SHOTS = Path(__file__).resolve().parent.parent / "src/assets/moba/shots"
MAX_BYTES = 400_000
SHEET_W = 512
# champion/sprite key -> longest side on screen, in world units, at the size the stage draws it
SIZES = {
    "huntress/skill": 1.25,
    "huntress/bounce-bolt": 0.85,
    "yarrow/arrow": 1.2,
    "tarq/bolt": 0.95,
    "brannoch/quarry-block": 0.75,
    "calder/cinder": 0.62,
    "helvar/stoneverse": 1.35,
    "helvar/q-splinter": 1.1,
    "helvar/w-fissure": 3.0,  # it has to reach out from under the unit it opens under
    "helvar/r-cliff": 2.2,
    "isra/mortar-shell": 0.62,
    "kerrig/latch": 1.0,
    "maelis/prism": 1.2,
    "maelis/veil-shard": 0.62,
    "mirren/glaze-glob": 0.65,
    "mirren/clay-lid": 0.62,
    "rhedan/hook": 1.1,
    "saelo/second-hand": 1.1,
    "sedge/projectile-wick": 0.9,
    "tolle/bucket": 0.8,
}
# How what stays on the ground is drawn. `flat` is seen from straight above, so it turns without
# shearing; `standing` is never turned. The rest hangs in the air.
POSES = {"helvar/w-fissure": "flat", "helvar/r-cliff": "standing"}


def px_per_unit(size: float) -> int:
    """Twice the minions' density for anything under half a unit."""
    return 64 if size >= 0.5 else 128


# --------------------------------------------------------------------------- check


def check(out: Path) -> list[str]:
    errors: list[str] = []
    manifest = json.loads((out / "manifest.json").read_text())
    total = sum(p.stat().st_size for p in out.iterdir())
    if total >= MAX_BYTES:
        errors.append(f"{out.name} is {total} bytes, limit {MAX_BYTES}")
    ids = [e["id"] for e in manifest]
    errors += [f"{i}: not in manifest" for i in SIZES if i not in ids]
    errors += [f"{i}: in manifest twice or unknown" for i in set(ids) if i not in SIZES or ids.count(i) > 1]
    alpha = np.array(Image.open(out / "shots.png").convert("RGBA"))[..., 3]
    used = np.zeros(alpha.shape, bool)
    for e in manifest:
        i, x, y, w, h = e["id"], e["x"], e["y"], e["w"], e["h"]
        if x < 0 or y < 0 or x + w > alpha.shape[1] or y + h > alpha.shape[0]:
            errors.append(f"{i}: cell outside the sheet")
            continue
        if used[y : y + h, x : x + w].any():
            errors.append(f"{i}: overlaps another cell")
        used[y : y + h, x : x + w] = True
        if e.get("pose") != POSES.get(i):
            errors.append(f"{i}: pose {e.get('pose')}, expected {POSES.get(i)}")
        solid = np.nonzero(alpha[y : y + h, x : x + w] > 128)
        if not solid[0].size:
            errors.append(f"{i}: empty")
        elif i in SIZES:
            want = SIZES[i] * px_per_unit(SIZES[i])
            got = max(np.ptp(solid[0]), np.ptp(solid[1])) + 1
            # the dark edge adds up to 2 px a side; a soft tip may fall short
            if e["pxPerUnit"] != px_per_unit(SIZES[i]) or not 0.9 * want <= got <= want + 6:
                errors.append(f"{i}: wrong scale, {got} px at {e['pxPerUnit']}/unit, expected about {want:.0f}")
    if alpha[~used].any():
        errors.append("stray pixels outside the cells")
    return errors


# --------------------------------------------------------------------------- render


def pack(images: dict[str, np.ndarray]) -> tuple[np.ndarray, dict[str, tuple[int, int]]]:
    """Shelves, tallest first, 4 clear px between cells so that the smaller mip levels do not bleed."""
    at: dict[str, tuple[int, int]] = {}
    gap = 4
    x, y, shelf = gap, gap, 0
    for i in sorted(images, key=lambda i: -images[i].shape[0]):
        h, w = images[i].shape[:2]
        if x + w + gap > SHEET_W:
            x, y, shelf = gap, y + shelf + gap, 0
        at[i] = (x, y)
        x, shelf = x + w + gap, max(shelf, h)
    sheet = np.zeros((y + shelf + gap, SHEET_W, 4), np.uint8)
    for i, (x, y) in at.items():
        h, w = images[i].shape[:2]
        sheet[y : y + h, x : x + w] = images[i]
    return sheet, at


def studio(kit: dict[str, Any], out: Path) -> None:
    k = SimpleNamespace(**kit)
    bpy, V, T, R, S = k.bpy, k.V, k.T, k.R, k.S
    rig: Any = None

    def add(mesh: Any, hex_: str, m: Any = None, shine: float = 0.0) -> None:
        k.part(rig, "o", mesh, hex_, m, shine)

    def lit(mesh: Any, hex_: str, m: Any = None) -> None:
        """Unshaded: flames and glowing seams."""
        rig.add("o", mesh, k.flat(hex_), m)

    def facets(mesh: Any) -> Any:
        for p in mesh.polygons:
            p.use_smooth = False
        return mesh

    X = R("Y", math.pi / 2)  # turns +Z (lathes, capsules) into +X, forward

    def spike(r: float, length: float, seg: int = 6, belly: float = 0.3) -> Any:
        """Faceted, from a point at 0 to a point at `length` along +Z."""
        return facets(k.lathe([(0.001, 0), (r, length * belly), (r * 0.72, length * 0.68), (0.001, length)], seg))

    def rock(r: float) -> Any:
        """A five-sided broken stone."""
        return facets(k.lathe([(0.001, -r * 0.7), (r, -r * 0.2), (r * 0.72, r * 0.5), (0.001, r * 0.6)], 5))

    def rod(x0: float, x1: float, r: float, hex_: str, shine: float = 0.0, z: float = 0.0) -> None:
        add(k.tube([(x0, 0, z), (x1, 0, z)], [r, r], 10), hex_, shine=shine)

    def vanes(x: float, length: float, height: float, hex_: str, band: str | None = None) -> None:
        """Three fletching vanes: up, down and toward the camera."""
        outline = [(x, 0.02), (x - 0.08, height), (x + length * 0.55, height), (x + length, 0.02)]
        for turn in (0.0, math.pi / 2, math.pi):
            add(k.plate(outline, 0.025), hex_, R("X", turn))
            if band:
                add(k.plate([(x + 0.03, height * 0.45), (x + 0.0, height * 0.75), (x + length * 0.6, height * 0.75), (x + length * 0.72, height * 0.45)], 0.03),
                    band, R("X", turn) @ T((0, -0.006, 0)))  # fmt: skip

    def flame(at: tuple[float, float, float], length: float, radius: float) -> None:
        """Three tongues streaming back from `at`, hot in the middle."""
        x, y, z = at
        for lift, size, hex_, front in ((0.45, 0.68, "#f0611c", 0.06), (-0.40, 0.75, "#f0611c", 0.04), (0.0, 1.0, "#ff8c24", 0.0), (0.05, 0.55, "#ffe27a", -0.12)):
            profile = [(0.001, -0.04), (radius * size, length * size * 0.22), (radius * size * 0.55, length * size * 0.55), (0.001, length * size)]
            lit(facets(k.lathe(profile, 7)), hex_, T((x, y + front, z + lift * radius * 0.8)) @ R("Y", -math.pi / 2 + lift * 0.5))

    def head(outline: list[tuple[float, float]], hex_: str) -> None:
        add(k.plate(outline, 0.07), hex_, T((0, 0.035, 0)), 0.6)

    # ---- arrows ----------------------------------------------------------
    def huntress_arrow() -> None:
        rod(-0.60, 0.42, 0.045, "#b98252")
        head([(0.34, 0.15), (0.68, 0.0), (0.34, -0.15), (0.44, 0.0)], "#cfdae6")
        add(k.tube([(0.36, 0, 0), (0.45, 0, 0)], [0.065, 0.065]), "#8a5a34")
        vanes(-0.58, 0.34, 0.17, "#c2543a", "#f0ddb4")

    def bounce_bolt() -> None:
        rod(-0.34, 0.24, 0.05, "#a9754a")
        head([(0.16, 0.20), (0.50, 0.0), (0.16, -0.20), (0.28, 0.0)], "#d6e4ec")
        vanes(-0.34, 0.24, 0.17, "#55b98c", "#d8f4de")

    def yarrow_arrow() -> None:
        rod(-0.60, 0.42, 0.042, "#d2a868")
        head([(0.36, 0.0), (0.47, 0.11), (0.70, 0.0), (0.47, -0.11)], "#c9b183")
        vanes(-0.58, 0.36, 0.16, "#f1eee0", "#a8c468")

    def tarq_bolt() -> None:
        rod(-0.38, 0.26, 0.07, "#8a5c3a")
        add(facets(k.lathe([(0.001, 0), (0.14, 0.02), (0.001, 0.34)], 4)), "#c3cdd9", T((0.22, 0, 0)) @ X, 0.7)
        add(k.tube([(0.14, 0, 0), (0.25, 0, 0)], [0.095, 0.095]), "#8b98a8", shine=0.4)
        vanes(-0.38, 0.22, 0.17, "#d24a3c")

    # ---- stone, ice, crystal ---------------------------------------------
    def quarry_block() -> None:
        tilt = R("X", -0.30) @ R("Y", 0.35) @ R("Z", 0.55)
        add(k.box(0.90, 0.76, 0.70, 0.09), "#c9ad7e", tilt)
        add(k.box(0.93, 0.79, 0.05, 0.0), "#7a6648", tilt @ T((0, 0, 0.02)))  # mortar line, as in his shield
        add(k.box(0.05, 0.80, 0.34, 0.0), "#7a6648", tilt @ T((0.12, 0, 0.19)))
        for at, r in (((-0.62, -0.1, -0.20), 0.11), ((-0.76, 0.05, 0.12), 0.075)):
            add(facets(k.ball(r)), "#b39a70", T(at))  # grit knocked off behind it

    def stoneverse() -> None:
        add(facets(k.lathe([(0.001, -0.02), (0.07, 0.08), (0.13, 0.55), (0.11, 0.85)], 6)), "#d3cdbb", T((-0.72, 0, 0)) @ X)
        add(spike(0.17, 0.66, belly=0.34), "#6cc4f4", T((0.06, 0, 0)) @ X, 0.8)
        for sz in (-1, 1):
            add(spike(0.075, 0.38), "#a6e0ff", T((0.04, -0.02, sz * 0.08)) @ R("Y", math.pi / 2 + sz * 0.62), 0.6)
        add(k.lathe([(0.15, 0), (0.17, 0.05), (0.15, 0.10)], 6), "#8d8676", T((0.02, 0, 0)) @ X)

    def splinters() -> None:
        for angle, start, length, hex_ in ((0.0, 0.16, 0.62, "#bfeaff"), (0.52, 0.12, 0.48, "#6cc4f4"), (-0.52, 0.12, 0.48, "#6cc4f4"),
                                           (1.15, 0.14, 0.32, "#a6e0ff"), (-1.15, 0.14, 0.32, "#a6e0ff"), (2.45, 0.12, 0.20, "#6cc4f4"),
                                           (-2.45, 0.12, 0.20, "#6cc4f4")):  # fmt: skip
            d = V((math.cos(angle), 0, math.sin(angle)))
            add(spike(length * 0.17, length), hex_, T(d * start) @ R("Y", math.pi / 2 - angle), 0.7)
        lit(spike(0.10, 0.30, 4, 0.5), "#f4fcff", T((-0.12, -0.12, 0)) @ X)
        lit(spike(0.07, 0.24, 4, 0.5), "#f4fcff", T((0, -0.12, -0.12)))

    def fissure() -> None:
        path = [(-1.0, 0.02), (-0.74, -0.06), (-0.56, 0.10), (-0.30, 0.04), (-0.12, -0.12), (0.14, 0.01), (0.30, 0.13),
                (0.52, -0.01), (0.70, -0.09), (1.0, 0.03)]  # fmt: skip
        branches = [[(-0.56, 0.10), (-0.46, 0.28), (-0.52, 0.40)], [(-0.12, -0.12), (0.02, -0.30), (-0.02, -0.40)],
                    [(0.30, 0.13), (0.46, 0.30), (0.62, 0.34)], [(0.70, -0.09), (0.80, -0.26)]]  # fmt: skip
        for points, width in [(path, 0.11), *[(b, 0.05) for b in branches]]:
            radii = [width * (0.3 if i == len(points) - 1 or (points is path and i == 0) else 1.0) for i in range(len(points))]
            add(k.tube([(x, y, 0) for x, y in points], radii, 8), "#2a2226")
        lit(k.tube([(x, y, 0.09) for x, y in path], [0.008, *[0.034] * (len(path) - 2), 0.008], 8), "#7fd2fc")
        for i, (x, y) in enumerate(path[1:-1]):  # broken slabs tipped up along the lips, the crack left open
            side = 1 if i % 2 else -1
            for seed, r, dx, dy in ((i, 0.15 + 0.02 * (i % 3), 0.0, side * 0.19), (i + 9, 0.085, 0.11, -side * 0.17)):
                # an uneven five-sided outline, the same at every render
                spread = [r * (0.55 + 0.75 * (math.sin(12.9898 * (seed * 5 + n + 1)) * 43758.5453 % 1)) for n in range(5)]
                outline = [(d * math.cos(n * 1.2566 + seed), d * math.sin(n * 1.2566 + seed)) for n, d in enumerate(spread)]
                add(k.plate(outline, 0.09), ("#9a9484", "#837e70", "#aca592")[seed % 3], T((x + dx, y + dy, 0.02)) @ R("X", math.pi / 2 - 0.35 * side))
        for x, y, turn in ((-0.66, 0.02, -2.6), (0.02, -0.08, 0.5), (0.58, -0.03, -0.6)):
            add(spike(0.07, 0.24, 5), "#c8eeff", T((x, y, 0.10)) @ R("Z", turn) @ R("Y", 1.15), 0.8)

    def cliff() -> None:
        peaks = [(-1.02, 0.46, -0.22), (-0.70, 0.82, -0.12), (-0.34, 1.18, -0.05), (0.04, 1.42, 0.03),
                 (0.42, 1.10, 0.10), (0.76, 0.78, 0.18), (1.06, 0.44, 0.26)]  # fmt: skip
        for i, (x, tall, lean) in enumerate(peaks):
            add(spike(0.25, tall, 5, 0.12), ("#86bce4", "#6a9fd0", "#a6d4f2")[i % 3], T((x, 0.06 * (i % 2), 0)) @ R("Y", lean), 0.5)
            add(spike(0.14, tall * 0.55, 5, 0.15), "#c4e8ff", T((x + 0.16, -0.20, 0)) @ R("Y", lean + 0.2) @ R("X", 0.2), 0.6)
        for i, x in enumerate((-1.0, -0.62, -0.18, 0.24, 0.62, 0.98)):
            add(rock(0.17 + 0.02 * (i % 2)), "#8d93a0" if i % 2 else "#a2a9b4", T((x, -0.24, 0.07)) @ R("Z", i * 1.3))

    def crystal(main: str, pale: str, length: float, radius: float) -> None:
        add(spike(radius, length, 6, 0.62), main, T((-length / 2, 0, 0)) @ X, 0.8)
        add(spike(radius * 0.45, length * 0.55, 6, 0.6), pale, T((-length * 0.12, -radius * 0.78, radius * 0.25)) @ X, 0.6)

    def prism() -> None:
        crystal("#b77cf4", "#f0dcff", 1.25, 0.19)
        for sz in (-1, 1):
            add(spike(0.07, 0.42), "#d9a8ff", T((-0.18, 0, sz * 0.13)) @ R("Y", -math.pi / 2 + sz * 0.45), 0.7)

    def veil_shard() -> None:
        crystal("#c98cff", "#f8e8ff", 0.9, 0.20)

    # ---- iron, brass, wood, clay ----------------------------------------
    def mortar_shell() -> None:
        add(k.ball(0.38, 0.33, 0.33), "#6a7482", T((0.06, 0, 0)), 0.7)
        add(k.torus(0.335, 0.045), "#c9994e", T((0.06, 0, 0)) @ R("Z", math.pi / 2), 0.5)
        add(k.lathe([(0.14, 0), (0.12, 0.13), (0.07, 0.15)], 14), "#c9994e", T((-0.27, 0, 0)) @ R("Y", -math.pi / 2), 0.5)
        flame((-0.39, 0, 0), 0.42, 0.14)

    def cinder() -> None:
        flame((0.10, 0.04, 0), 0.86, 0.25)
        add(facets(k.ball(0.28, 0.27, 0.26)), "#6b4038", T((0.20, -0.04, 0)) @ R("Y", 0.5), 0.2)
        for a, b in (((0.04, -0.31, 0.06), (0.22, -0.33, -0.06)), ((0.22, -0.33, -0.06), (0.34, -0.27, 0.10)),
                     ((0.22, -0.33, -0.06), (0.24, -0.29, -0.18)), ((0.20, -0.18, 0.25), (0.36, -0.14, 0.17))):  # fmt: skip
            lit(k.tube([a, b], [0.035, 0.028], 6), "#ffc04a")

    def latch() -> None:
        bronze, dark = "#cd9452", "#8f6338"
        for sz in (-1, 1):
            add(k.tube([(0.05, 0, sz * 0.05), (0.24, 0, sz * 0.22), (0.46, 0, sz * 0.21), (0.55, 0, sz * 0.05)],
                       [0.065, 0.062, 0.050, 0.008]), bronze, shine=0.55)  # fmt: skip
        add(k.lathe([(0.075, 0), (0.12, 0.04), (0.12, 0.14), (0.07, 0.18)], 14), dark, T((-0.08, 0, 0)) @ X, 0.4)
        for i in range(4):
            add(k.torus(0.075, 0.028), bronze if i % 2 else dark, T((-0.15 - 0.115 * i, 0, 0)) @ R("X", math.pi / 2 * (i % 2)) @ S(1.15, 1, 0.8), 0.4)

    def hook() -> None:
        iron, rust = "#93a1b2", "#a5603c"
        rod(-0.34, 0.36, 0.062, iron, 0.45)
        for sz in (-1, 1):  # anchor flukes sweeping back from the crown
            add(k.tube([(0.36, 0, 0), (0.34, 0, sz * 0.20), (0.20, 0, sz * 0.32), (0.02, 0, sz * 0.34)], [0.085, 0.072, 0.056, 0.025]), iron, shine=0.45)
            add(k.plate([(-0.12, sz * 0.36), (0.10, sz * 0.40), (0.10, sz * 0.22)], 0.07), iron, T((0, 0.035, 0)), 0.55)
        add(k.ball(0.10), iron, T((0.38, 0, 0)), 0.45)
        add(k.tube([(-0.20, 0, -0.17), (-0.20, 0, 0.17)], [0.038, 0.038]), rust)
        add(k.torus(0.10, 0.033), rust, T((-0.42, 0, 0)), 0.2)
        for i in range(3):
            add(k.torus(0.07, 0.024), iron if i % 2 else rust, T((-0.56 - 0.11 * i, 0, 0)) @ R("X", math.pi / 2 * ((i + 1) % 2)) @ S(1.15, 1, 0.8), 0.3)

    def second_hand() -> None:
        brass, pale = "#e0b85e", "#b4f5c0"
        add(k.plate([(-0.30, 0.045), (0.34, 0.032), (0.34, -0.032), (-0.30, -0.045)], 0.06), brass, T((0, 0.03, 0)), 0.55)
        add(k.plate([(0.28, 0.0), (0.38, 0.14), (0.68, 0.0), (0.38, -0.14)], 0.07), brass, T((0, 0.035, 0)), 0.6)
        lit(k.plate([(0.38, 0.0), (0.43, 0.055), (0.58, 0.0), (0.43, -0.055)], 0.03), pale, T((0, -0.045, 0)))
        lit(k.tube([(-0.16, -0.045, 0), (0.28, -0.045, 0)], [0.016, 0.016], 6), pale)
        add(k.torus(0.13, 0.042), brass, T((-0.44, 0, 0)), 0.55)
        add(k.ball(0.095, 0.07, 0.095), brass, T((-0.14, -0.02, 0)), 0.6)
        lit(k.ball(0.04), pale, T((-0.14, -0.10, 0)))

    def wick() -> None:
        for phase, hex_ in ((0.0, "#e2cc98"), (math.pi, "#b39060")):  # two waxed cords twisted
            points = [(x, 0.055 * math.sin(11 * x + phase), 0.055 * math.cos(11 * x + phase)) for x in np.linspace(-0.22, 0.42, 24)]
            add(k.tube(points, [0.052] * len(points), 8), hex_)
        add(k.ball(0.12, 0.11, 0.11), "#c9ab74", T((0.46, 0, 0)))
        add(k.torus(0.115, 0.026), "#8a9a5a", T((0.40, 0, 0)) @ R("Z", math.pi / 2))
        flame((-0.20, -0.04, 0), 0.46, 0.14)

    def bucket() -> None:
        # thrown mouth first, turned a little to the camera so the water shows
        m = R("Z", -0.62) @ R("Y", math.pi / 2 - 0.38) @ T((0, 0, -0.32))
        staves = 12
        for i in range(staves):
            arc = (360 / staves * i, 360 / staves * (i + 1))
            add(k.lathe([(0.001, 0.0), (0.27, 0.0), (0.35, 0.64), (0.30, 0.64)], 2, arc=arc), "#b07c4a" if i % 2 else "#966436", m)
        for z, r in ((0.10, 0.29), (0.50, 0.345)):
            add(k.lathe([(r, z - 0.045), (r + 0.022, z), (r + 0.004, z + 0.045)], 24), "#77808c", m, 0.5)
        add(k.lathe([(0.001, 0.57), (0.29, 0.57)], 24), "#6cc8ee", m, 0.6)
        add(k.tube([(0, -0.34, 0.58), (0, -0.24, 0.86), (0, 0, 0.95), (0, 0.24, 0.86), (0, 0.34, 0.58)], [0.028] * 5), "#5f6672", m, 0.4)
        for at, r in (((0.0, 0.05, 0.72), 0.12), ((0.12, -0.08, 0.82), 0.065), ((-0.13, 0.02, 0.88), 0.05)):
            add(k.ball(r), "#a8e4fa", m @ T(at), 0.6)

    def glaze_glob() -> None:
        # one stretched drop, its tail pulled back, and what broke off it
        add(k.lathe([(0.001, -0.62), (0.045, -0.44), (0.10, -0.24), (0.22, -0.04), (0.29, 0.14), (0.28, 0.28), (0.20, 0.38), (0.001, 0.43)], 24),
            "#5fd0a8", X, 0.9)  # fmt: skip
        for x, z, r in ((-0.52, 0.19, 0.075), (-0.34, -0.22, 0.095), (-0.70, -0.06, 0.05)):
            add(k.ball(r), "#4cbc96", T((x, 0, z)), 0.8)
        lit(k.ball(0.085, 0.03, 0.045), "#effff6", T((0.17, -0.29, 0.11)) @ R("Y", 0.4))

    def clay_lid() -> None:
        m = R("Y", 0.75) @ R("X", 0.10)  # spinning on edge, so it shows its depth and reads as a lid
        add(k.lathe([(0.001, -0.07), (0.34, -0.07), (0.44, -0.01), (0.42, 0.05), (0.30, 0.11), (0.14, 0.17), (0.001, 0.18)], 28), "#c96f48", m, 0.3)
        add(k.lathe([(0.445, -0.035), (0.465, 0.005), (0.43, 0.045)], 28), "#58b89c", m, 0.6)  # her glaze on the rim
        add(k.lathe([(0.07, 0.16), (0.06, 0.22), (0.12, 0.27), (0.10, 0.32), (0.001, 0.33)], 18), "#a95a3a", m, 0.3)

    models = {
        "huntress/skill": huntress_arrow, "huntress/bounce-bolt": bounce_bolt, "yarrow/arrow": yarrow_arrow,
        "tarq/bolt": tarq_bolt, "brannoch/quarry-block": quarry_block, "calder/cinder": cinder,
        "helvar/stoneverse": stoneverse, "helvar/q-splinter": splinters, "helvar/w-fissure": fissure,
        "helvar/r-cliff": cliff, "isra/mortar-shell": mortar_shell, "kerrig/latch": latch, "maelis/prism": prism,
        "maelis/veil-shard": veil_shard, "mirren/glaze-glob": glaze_glob, "mirren/clay-lid": clay_lid,
        "rhedan/hook": hook, "saelo/second-hand": second_hand, "sedge/projectile-wick": wick, "tolle/bucket": bucket,
    }  # fmt: skip

    tmp_dir = tempfile.TemporaryDirectory(prefix="shots-")  # honours TMPDIR
    png = Path(tmp_dir.name) / "f.png"
    scene, cam, SS = k.scene, k.cam, minions.SS
    images: dict[str, np.ndarray] = {}
    for name, size in SIZES.items():
        rig = k.Rig()
        models[name]()
        flat = POSES.get(name) == "flat"
        up = V((0, 1, 0)) if flat else V((0, -k.view.z, k.view.y))  # the camera's up in the world
        points = [local @ v.co for obj, _, local in rig.parts for v in obj.data.vertices]
        across = [p.x for p in points]
        high = [p.dot(up) for p in points]
        fit = size / max(max(across) - min(across), max(high) - min(high))
        # flying things hang where minions are lit fully; ground things stand on the ground
        lift = 0.0 if name in POSES else 0.8
        rig.set({"o": S(fit, fit, fit)}, T((0, 0, lift)))
        centre = V((0, 0, lift)) + (V(((max(across) + min(across)) / 2, 0, 0)) + up * ((max(high) + min(high)) / 2)) * fit
        ppu = px_per_unit(size)
        side = math.ceil(size * ppu) + 16
        cam.data.ortho_scale = side / ppu
        cam.data.shift_y = 0
        cam.rotation_euler = (0, 0, 0) if flat else (math.radians(90 - minions.PITCH), 0, 0)
        cam.location = centre + (V((0, 0, 30)) if flat else -k.view * 30)
        scene.render.resolution_x = scene.render.resolution_y = side * SS
        scene.render.filepath = str(png)
        bpy.ops.render.render(write_still=True)
        # the edge stays 1/64 unit wide at either density
        image = minions.edged(np.array(Image.open(png).convert("RGBA")), SS * ppu // minions.MINION_PPU)
        ys, xs = np.nonzero(image[..., 3])
        assert ys.min() > 0 and xs.min() > 0 and ys.max() < side - 1 and xs.max() < side - 1, f"{name} is cut off"
        images[name] = image[ys.min() : ys.max() + 1, xs.min() : xs.max() + 1]
        rig.remove()
        print(name, images[name].shape[1], "x", images[name].shape[0], file=sys.stderr, flush=True)
    tmp_dir.cleanup()

    sheet, at = pack(images)
    out.mkdir(parents=True, exist_ok=True)
    Image.fromarray(sheet).save(out / "shots.png", optimize=True)
    entries = [
        {"id": i, "x": at[i][0], "y": at[i][1], "w": images[i].shape[1], "h": images[i].shape[0], "pxPerUnit": px_per_unit(SIZES[i]),
         **({"pose": POSES[i]} if i in POSES else {})}
        for i in SIZES
    ]
    (out / "manifest.json").write_text("[\n" + ",\n".join("  " + json.dumps(e) for e in entries) + "\n]\n")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, default=SHOTS, help="write (and check) here instead of the asset folder")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    if not args.check:
        minions.render(None, [], None, studio=lambda kit: studio(kit, args.out))
    errors = check(args.out)
    total = sum(p.stat().st_size for p in args.out.iterdir())
    for e in errors:
        print(e)
    print(f"check: {len(errors)} problem(s), {total} bytes in {args.out}")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
