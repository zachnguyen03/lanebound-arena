"""Render the MOBA unit sheets from geometry built here (see ../docs/art-style.md).

Champions, wolves and tower go to assets/moba/pilot, the four minions of both teams to assets/moba/minions.

  python render_pilot.py                      # render all sheets (needs: bpy numpy pillow)
  python render_pilot.py --only rhedan --out /some/dir
  python render_pilot.py --check              # validate committed sheets (needs: numpy pillow)
"""

from __future__ import annotations

import argparse
import json
import math
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "src/assets/moba/pilot"
MINIONS = OUT.parent / "minions"
PITCH = 40.0  # camera elevation above the ground, degrees
PPU = 48  # cell pixels per world unit, shared by every sheet
SS = 2  # supersampling
DIRS = 8
MAX_BYTES = 6_000_000
CLIPS = {"idle": (4, 5), "walk": (8, 11), "attack": (6, 12), "cast": (6, 10), "death": (6, 8)}
TOWER_STATES = ("intact", "damaged", "destroyed")
TEAM = {"blue": "#2f78c4", "red": "#c43350"}
MINION_PPU = 64
MINION_MAX_BYTES = 3_000_000
MINION_CLIPS = {"idle": (2, 3), "walk": (8, 11), "attack": (6, 12), "cast": (6, 12), "death": (6, 8)}
MINION_IDS = {f"minion-{kind}-{team}" for kind in ("melee", "caster", "siege", "super") for team in TEAM}
# Some GPUs cannot load a longer side, and the minions would not show at all.
MINION_MAX_SIDE = 4096
# Where each clip's block of 8 direction rows starts (row, col): 16 x 16 cells instead of 8 x 32.
MINION_LAYOUT = {"walk": (0, 0), "attack": (0, 8), "idle": (0, 14), "death": (8, 0)}

# --------------------------------------------------------------------------- check


def check(out: Path, max_bytes: int = MAX_BYTES) -> list[str]:
    errors: list[str] = []
    manifest = json.loads((out / "manifest.json").read_text())
    total = sum(p.stat().st_size for p in out.iterdir())
    if total >= max_bytes:
        errors.append(f"{out.name} is {total} bytes, limit {max_bytes}")
    if out == MINIONS:
        errors += [f"{uid}: not in manifest" for uid in MINION_IDS - {e["id"] for e in manifest}]
        for e in manifest:
            frames = {name: clip["frames"] for name, clip in e["clips"].items()}
            if e["pxPerUnit"] != MINION_PPU or e["directions"] != DIRS or frames != {n: c[0] for n, c in MINION_CLIPS.items()}:
                errors.append(f"{e['id']}: wrong scale, directions or frame counts")
            with Image.open(out / e["image"]) as im:
                if max(im.size) > MINION_MAX_SIDE:
                    errors.append(f"{e['id']}: sheet {im.size} exceeds {MINION_MAX_SIDE} px")
    for e in manifest:
        cell, dirs, clips = e["cell"], e["directions"], e["clips"]
        alpha = np.array(Image.open(out / e["image"]).convert("RGBA"))[..., 3]
        cols = max(c.get("col", 0) + c["frames"] for c in clips.values())
        rows = max(c["row"] for c in clips.values()) + dirs
        if alpha.shape != (rows * cell, cols * cell):
            errors.append(f"{e['id']}: sheet {alpha.shape[::-1]} != {(cols * cell, rows * cell)}")
            continue
        used = set()
        for name, clip in clips.items():
            for d in range(dirs):
                for f in range(clip["frames"]):
                    r, col = clip["row"] + d, clip.get("col", 0) + f
                    used.add((r, col))
                    a = alpha[r * cell : (r + 1) * cell, col * cell : (col + 1) * cell]
                    where = f"{e['id']} {name} dir{d} frame{f}"
                    if not (a > 128).any():
                        errors.append(f"{where}: empty")
                        continue
                    if a[0].any() or a[-1].any() or a[:, 0].any() or a[:, -1].any():
                        errors.append(f"{where}: touches cell edge")
                    # Standing units must reach the ground line; a tower's plinth extends past it.
                    if e["kind"] != "tower" and name in ("idle", "walk"):
                        foot = np.nonzero((a > 128).any(axis=1))[0][-1]
                        reach = 1.2 if e["kind"] == "camp" else 0.9  # a pack's front wolf stands nearer the camera
                        if not -0.15 * e["pxPerUnit"] <= foot - e["footY"] <= reach * e["pxPerUnit"]:
                            errors.append(f"{where}: lowest pixel {foot} vs footY {e['footY']}")
        for r in range(rows):
            for f in range(cols):
                if (r, f) not in used and alpha[r * cell : (r + 1) * cell, f * cell : (f + 1) * cell].any():
                    errors.append(f"{e['id']}: stray pixels in unused cell row {r} col {f}")
    return errors


# --------------------------------------------------------------------------- post


def downsample(rgba: np.ndarray) -> np.ndarray:
    """SS x SS box filter on premultiplied alpha; returns uint8 straight alpha."""
    x = rgba.astype(np.float32) / 255
    x[..., :3] *= x[..., 3:]
    h, w = x.shape[0] // SS, x.shape[1] // SS
    x = x.reshape(h, SS, w, SS, 4).mean(axis=(1, 3))
    a = x[..., 3:]
    x[..., :3] = np.where(a > 0, x[..., :3] / np.maximum(a, 1e-6), 0)
    x[x[..., 3] < 0.03] = 0
    return (x * 255 + 0.5).astype(np.uint8)


def edged(rgba: np.ndarray) -> np.ndarray:
    """Downsample with a thin dark edge (about one output pixel) around the silhouette, like the paintings."""
    x = rgba.astype(np.float32) / 255
    a = x[..., 3]
    grown = a.copy()
    for dy in range(-SS, SS + 1):
        for dx in range(-SS, SS + 1):
            if dx * dx + dy * dy <= SS * SS:
                grown = np.maximum(grown, np.roll(a, (dy, dx), (0, 1)))
    under = grown * 0.88 * (1 - a)
    total = a + under
    ink = np.array((0x24, 0x1b, 0x1e), np.float32) / 255
    x[..., :3] = (x[..., :3] * a[..., None] + ink * under[..., None]) / np.maximum(total, 1e-6)[..., None]
    x[..., 3] = total
    return downsample((x * 255 + 0.5).astype(np.uint8))


def save_palette_png(rgba: np.ndarray, path: Path, colors: int = 255, balance: float = 1.0) -> None:
    """k-means palette of up to `colors` + 1 transparent entry: ~4x smaller than RGBA, no visible loss."""
    flat = rgba.reshape(-1, 4)
    solid = flat[:, 3] > 0
    uniq, inverse = np.unique(flat[solid], axis=0, return_inverse=True)
    pts = uniq.astype(np.float32)
    # balance < 1 gives rare colours (a muzzle flash, an orb's halo) more of the palette
    weights = np.bincount(inverse, minlength=len(uniq)).astype(np.float64) ** balance
    rng = np.random.default_rng(1)
    k = min(colors, len(pts))
    centers = pts[rng.choice(len(pts), k, replace=False, p=weights / weights.sum())]

    def nearest(p: np.ndarray) -> np.ndarray:
        out = np.empty(len(p), np.int64)
        for i in range(0, len(p), 20000):
            chunk = p[i : i + 20000]
            d = (chunk**2).sum(1)[:, None] - 2 * chunk @ centers.T + (centers**2).sum(1)[None]
            out[i : i + 20000] = d.argmin(1)
        return out

    for _ in range(12):
        label = nearest(pts)
        n = np.bincount(label, weights, k)
        for c in range(4):
            s = np.bincount(label, weights * pts[:, c], k)
            centers[:, c] = np.where(n > 0, s / np.maximum(n, 1e-9), centers[:, c])
    index = np.zeros(len(flat), np.uint8)
    index[solid] = nearest(pts)[inverse.ravel()] + 1
    palette = np.zeros((256, 4), np.uint8)
    palette[1 : k + 1] = np.clip(centers + 0.5, 0, 255).astype(np.uint8)
    img = Image.fromarray(index.reshape(rgba.shape[:2]), "P")
    img.putpalette(palette[:, :3].tobytes())
    img.save(path, optimize=True, transparency=palette[:, 3].tobytes())


# --------------------------------------------------------------------------- render (bpy)


def render(out: Path | None, only: list[str], dirs: list[int] | None) -> None:
    import bpy  # noqa: I001  (registers bmesh and mathutils)
    import bmesh
    from mathutils import Matrix, Vector

    V = Vector
    T = Matrix.Translation

    def R(axis: str, a: float) -> Matrix:
        return Matrix.Rotation(a, 4, axis)

    def S(x: float, y: float, z: float) -> Matrix:
        return Matrix.Diagonal((x, y, z, 1))

    cam_elev = math.radians(PITCH)
    view = V((0, math.cos(cam_elev), -math.sin(cam_elev)))  # camera looks north, down
    key = V((-0.62, -0.38, 0.68)).normalized()  # upper left, slightly toward camera
    rim = V((0.80, 0.45, 0.30)).normalized()  # cool back light from the right

    # ---- scene -----------------------------------------------------------
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for backend in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = backend
            prefs.get_devices()
            gpus = [d for d in prefs.devices if d.type == backend]
            if gpus:
                for d in prefs.devices:
                    d.use = d.type == backend
                scene.cycles.device = "GPU"
                break
        except TypeError:
            continue
    scene.cycles.samples = 12
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.use_denoising = False
    scene.cycles.transparent_max_bounces = 32
    scene.cycles.filter_width = 1.2
    scene.render.use_persistent_data = True
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.compression = 0
    scene.view_settings.view_transform = "Standard"
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    cam.data.type = "ORTHO"
    cam.location = -view * 30
    cam.rotation_euler = (math.radians(90 - PITCH), 0, 0)
    scene.collection.objects.link(cam)
    scene.camera = cam

    # ---- materials: all shading is in the shader, so there are no lamps ----
    def linear(hex_: str) -> tuple[float, float, float, float]:
        c = [int(hex_[i : i + 2], 16) / 255 for i in (1, 3, 5)]
        return (*[v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4 for v in c], 1.0)

    materials: dict[str, Any] = {}

    def material(name: str, build: Callable[[Any, Callable[..., Any]], Any]) -> Any:
        if name not in materials:
            m = bpy.data.materials.new(name)
            m.use_nodes = True
            nt = m.node_tree
            nt.nodes.clear()

            def node(kind: str, **inputs: Any) -> Any:
                """New node: iN=... sets or links input N, _name=... sets an attribute."""
                n = nt.nodes.new(kind)
                for k, v in inputs.items():
                    if k.startswith("_"):
                        setattr(n, k[1:], v)
                for k, v in inputs.items():
                    if not k.startswith("_"):
                        sock = n.inputs[int(k[1:])]
                        if isinstance(v, bpy.types.NodeSocket):
                            nt.links.new(v, sock)
                        else:
                            sock.default_value = v
                return n

            shader = build(nt, node)
            outp = node("ShaderNodeOutputMaterial")
            nt.links.new(shader, outp.inputs["Surface"])
            materials[name] = m
        return materials[name]

    def paint(hex_: str, rim_gain: float = 1.0) -> Any:
        def build(nt: Any, node: Callable[..., Any]) -> Any:
            geo = node("ShaderNodeNewGeometry")
            normal = geo.outputs["Normal"]

            def dot(v: Any) -> Any:
                return node("ShaderNodeVectorMath", _operation="DOT_PRODUCT", i0=normal, i1=v).outputs["Value"]

            def remap(value: Any, a: float, b: float, c: float, d: float) -> Any:
                return node(
                    "ShaderNodeMapRange", _interpolation_type="SMOOTHSTEP", i0=value, i1=a, i2=b, i3=c, i4=d
                ).outputs["Result"]

            def math_(op: str, a: Any, b: Any) -> Any:
                return node("ShaderNodeMath", _operation=op, i0=a, i1=b).outputs["Value"]

            def vmath(op: str, a: Any, b: Any) -> Any:
                return node("ShaderNodeVectorMath", _operation=op, i0=a, i1=b).outputs["Vector"]

            # brush: distorted noise in object space, so dabs stick to the part
            coord = node("ShaderNodeTexCoord").outputs["Object"]
            stroke = node("ShaderNodeTexNoise", i0=vmath("MULTIPLY", coord, (1.0, 1.0, 0.5)), i2=8.0, i3=1.5, i8=1.4)
            dab = stroke.outputs["Fac"]
            lit = math_("ADD", remap(dot(key), -1, 1, 0, 1), remap(dab, 0.36, 0.64, -0.11, 0.11))
            ramp = node("ShaderNodeValToRGB", i0=lit)
            stops = ramp.color_ramp.elements
            # multipliers (halved; doubled below): cool shadow -> base -> warm light
            tones = [(0.0, (0.17, 0.19, 0.30)), (0.45, (0.22, 0.23, 0.33)), (0.53, (0.39, 0.39, 0.42)),
                     (0.76, (0.45, 0.44, 0.43)), (0.83, (0.57, 0.54, 0.46)), (1.0, (0.70, 0.64, 0.50))]  # fmt: skip
            stops[0].position, stops[1].position = tones[0][0], tones[-1][0]
            stops[0].color, stops[1].color = (*tones[0][1], 1), (*tones[-1][1], 1)
            for pos, col in tones[1:-1]:
                stops.new(pos).color = (*col, 1)
            base = linear(hex_)[:3]
            col = vmath("MULTIPLY", ramp.outputs["Color"], tuple(2 * v for v in base))
            col = vmath("MULTIPLY", ramp.outputs["Color"], tuple(2 * v for v in base))
            mottle = node("ShaderNodeTexNoise", i0=coord, i2=3.0, i3=0.0).outputs["Fac"]
            tint = node("ShaderNodeValToRGB", i0=remap(mottle, 0.40, 0.60, 0, 1))
            cool, warm = tint.color_ramp.elements
            cool.color, warm.color = (0.86, 0.90, 1.10, 1), (1.12, 1.04, 0.88, 1)
            col = vmath("MULTIPLY", col, tint.outputs["Color"])
            z = node("ShaderNodeSeparateXYZ", i0=geo.outputs["Position"]).outputs["Z"]
            gain = math_("MULTIPLY", remap(dab, 0.40, 0.60, 0.86, 1.14), remap(z, 0.0, 1.8, 0.72, 1.04))
            scaled = node("ShaderNodeVectorMath", _operation="SCALE", i0=col)
            nt.links.new(gain, scaled.inputs["Scale"])
            facing = node("ShaderNodeVectorMath", _operation="DOT_PRODUCT", i0=normal, i1=geo.outputs["Incoming"])
            edge = math_("MULTIPLY", remap(facing.outputs["Value"], 0.62, 0.22, 0, 1), remap(dot(rim), 0.05, 0.55, 0, 1))
            glow = node("ShaderNodeVectorMath", _operation="SCALE", i0=linear("#8fc8ff")[:3])
            nt.links.new(math_("MULTIPLY", edge, 0.45 * rim_gain), glow.inputs["Scale"])
            final = vmath("ADD", scaled.outputs["Vector"], glow.outputs["Vector"])
            return node("ShaderNodeEmission", i0=final).outputs["Emission"]

        return material(f"paint{hex_}{rim_gain}", build)

    def flat(hex_: str) -> Any:
        def build(nt: Any, node: Callable[..., Any]) -> Any:
            return node("ShaderNodeEmission", i0=linear(hex_)).outputs["Emission"]

        return material(f"flat{hex_}", build)

    def outline_material() -> Any:
        def build(nt: Any, node: Callable[..., Any]) -> Any:
            back = node("ShaderNodeNewGeometry").outputs["Backfacing"]
            ink = node("ShaderNodeEmission", i0=linear("#15121a")).outputs["Emission"]
            clear = node("ShaderNodeBsdfTransparent").outputs["BSDF"]
            return node("ShaderNodeMixShader", i0=back, i1=ink, i2=clear).outputs["Shader"]

        return material("outline", build)

    # ---- geometry --------------------------------------------------------
    class Rig:
        """Parts hang off named bones; a pose is just bone name -> matrix."""

        def __init__(self) -> None:
            self.parts: list[tuple[Any, str, Matrix]] = []

        def add(self, bone: str, mesh: Any, mat: Any, m: Matrix | None = None, line: float = 0.028) -> Any:
            obj = bpy.data.objects.new(bone, mesh)
            mesh.materials.append(mat)
            if line:  # inverted hull: a slightly larger shell that only shows its far side
                mesh.materials.append(outline_material())
                mod = obj.modifiers.new("ink", "SOLIDIFY")
                mod.thickness = line
                mod.offset = 1
                mod.use_flip_normals = True
                mod.material_offset = 1
            scene.collection.objects.link(obj)
            self.parts.append((obj, bone, m or Matrix()))
            return obj

        def set(self, bones: dict[str, Matrix], root: Matrix) -> None:
            for obj, bone, local in self.parts:
                m = bones.get(bone)
                obj.hide_render = m is None
                if m is not None:
                    obj.matrix_world = root @ m @ local

        def remove(self) -> None:
            for obj, _, _ in self.parts:
                bpy.data.objects.remove(obj)

    def mesh_from(verts: list[Any], faces: list[Any], smooth: bool = True) -> Any:
        me = bpy.data.meshes.new("m")
        me.from_pydata(verts, [], faces)
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        for f in bm.faces:
            f.smooth = smooth
        bm.to_mesh(me)
        bm.free()
        return me

    def lathe(profile: list[tuple[float, float]], seg: int = 20, sx: float = 1, sy: float = 1,
              arc: tuple[float, float] = (0, 360), smooth: bool = True) -> Any:  # fmt: skip
        """Revolve (radius, z) pairs around Z. Angle 0 = +X, 90 = +Y (the character's back)."""
        closed = arc[1] - arc[0] >= 360
        n = seg if closed else seg + 1
        verts = []
        for r, z in profile:
            for i in range(n):
                a = math.radians(arc[0] + (arc[1] - arc[0]) * i / seg)
                verts.append((r * sx * math.cos(a), r * sy * math.sin(a), z))
        faces = []
        for j in range(len(profile) - 1):
            for i in range(seg):
                k = (i + 1) % n
                faces.append((j * n + i, j * n + k, (j + 1) * n + k, (j + 1) * n + i))
        if closed:
            faces.append(tuple(range(n))[::-1])
            faces.append(tuple(range((len(profile) - 1) * n, len(profile) * n)))
        return mesh_from(verts, faces, smooth)

    def ball(rx: float, ry: float | None = None, rz: float | None = None) -> Any:
        ry, rz = rx if ry is None else ry, rx if rz is None else rz
        prof = [(math.cos(a), math.sin(a)) for a in np.linspace(-math.pi / 2 + 0.12, math.pi / 2 - 0.12, 11)]
        return lathe([(r * 1.0, z * rz) for r, z in prof], 20, rx, ry)

    def capsule(r0: float, r1: float, length: float) -> Any:
        """Along +Z from 0 to length, rounded ends."""
        prof = [(r0 * 0.55, -r0 * 0.75), (r0 * 0.93, -r0 * 0.3), (r0, 0.05 * length), ((r0 + r1) / 2 * 1.04, 0.5 * length),
                (r1, 0.95 * length), (r1 * 0.9, length + r1 * 0.35), (r1 * 0.5, length + r1 * 0.75)]  # fmt: skip
        return lathe(prof, 14)

    def box(x: float, y: float, z: float, bevel: float = 0.03) -> Any:
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1)
        bmesh.ops.scale(bm, vec=(x, y, z), verts=bm.verts)
        if bevel:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, affect="EDGES")
        me = bpy.data.meshes.new("b")
        bm.to_mesh(me)
        bm.free()
        return me

    def tube(points: list[Any], radii: list[float], seg: int = 8) -> Any:
        pts = [V(p) for p in points]
        verts: list[Any] = []
        prev = V((0, 0, 0))
        for i, p in enumerate(pts):
            tan = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            side = tan.orthogonal().normalized()
            if i:
                side = prev - tan * prev.dot(tan)
                side.normalize()
            prev = side
            other = tan.cross(side)
            for k in range(seg):
                a = 2 * math.pi * k / seg
                verts.append(p + (side * math.cos(a) + other * math.sin(a)) * radii[i])
        faces = [(j * seg + k, j * seg + (k + 1) % seg, (j + 1) * seg + (k + 1) % seg, (j + 1) * seg + k)
                 for j in range(len(pts) - 1) for k in range(seg)]  # fmt: skip
        faces.append(tuple(range(seg))[::-1])
        faces.append(tuple(range((len(pts) - 1) * seg, len(pts) * seg)))
        return mesh_from(verts, faces)

    def torus(major: float, minor: float) -> Any:
        ring = [(major * math.cos(a), 0, major * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 15)]
        return tube(ring, [minor] * len(ring), 6)

    # ---- posing helpers --------------------------------------------------
    def look(a: Any, b: Any, hint: Any = None) -> Matrix:
        """Frame at a whose +Z points at b; +X is kept perpendicular to hint."""
        z = (V(b) - V(a)).normalized()
        h = V(hint) if hint is not None else V((0, -1, 0))
        x = z.cross(h)
        if x.length < 1e-4:
            x = z.orthogonal()
        x.normalize()
        y = z.cross(x)
        return T(V(a)) @ Matrix((x, y, z)).transposed().to_4x4()

    def ik(a: Any, target: Any, l1: float, l2: float, pole: Any) -> tuple[Any, Any]:
        """Two-bone solve: returns (middle joint, reachable end)."""
        a, d = V(a), V(target) - V(a)
        dist = min(max(d.length, abs(l1 - l2) + 0.02), l1 + l2 - 0.005)
        n = d.normalized()
        x = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist)
        h = math.sqrt(max(l1 * l1 - x * x, 0))
        p = V(pole) - n * V(pole).dot(n)
        p.normalize()
        return a + n * x + p * h, a + n * dist

    def smooth(a: float, b: float, x: float) -> float:
        t = min(max((x - a) / (b - a), 0), 1)
        return t * t * (3 - 2 * t)

    def keys(frames: list[Any], i: int) -> Any:
        return frames[min(i, len(frames) - 1)]

    # ---- humanoid --------------------------------------------------------
    THIGH, SHIN, UPPER, FORE = 0.60, 0.60, 0.50, 0.50

    def humanoid_body(rig: Rig, c: dict[str, Any]) -> None:
        g = c["girth"]
        w = c["shoulder"]
        rig.add("torso", lathe([(0.20 * g, -0.08), (0.25 * g, 0.12), (0.25 * g, 0.30), (w * 0.78, 0.58), (w * 0.80, 0.76),
                                (w * 0.55, 0.90), (0.13, 0.98)], 20, 1.0, 0.68), paint(c["tunic"]))  # fmt: skip
        rig.add("torso", lathe([(0.265 * g, 0.08), (0.285 * g, 0.14), (0.275 * g, 0.24)], 20, 1.0, 0.72), paint(c["belt"]), line=0.02)
        rig.add("torso", box(0.14, 0.05, 0.13), paint(c["trim"]), T((0, -0.215 * g, 0.16)), 0.014)
        for side in "rl":
            sx = -1 if side == "r" else 1
            rig.add(f"thigh_{side}", capsule(0.155 * g, 0.115 * g, THIGH), paint(c["legs"]))
            rig.add(f"shin_{side}", capsule(0.115 * g, 0.095 * g, SHIN), paint(c["legs"]))
            rig.add(f"shin_{side}", lathe([(0.12 * g, 0.20), (0.165 * g, 0.27), (0.14 * g, 0.60)], 16), paint(c["boots"]))
            rig.add(f"foot_{side}", box(0.25 * g, 0.42, 0.20, 0.075), paint(c["boots"]), T((0, -0.09, 0.0)))
            rig.add(f"uarm_{side}", capsule(0.135 * g, 0.095 * g, UPPER), paint(c["sleeve"]))
            rig.add(f"farm_{side}", capsule(0.095 * g, 0.08 * g, FORE), paint(c["skin"]))
            rig.add(f"farm_{side}", lathe([(0.105 * g, 0.20), (0.125 * g, 0.27), (0.105 * g, 0.47)], 14), paint(c["bracer"]), line=0.02)
            rig.add(f"hand_{side}", ball(0.115 * g), paint(c["skin"]))
            rig.add("torso", ball(0.14 * g), paint(c["sleeve"]), T((sx * w * 0.86, 0, 0.76)), 0.02)
        rig.add("head", ball(0.29, 0.28, 0.32), paint(c["skin"], 0.5), T((0, 0, 0.24)))
        for sx in (-1, 1):
            rig.add("head", ball(0.042, 0.03, 0.036), flat("#241712"), T((sx * 0.105, -0.268, 0.255)), 0)
            rig.add("head", box(0.13, 0.05, 0.04, 0.012), paint(c["hair"], 0), T((sx * 0.11, -0.262, 0.33)) @ R("Y", sx * 0.2), 0)
        rig.add("head", box(0.055, 0.07, 0.12, 0.025), paint(c["skin"], 0), T((0, -0.28, 0.19)), 0)

    def humanoid_pose(c: dict[str, Any], p: dict[str, Any]) -> tuple[dict[str, Matrix], dict[str, Any]]:
        hip = V(p["hip"])
        torso = T(hip) @ R("Z", p["twist"]) @ R("X", p["lean"])
        bones: dict[str, Matrix] = {"torso": torso}
        bones["head"] = torso @ T((0, 0, c.get("neck", 0.98))) @ R("Z", p["head_yaw"] - p["twist"] * 0.75) @ R("X", p["head_pitch"] - p["lean"] * 0.6)
        points: dict[str, Any] = {"torso": torso}
        for side in "rl":
            sx = -1 if side == "r" else 1
            upper, fore = c.get("upper", UPPER), c.get("fore", FORE)
            thigh, shin = c.get("thigh", THIGH), c.get("shin", SHIN)
            shoulder = torso @ V((sx * c["shoulder"] * 0.92, 0, c.get("shoulder_z", 0.74)))
            pole = V((sx * 0.9, 0.55, -0.45))
            elbow, hand = ik(shoulder, p[f"hand_{side}"], upper, fore, pole)
            bones[f"uarm_{side}"] = look(shoulder, elbow)
            bones[f"farm_{side}"] = look(elbow, hand)
            bones[f"hand_{side}"] = T(hand)
            points[f"hand_{side}"] = hand
            root = hip + V((sx * 0.155 * c["girth"], 0, 0.02))
            foot = V(p[f"foot_{side}"])
            knee, ankle = ik(root, foot + V((0, 0, 0.10)), thigh, shin, (sx * 0.15, -1, 0))
            bones[f"thigh_{side}"] = look(root, knee)
            bones[f"shin_{side}"] = look(knee, ankle)
            bones[f"foot_{side}"] = T(ankle) @ R("Z", sx * 0.14)
        return bones, points

    def base_pose(stance: float) -> dict[str, Any]:
        return {"hip": V((0, 0.02, 1.20)), "lean": 0.06, "twist": 0.0, "head_yaw": 0.0, "head_pitch": -0.28,
                "hand_r": V((-0.60, -0.10, 1.28)), "hand_l": V((0.60, -0.10, 1.28)),
                "foot_r": V((-stance, -0.06, 0)), "foot_l": V((stance, 0.08, 0))}  # fmt: skip

    def idle_breath(p: dict[str, Any], i: int) -> float:
        b = math.sin(2 * math.pi * i / 4)
        p["hip"] = p["hip"] + V((0, 0, 0.03 * b))
        return b

    def walk_legs(p: dict[str, Any], i: int, stride: float = 0.44, lift: float = 0.42) -> float:
        """8-frame cycle: each foot slides back on the ground, then swings forward lifted."""
        ph = i / 8
        for side, off in (("r", 0.0), ("l", 0.5)):
            u = (ph + off) % 1.0
            sx = -1 if side == "r" else 1
            y = -stride * math.cos(2 * math.pi * u)
            z = lift * max(0.0, math.sin(2 * math.pi * (u - 0.5))) if u > 0.5 else 0.0
            p[f"foot_{side}"] = V((sx * 0.21, y, z))
        p["hip"] = V((0.035 * math.sin(2 * math.pi * ph), 0.0, 1.14 + 0.08 * abs(math.sin(2 * math.pi * ph))))
        p["twist"] = 0.16 * math.cos(2 * math.pi * ph)
        p["lean"] = 0.14
        return math.cos(2 * math.pi * ph)

    def fall(i: int) -> tuple[Matrix, float]:
        """Buckle, then topple backwards. The pivot slides so the body stays on its ground point."""
        angle = [0.06, 0.22, 0.62, 1.12, 1.50, 1.50][i]
        drop = [0.08, 0.30, 0.34, 0.20, 0.10, 0.08][i]
        slide = 1.15 * math.sin(angle)
        turn = R("Z", 1.05 * smooth(0, 4, i))
        m = turn @ T((0, -slide, 0.17 * math.sin(angle))) @ R("X", -angle)
        return m, drop

    # ---- huntress --------------------------------------------------------
    HUNTRESS = {"girth": 0.95, "shoulder": 0.36, "skin": "#bd8862", "hair": "#3a2418", "tunic": "#58743c",
                "belt": "#4a2f20", "trim": "#d8b25a", "legs": "#4b3a2c", "boots": "#5a3420", "sleeve": "#8c4a2a",
                "bracer": "#6e3b20"}  # fmt: skip
    BOW_TIPS = (V((0, 0.24, 1.02)), V((0, 0.24, -1.02)))

    def huntress_build(rig: Rig) -> None:
        c = HUNTRESS
        humanoid_body(rig, c)
        hood = "#72402c"
        # hood: open in front (angle 270), pointed at the back
        rig.add("head", lathe([(0.31, 0.00), (0.345, 0.20), (0.335, 0.40), (0.25, 0.54), (0.07, 0.63)], 22, 1.0, 1.05,
                              arc=(-48, 228)), paint(hood), T((0, 0.02, 0.02)))  # fmt: skip
        rig.add("head", lathe([(0.34, 0.44), (0.27, 0.55), (0.07, 0.64)], 22, 1.0, 1.05, arc=(228, 312)), paint(hood), T((0, 0.02, 0.02)))
        # stitched rim around the hood opening
        rim_path = [(0.205, -0.245, 0.03), (0.245, -0.27, 0.22), (0.215, -0.285, 0.42), (0.0, -0.30, 0.50),
                    (-0.215, -0.285, 0.42), (-0.245, -0.27, 0.22), (-0.205, -0.245, 0.03)]
        rig.add("head", tube(rim_path, [0.035] * len(rim_path), 6), paint("#b89058"), line=0.014)
        rig.add("torso", tube([(-0.30, -0.14, 0.72), (-0.05, -0.245, 0.45), (0.20, -0.21, 0.20)], [0.038] * 3, 6), paint("#3a2418"), line=0.012)
        rig.add("torso", box(0.17, 0.11, 0.18, 0.04), paint("#7c5130"), T((0.25, -0.17, 0.08)), 0.018)
        for side in "rl":
            rig.add(f"shin_{side}", lathe([(0.165, 0.20), (0.185, 0.25), (0.17, 0.31)], 16), paint("#8a6038"), line=0.018)
        rig.add("cape", lathe([(0.535, -1.03), (0.52, -0.94)], 14, 1.05, 0.78, arc=(18, 162)), paint("#a47a46"), line=0.012)
        rig.add("head", tube([(0, 0.18, 0.55), (0, 0.38, 0.55), (0, 0.55, 0.45)], [0.15, 0.09, 0.01]), paint(hood))
        rig.add("head", tube([(0.30, 0.02, 0.42), (0.42, 0.16, 0.66), (0.44, 0.34, 0.82)], [0.03, 0.075, 0.005]), paint("#efe3c4"), line=0.018)
        # shoulder mantle and cloak
        rig.add("torso", lathe([(0.48, 0.62), (0.40, 0.78), (0.24, 0.96), (0.14, 1.02)], 22, 1.0, 0.82), paint(hood))
        rig.add("cape", lathe([(0.52, -1.02), (0.44, -0.62), (0.33, -0.2), (0.28, 0.0)], 14, 1.05, 0.78, arc=(18, 162)), paint("#5e2e1e"))
        # tabard flaps so the waist has a shape
        rig.add("torso", box(0.27, 0.05, 0.46, 0.02), paint(c["tunic"]), T((0, -0.21, -0.13)), 0.018)
        # quiver over the right shoulder
        q = T((-0.14, 0.34, 0.66)) @ R("Y", -0.55)
        rig.add("torso", lathe([(0.11, -0.42), (0.14, 0.36), (0.15, 0.40)], 14), paint("#6e3b20"), q)
        for dx, dy, col in ((-0.07, 0.02, "#e8dcc0"), (0.05, -0.04, "#d0492f"), (0.02, 0.07, "#e8dcc0"), (-0.01, -0.02, "#d0492f")):
            rig.add("torso", capsule(0.022, 0.022, 0.34), paint("#a57b48"), q @ T((dx, dy, 0.34)), 0.014)
            rig.add("torso", lathe([(0.015, 0.0), (0.075, 0.05), (0.06, 0.2), (0.01, 0.26)], 4, smooth=False), paint(col), q @ T((dx, dy, 0.56)), 0.014)
        # recurve bow: long axis Z, belly toward -Y
        pts = [(0, 0.24, -1.02), (0, 0.13, -0.90), (0, 0.17, -0.70), (0, 0.02, -0.40), (0, -0.07, -0.12),
               (0, -0.07, 0.12), (0, 0.02, 0.40), (0, 0.17, 0.70), (0, 0.13, 0.90), (0, 0.24, 1.02)]  # fmt: skip
        rig.add("bow", tube(pts, [0.028, 0.045, 0.062, 0.07, 0.062, 0.062, 0.07, 0.062, 0.045, 0.028]), paint("#d49148"))
        rig.add("bow", capsule(0.075, 0.075, 0.18), paint("#3f6a35"), T((0, -0.07, -0.09)), 0.016)
        for name in ("string_t", "string_b"):
            rig.add(name, lathe([(0.016, 0.0), (0.016, 1.0)], 6), flat("#f2ead2"), line=0)
        rig.add("arrow", capsule(0.028, 0.028, 1.18), paint("#c9a06a"), line=0.014)
        rig.add("arrow", lathe([(0.10, 1.16), (0.005, 1.42)], 4, smooth=False), paint("#dfe8f2"), line=0.016)
        rig.add("arrow", lathe([(0.02, 0.0), (0.09, 0.02), (0.02, 0.26)], 4, smooth=False), paint("#d0492f"), line=0.014)
        rig.add("charge", ball(0.13), flat("#c8ffb0"), line=0)

    def huntress_pose(clip: str, i: int, yaw: float) -> tuple[dict[str, Matrix], Matrix]:
        p = base_pose(0.24)
        root = Matrix()
        pull: Any = None  # where the drawing hand holds the string
        arrow = charge = False
        cape = 0.10
        aim = V((0, -1, 0))
        # cant the bow so it shows a curve head-on; upright in side views, where a cant would point at the camera
        cant = 0.45 * math.cos(yaw)
        up = V((cant, -0.12, 1)).normalized()  # bow long axis
        p["hand_l"] = V((0.66, -0.46, 1.30))
        p["hand_r"] = V((-0.55, -0.05, 1.22))
        if clip == "idle":
            b = idle_breath(p, i)
            p["hand_l"] += V((0, 0, 0.03 * b))
            p["head_yaw"] = 0.05 * b
            cape += 0.04 * b
        elif clip == "walk":
            swing = walk_legs(p, i)
            p["hand_r"] = V((-0.52, 0.02 + 0.34 * swing, 1.28 + 0.06 * abs(swing)))
            p["hand_l"] = V((0.66, -0.42 - 0.14 * swing, 1.36))
            cape = 0.42 + 0.10 * math.sin(4 * math.pi * i / 8)
        elif clip in ("attack", "cast"):
            cast = clip == "cast"
            elev = keys([0.15, 0.28, 0.30, 0.30, 0.26, 0.15] if cast else [0, 0, 0, 0, 0, 0], i)
            aim = V((0, -math.cos(elev), math.sin(elev)))
            draw = keys([0.15, 0.55, 0.95, 1.0, 0.0, 0.0], i)
            p["twist"] = keys([-0.45, -0.85, -1.0, -1.0, -0.9, -0.4], i)
            p["foot_l"] = V((0.14, -0.38, 0))
            p["foot_r"] = V((-0.26, 0.32, 0))
            p["hip"] = V((0, keys([0.0, 0.02, 0.06, 0.08, -0.04, 0.0], i), 1.13))
            p["lean"] = keys([0.05, 0.0, -0.05, -0.07, 0.10, 0.06], i) - elev * 0.25
            chest = V((0, 0, 1.86))
            p["hand_l"] = chest + aim * keys([0.62, 0.80, 0.86, 0.86, 0.90, 0.72], i) + V((0.20, 0, keys([-0.25, 0, 0, 0, 0, -0.3], i)))
            pull = p["hand_l"] - aim * (0.16 + 0.66 * draw)
            p["hand_r"] = pull if i < 4 else V((-0.34, 0.16, 1.92)) if i == 4 else V((-0.5, 0.05, 1.4))
            up = V((cant, 0, 1)).normalized()
            up = (up - aim * up.dot(aim)).normalized()
            arrow = i < 4
            charge = cast and i in (1, 2, 3)
            if i >= 4:
                pull = None
            cape = keys([0.12, 0.10, 0.08, 0.08, 0.30, 0.20], i)
        else:  # death
            root, drop = fall(i)
            p["hip"] = V((0, 0.02, 1.20 - drop))
            p["lean"] = keys([-0.15, 0.25, 0.05, -0.1, -0.05, -0.05], i)
            p["head_pitch"] = keys([-0.3, 0.2, 0.3, 0.1, 0.0, 0.0], i)
            p["hand_r"] = V((-0.62 - 0.2 * smooth(0, 4, i), -0.25, 1.35 - 0.2 * smooth(0, 4, i)))
            p["hand_l"] = V((0.75 + 0.1 * smooth(0, 4, i), -0.25, 1.30 - 0.2 * smooth(0, 4, i)))
            up = V((cant + 0.8 * smooth(1, 4, i), -0.12 * (1 - smooth(1, 4, i)), 1)).normalized()
            cape = keys([0.2, 0.3, 0.25, 0.12, 0.0, 0.0], i)
        bones, pts = humanoid_pose(HUNTRESS, p)
        grip = pts["hand_l"]
        y = -aim
        x = y.cross(up).normalized()
        bow = T(grip) @ Matrix((x, y, up)).transposed().to_4x4()
        bones["bow"] = bow
        tips = [bow @ t for t in BOW_TIPS]
        mid = pts["hand_r"] if pull is not None else (tips[0] + tips[1]) / 2
        for name, tip in zip(("string_t", "string_b"), tips):
            bones[name] = look(tip, mid) @ S(1, 1, (mid - tip).length)
        if arrow:
            nock = pts["hand_r"]
            bones["arrow"] = look(nock, nock + (grip - nock))
            if charge:
                bones["charge"] = T(nock + (grip - nock).normalized() * 1.34) @ S(*[0.7 + 0.25 * i] * 3)
        bones["cape"] = pts["torso"] @ T((0, 0.14, 0.78)) @ R("X", cape)
        return bones, root

    # ---- rhedan ----------------------------------------------------------
    RHEDAN = {"girth": 1.28, "shoulder": 0.56, "skin": "#ad744f", "hair": "#221712", "tunic": "#2e5d70",
              "belt": "#5a3420", "trim": "#c9b47a", "legs": "#353a44", "boots": "#3d2a22", "sleeve": "#31414d",
              "bracer": "#7a4a2a"}  # fmt: skip

    def rhedan_build(rig: Rig) -> None:
        c = RHEDAN
        humanoid_body(rig, c)
        steel, iron, rust = "#6c7a8c", "#8b98a8", "#9a4e32"
        rig.add("head", ball(0.19, 0.13, 0.09), paint(c["hair"], 0.6), T((0.02, -0.15, 0.55)) @ R("X", 0.4), 0.016)
        for x in (-0.26, -0.13, 0.13, 0.26):
            rig.add("torso", ball(0.04), paint(c["trim"]), T((x, -math.sqrt(max(0.0, 1 - (x / 0.37) ** 2)) * 0.275, 0.15)), 0.012)
        for side in "rl":
            rig.add(f"shin_{side}", lathe([(0.215, 0.20), (0.245, 0.26), (0.22, 0.33)], 16), paint("#8b98a8"), line=0.02)
        # cropped hair and jaw
        rig.add("head", lathe([(0.30, 0.34), (0.295, 0.46), (0.22, 0.57), (0.07, 0.62)], 20, 1.0, 1.0), paint(c["hair"], 0.6), T((0, 0.015, 0)))
        rig.add("head", lathe([(0.30, 0.10), (0.30, 0.42)], 18, arc=(-10, 190)), paint(c["hair"], 0.6))
        rig.add("head", box(0.40, 0.18, 0.19, 0.08), paint("#3c261b", 0), T((0, -0.19, 0.07)), 0.016)
        # big left pauldron, small leather right one
        rig.add("torso", lathe([(0.33, -0.10), (0.31, 0.06), (0.21, 0.18), (0.05, 0.23)], 18), paint(steel), T((0.55, 0.0, 0.78)) @ R("Y", 0.45))
        rig.add("torso", lathe([(0.345, -0.10), (0.345, -0.03)], 18), paint(c["trim"]), T((0.55, 0.0, 0.78)) @ R("Y", 0.45), 0.018)
        rig.add("torso", lathe([(0.29, 0.085), (0.27, 0.12)], 18), paint("#3f4856"), T((0.55, 0.0, 0.78)) @ R("Y", 0.45), 0)
        for a in (-0.5, 0.35, 1.2):
            rig.add("torso", lathe([(0.07, 0.0), (0.005, 0.22)], 8), paint(steel), T((0.55, 0.0, 0.78)) @ R("Y", a) @ T((0, 0, 0.23)), 0.016)
        rig.add("torso", lathe([(0.24, -0.06), (0.21, 0.08), (0.06, 0.17)], 16), paint("#7a4a2a"), T((-0.55, 0.0, 0.80)) @ R("Y", -0.45))
        # open collar and chain slung across the chest
        rig.add("torso", box(0.22, 0.06, 0.34, 0.02), paint(c["skin"]), T((0, -0.335, 0.70)) @ R("X", -0.2), 0.016)
        for k in range(9):
            t = k / 8
            pos = V((0.42 - 0.72 * t, -0.33 - 0.07 * math.sin(math.pi * t), 0.82 - 0.66 * t))
            rig.add("torso", torus(0.07, 0.026), paint("#939ca8"), T(pos) @ R("Y", 0.8) @ R("Z", 1.1 if k % 2 else 0), 0.012)
        for sx in (-1, 1):
            rig.add("torso", box(0.30, 0.07, 0.55, 0.02), paint(c["tunic"]), T((sx * 0.20, -0.245, -0.17)) @ R("Y", -sx * 0.12), 0.018)
        rig.add("cape", lathe([(0.50, -0.85), (0.38, -0.35), (0.31, 0.0)], 12, 1.1, 0.8, arc=(30, 150)), paint("#24465a"))
        # the anchor: +Z from ring end (grip) to the crown, flukes in the X/Z plane
        rig.add("weapon", capsule(0.085, 0.10, 1.80), paint(iron), T((0, 0, -0.30)))
        rig.add("weapon", torus(0.19, 0.058), paint(steel), T((0, 0, -0.52)))
        rig.add("weapon", tube([(-0.40, 0, -0.14), (0, 0, -0.14), (0.40, 0, -0.14)], [0.062, 0.075, 0.062]), paint("#8a5a34"))
        for sx in (-1, 1):
            rig.add("weapon", ball(0.095), paint(steel), T((sx * 0.43, 0, -0.14)), 0.02)
        arm = [(-0.66, 0, 1.12), (-0.52, 0, 1.34), (-0.28, 0, 1.50), (0, 0, 1.56), (0.28, 0, 1.50), (0.52, 0, 1.34), (0.66, 0, 1.12)]
        rig.add("weapon", tube(arm, [0.085, 0.115, 0.14, 0.16, 0.14, 0.115, 0.085]), paint(iron))
        for sx in (-1, 1):
            fluke = mesh_from([(0, -0.07, 0.30), (0, 0.07, 0.30), (-0.20, 0, -0.04), (0.22, 0, -0.06), (0.0, 0, -0.02)],
                              [(0, 2, 4), (0, 4, 3), (1, 4, 2), (1, 3, 4), (0, 3, 1), (0, 1, 2)], False)  # fmt: skip
            rig.add("weapon", fluke, paint(steel), T((sx * 0.68, 0, 1.08)) @ R("Y", -sx * 0.35), 0.022)
        rig.add("weapon", lathe([(0.125, 1.30), (0.135, 1.40), (0.125, 1.46)], 12), paint(rust), line=0.014)
        rig.add("weapon", lathe([(0.10, 0.0), (0.105, 0.34)], 12), paint("#5a3420"), T((0, 0, -0.02)), 0.014)
        for k, (obj, bone, m) in enumerate(rig.parts):
            if bone == "weapon":
                rig.parts[k] = (obj, bone, S(0.80, 0.80, 0.80) @ m)
        rig.add("impact", torus(0.45, 0.05), flat("#bfefff"), R("X", math.pi / 2), 0)

    def rhedan_pose(clip: str, i: int, yaw: float) -> tuple[dict[str, Matrix], Matrix]:
        p = base_pose(0.34)
        p["hip"] = V((0, 0.02, 1.16))
        root = Matrix()
        cape = 0.10
        # carried over the right shoulder: the crown sits beside the head
        grip, d, two = V((-0.62, -0.40, 1.40)), V((-0.36, 0.34, 0.82)), False
        p["hand_l"] = V((0.72, -0.12, 1.22))
        impact = None
        if clip == "idle":
            b = idle_breath(p, i)
            grip = grip + V((0, 0, 0.035 * b))
            p["hand_l"] += V((0.02 * b, 0, 0.04 * b))
            p["head_yaw"] = 0.05 * b
        elif clip == "walk":
            swing = walk_legs(p, i, 0.44, 0.42)
            grip = grip + V((0, -0.03 * swing, 0.05 * abs(swing)))
            p["hand_l"] = V((0.72, 0.05 - 0.40 * swing, 1.24 + 0.08 * abs(swing)))
            cape = 0.34 + 0.08 * math.sin(4 * math.pi * i / 8)
        elif clip == "attack":
            # wide two-handed sweep from the right, across the front, to the left
            two = True
            sweep = keys([-1.5, -2.2, -0.75, 0.25, 1.35, 0.3], i)  # 0 = straight ahead
            lift = keys([0.35, 0.40, 0.05, -0.10, -0.12, 0.25], i)
            d = V((math.sin(sweep), -math.cos(sweep), lift))
            grip = V((math.sin(sweep) * 0.30, -0.30 - math.cos(sweep) * 0.20, keys([1.55, 1.70, 1.45, 1.35, 1.35, 1.45], i)))
            p["twist"] = keys([-0.45, -0.70, -0.10, 0.25, 0.65, 0.15], i)
            p["lean"] = keys([0.0, -0.05, 0.18, 0.26, 0.20, 0.10], i)
            p["foot_l"] = V((0.28, keys([-0.1, -0.1, -0.35, -0.42, -0.42, -0.2], i), 0))
            p["foot_r"] = V((-0.36, 0.20, 0))
            p["hip"] = V((0, keys([0.05, 0.10, -0.08, -0.14, -0.12, 0.0], i), 1.10))
            cape = keys([0.15, 0.1, 0.3, 0.45, 0.5, 0.25], i)
        elif clip == "cast":
            # hoist overhead, slam the crown into the ground
            two = True
            d = V(keys([(-0.3, 0.2, 0.9), (0.45, 0.1, 0.9), (0.35, 0.15, 0.92), (0.75, -0.35, 0.40), (0.60, -0.60, -0.45), (0.60, -0.55, -0.55)], i))
            grip = V(keys([(-0.12, -0.50, 1.60), (-0.20, -0.25, 2.15), (-0.20, -0.15, 2.20), (-0.10, -0.50, 1.70), (0.05, -0.36, 1.08), (0.05, -0.36, 1.05)], i))
            p["lean"] = keys([0.0, -0.18, -0.26, 0.20, 0.55, 0.46], i)
            p["hip"] = V((0, keys([0.0, 0.08, 0.10, -0.05, -0.02, 0.0], i), keys([1.10, 1.22, 1.24, 1.14, 0.90, 0.92], i)))
            p["foot_l"] = V((0.34, -0.28, 0))
            p["foot_r"] = V((-0.36, 0.22, 0))
            p["head_pitch"] = keys([0, -0.2, -0.25, 0.0, 0.15, 0.1], i)
            cape = keys([0.1, 0.05, 0.0, 0.3, 0.6, 0.35], i)
            if i >= 4:
                impact = i
        else:  # death
            root, drop = fall(i)
            p["hip"] = V((0, 0.02, 1.16 - drop))
            p["lean"] = keys([-0.12, 0.28, 0.05, -0.08, -0.04, -0.04], i)
            p["head_pitch"] = keys([-0.3, 0.2, 0.3, 0.1, 0.0, 0.0], i)
            s = smooth(0, 4, i)
            grip = V((-0.62, -0.35, 1.45 - 0.35 * s))
            d = V((-0.42 - 0.2 * s, 0.40 - 0.4 * s, 0.80 - 0.7 * s))
            p["hand_l"] = V((0.85 + 0.1 * s, -0.20, 1.35 - 0.25 * s))
            cape = keys([0.2, 0.3, 0.2, 0.1, 0.0, 0.0], i)
        d.normalize()
        p["hand_r"] = grip
        if two:
            p["hand_l"] = grip + d * 0.36
        bones, pts = humanoid_pose(RHEDAN, p)
        hand = pts["hand_r"]
        # roll the flat of the anchor toward the camera for every facing
        local_view = R("Z", -yaw) @ view
        bones["weapon"] = look(hand, hand + d, local_view)
        bones["cape"] = pts["torso"] @ T((0, 0.20, 0.72)) @ R("X", cape)
        if impact is not None:
            head = hand + d * 1.0
            k = 0.8 if impact == 4 else 1.1
            bones["impact"] = T((head.x, head.y, 0.04)) @ S(k, k, 1)
        return bones, root

    # ---- minions ---------------------------------------------------------
    # Few large smooth shapes: no brush noise and no ink shells (a shell would also black out the AO).
    # Depth between parts comes from AO, the single dark edge is added to the finished frame.
    def clean(hex_: str, shine: float = 0.0) -> Any:
        def build(nt: Any, node: Callable[..., Any]) -> Any:
            geo = node("ShaderNodeNewGeometry")
            normal = geo.outputs["Normal"]

            def dot(v: Any) -> Any:
                return node("ShaderNodeVectorMath", _operation="DOT_PRODUCT", i0=normal, i1=v).outputs["Value"]

            def remap(value: Any, a: float, b: float, c: float, d: float) -> Any:
                return node(
                    "ShaderNodeMapRange", _interpolation_type="SMOOTHSTEP", i0=value, i1=a, i2=b, i3=c, i4=d
                ).outputs["Result"]

            def math_(op: str, a: Any, b: Any) -> Any:
                return node("ShaderNodeMath", _operation=op, i0=a, i1=b).outputs["Value"]

            def vmath(op: str, a: Any, b: Any) -> Any:
                return node("ShaderNodeVectorMath", _operation=op, i0=a, i1=b).outputs["Vector"]

            def scale(v: Any, k: Any) -> Any:
                n = node("ShaderNodeVectorMath", _operation="SCALE", i0=v)
                if isinstance(k, float):
                    n.inputs["Scale"].default_value = k
                else:
                    nt.links.new(k, n.inputs["Scale"])
                return n.outputs["Vector"]

            # two soft steps: cool shadow -> base -> warm light
            ramp = node("ShaderNodeValToRGB", i0=remap(dot(key), -1, 1, 0, 1))
            stops = ramp.color_ramp.elements
            tones = [(0.38, (0.21, 0.21, 0.32)), (0.56, (0.52, 0.49, 0.50)), (0.74, (0.58, 0.54, 0.52)), (0.95, (1.08, 0.97, 0.80))]
            stops[0].position, stops[1].position = tones[0][0], tones[-1][0]
            stops[0].color, stops[1].color = (*tones[0][1], 1), (*tones[-1][1], 1)
            for pos, col in tones[1:-1]:
                stops.new(pos).color = (*col, 1)
            col = vmath("MULTIPLY", ramp.outputs["Color"], linear(hex_)[:3])
            # one broad, faint mottle so large surfaces look brushed rather than moulded
            mottle = node("ShaderNodeTexNoise", i0=node("ShaderNodeTexCoord").outputs["Object"], i2=3.5, i3=0.0).outputs["Fac"]
            col = scale(col, remap(mottle, 0.35, 0.65, 0.90, 1.10))
            ao = node("ShaderNodeAmbientOcclusion", _samples=16, i1=0.30).outputs["AO"]
            z = node("ShaderNodeSeparateXYZ", i0=geo.outputs["Position"]).outputs["Z"]
            col = scale(col, math_("MULTIPLY", remap(ao, 0.2, 0.95, 0.35, 1.0), remap(z, 0.0, 1.0, 0.66, 1.06)))
            facing = node("ShaderNodeVectorMath", _operation="DOT_PRODUCT", i0=normal, i1=geo.outputs["Incoming"])
            edge = math_("MULTIPLY", remap(facing.outputs["Value"], 0.55, 0.15, 0, 1), remap(dot(rim), 0.1, 0.6, 0, 1))
            col = vmath("ADD", col, scale(linear("#8fc8ff")[:3], math_("MULTIPLY", edge, 0.22)))
            if shine:  # one broad glint so metal reads as metal
                half = (key - view).normalized()
                glint = remap(dot(half), 0.82, 0.99, 0.0, shine * 0.7)
                col = vmath("ADD", col, scale(linear("#dfe6f0")[:3], glint))
            return node("ShaderNodeEmission", i0=col).outputs["Emission"]

        return material(f"clean{hex_}{shine}", build)

    STEEL, IRON, DARK = "#6c7a8c", "#8b98a8", "#3f4450"
    # the team hues of art-style.md, a step deeper so lit cloth does not outshine the champion paintings
    CLOTH = {"blue": "#2b69a8", "red": "#ab2f47"}
    LEATHER, BOOT, WOOD, BRASS, SKIN = "#6a4030", "#4a3128", "#7c5433", "#a98049", "#b07a57"
    GLOW = {"blue": ("#dff6ff", "#4fb4ff"), "red": ("#ffe1e6", "#ff5c7e")}

    def glow(hex_: str, strength: float) -> Any:
        """Emission that fades out toward the silhouette, so light has no cut-out edge."""

        def build(nt: Any, node: Callable[..., Any]) -> Any:
            geo = node("ShaderNodeNewGeometry")
            facing = node("ShaderNodeVectorMath", _operation="DOT_PRODUCT", i0=geo.outputs["Normal"], i1=geo.outputs["Incoming"])
            fade = node("ShaderNodeMath", _operation="POWER", i0=facing.outputs["Value"], i1=2.0).outputs["Value"]
            mix = node("ShaderNodeMath", _operation="MULTIPLY", i0=fade, i1=strength).outputs["Value"]
            back = node("ShaderNodeMath", _operation="SUBTRACT", i0=1.0, i1=geo.outputs["Backfacing"]).outputs["Value"]
            mix = node("ShaderNodeMath", _operation="MULTIPLY", i0=mix, i1=back).outputs["Value"]
            light = node("ShaderNodeEmission", i0=linear(hex_)).outputs["Emission"]
            clear = node("ShaderNodeBsdfTransparent").outputs["BSDF"]
            return node("ShaderNodeMixShader", i0=mix, i1=clear, i2=light).outputs["Shader"]

        return material(f"glow{hex_}{strength}", build)

    def part(rig: Rig, bone: str, mesh: Any, hex_: str, m: Matrix | None = None, shine: float = 0.0) -> None:
        rig.add(bone, mesh, clean(hex_, shine), m, line=0)

    def plate(outline: list[tuple[float, float]], depth: float) -> Any:
        """Flat polygon in the X/Z plane, extruded toward -Y, with a soft edge."""
        n = len(outline)
        bm = bmesh.new()
        verts = [bm.verts.new((x, y, z)) for y in (0.0, -depth) for x, z in outline]
        bm.faces.new(verts[:n])
        bm.faces.new(verts[n:][::-1])
        for i in range(n):
            bm.faces.new((verts[i], verts[(i + 1) % n], verts[n + (i + 1) % n], verts[n + i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=depth * 0.3, segments=2, affect="EDGES")
        me = bpy.data.meshes.new("p")
        bm.to_mesh(me)
        bm.free()
        return me

    # one family of soldiers: shorter legs than a champion, larger head, hands and weapons
    MELEE = {"girth": 1.22, "shoulder": 0.43, "thigh": 0.53, "shin": 0.53, "upper": 0.43, "fore": 0.43,
             "neck": 0.80, "shoulder_z": 0.60, "head": 0.94}  # fmt: skip
    CASTER = {**MELEE, "girth": 1.05, "shoulder": 0.37}
    SUPER = {**MELEE, "girth": 1.62, "shoulder": 0.66, "upper": 0.50, "fore": 0.50, "shoulder_z": 0.66, "head": 0.96, "neck": 0.86}

    def soldier_legs(rig: Rig, c: dict[str, Any], legs: str = DARK) -> None:
        g = c["girth"]
        for side in "rl":
            part(rig, f"thigh_{side}", capsule(0.16 * g, 0.13 * g, c["thigh"]), legs)
            part(rig, f"shin_{side}", capsule(0.13 * g, 0.12 * g, c["shin"]), legs)
            part(rig, f"shin_{side}", lathe([(0.15 * g, 0.12), (0.19 * g, 0.19), (0.165 * g, c["shin"] + 0.02)], 16), BOOT)
            part(rig, f"shin_{side}", lathe([(0.185 * g, 0.12), (0.20 * g, 0.20)], 16), LEATHER)
            part(rig, f"foot_{side}", box(0.29 * g, 0.44, 0.22, 0.09), BOOT, T((0, -0.09, 0.0)))

    def soldier_arms(rig: Rig, c: dict[str, Any], sleeve: str, glove: str = LEATHER) -> None:
        g = c["girth"]
        for side in "rl":
            part(rig, f"uarm_{side}", capsule(0.14 * g, 0.11 * g, c["upper"]), sleeve)
            part(rig, f"farm_{side}", capsule(0.11 * g, 0.10 * g, c["fore"]), sleeve)
            part(rig, f"farm_{side}", lathe([(0.12 * g, 0.12), (0.15 * g, 0.20), (0.135 * g, c["fore"])], 16), LEATHER)
            part(rig, f"hand_{side}", ball(0.13 * g), glove)

    def face(rig: Rig) -> None:
        part(rig, "head", ball(0.27, 0.26, 0.29), SKIN, T((0, 0, 0.24)))
        for sx in (-1, 1):
            part(rig, "head", ball(0.050, 0.03, 0.034), "#2a1a14", T((sx * 0.100, -0.250, 0.245)))

    def tabard(rig: Rig, c: dict[str, Any], col: str) -> None:
        """Front and back panels from the chest to the knees: the large team-colour area."""
        g, w = c["girth"], c["shoulder"]
        profile = [(0.33 * g, -0.30), (0.31 * g, 0.02), (0.285 * g, 0.16), (w * 0.84, 0.50), (w * 0.80, 0.66), (w * 0.50, 0.80)]
        for arc in ((232, 308), (52, 128)):
            part(rig, "torso", lathe(profile, 14, 1.06, 0.80, arc=arc), col)
            part(rig, "torso", lathe([(0.34 * g, -0.31), (0.33 * g, -0.23)], 14, 1.08, 0.82, arc=arc), "#b4925c")

    def melee_build(rig: Rig, team: str) -> None:
        c, col = MELEE, CLOTH[team]
        g, w = c["girth"], c["shoulder"]
        soldier_legs(rig, c)
        part(rig, "torso", lathe([(0.26 * g, -0.12), (0.27 * g, 0.16), (w * 0.82, 0.50), (w * 0.78, 0.66), (w * 0.50, 0.80),
                                  (0.14, 0.88)], 22, 1.0, 0.72), DARK, shine=0.10)  # fmt: skip
        tabard(rig, c, col)
        part(rig, "torso", tube([(-0.36, -0.20, 0.64), (-0.06, -0.335, 0.40), (0.28, -0.26, 0.14)], [0.045] * 3, 8), LEATHER)
        part(rig, "torso", lathe([(0.315 * g, 0.05), (0.31 * g, 0.17)], 22, 1.06, 0.82), LEATHER)
        soldier_arms(rig, c, DARK)
        for sx in (-1, 1):
            part(rig, "torso", ball(0.21, 0.21, 0.17), STEEL, T((sx * w * 0.95, 0, 0.66)) @ R("Y", sx * 0.35), 0.35)
        face(rig)
        # kettle helm: dome, brim and nose guard
        part(rig, "head", lathe([(0.33, 0.33), (0.31, 0.47), (0.23, 0.58), (0.09, 0.65), (0.01, 0.66)], 24), STEEL, shine=0.45)
        part(rig, "head", lathe([(0.39, 0.29), (0.34, 0.37)], 24), IRON, shine=0.3)
        part(rig, "head", lathe([(0.30, 0.02), (0.315, 0.34)], 20, arc=(-28, 208)), STEEL, shine=0.25)
        part(rig, "head", box(0.07, 0.06, 0.20, 0.02), IRON, T((0, -0.30, 0.26)), 0.2)
        # heater shield
        outline = [(-0.36, 0.40), (0.36, 0.40), (0.37, 0.05), (0.27, -0.26), (0.0, -0.52), (-0.27, -0.26), (-0.37, 0.05)]
        part(rig, "shield", plate(outline, 0.09), col)
        part(rig, "shield", tube([(x, -0.07, z) for x, z in [*outline, outline[0]]], [0.047] * 8, 8), IRON, shine=0.3)
        part(rig, "shield", ball(0.12, 0.08, 0.12), BRASS, T((0, -0.11, 0.02)), 0.35)
        # short broad sword
        part(rig, "weapon", capsule(0.06, 0.06, 0.20), LEATHER, T((0, 0, -0.11)))
        part(rig, "weapon", ball(0.085), BRASS, T((0, 0, -0.17)), 0.3)
        part(rig, "weapon", box(0.38, 0.11, 0.09, 0.03), BRASS, T((0, 0, 0.15)), 0.3)
        part(rig, "weapon", plate([(-0.10, 0.18), (0.10, 0.18), (0.09, 0.76), (0.0, 0.92), (-0.09, 0.76)], 0.06), IRON,
             T((0, 0.03, 0)), 0.5)  # fmt: skip

    def caster_build(rig: Rig, team: str) -> None:
        c, col = CASTER, CLOTH[team]
        g, w = c["girth"], c["shoulder"]
        robe = "#4b4350"
        soldier_legs(rig, c)
        part(rig, "torso", lathe([(0.47, -0.60), (0.40, -0.35), (0.29 * g, 0.04), (0.29 * g, 0.22), (w * 0.82, 0.54),
                                  (w * 0.60, 0.74), (0.14, 0.86)], 24, 1.0, 0.80), robe)  # fmt: skip
        part(rig, "torso", lathe([(0.315 * g, 0.04), (0.31 * g, 0.17)], 22, 1.0, 0.82), LEATHER)
        part(rig, "torso", box(0.14, 0.06, 0.12, 0.025), BRASS, T((0, -0.265, 0.10)), 0.3)
        soldier_arms(rig, c, robe)
        face(rig)
        # mantle and a pointed hood, open toward the front (angle 270)
        part(rig, "torso", lathe([(0.55, 0.40), (0.48, 0.60), (0.30, 0.80), (0.16, 0.90)], 28, 1.0, 0.84), col)
        part(rig, "torso", lathe([(0.565, 0.385), (0.55, 0.44)], 28, 1.0, 0.84), "#b4925c")
        hood = [(0.31, -0.02), (0.37, 0.18), (0.36, 0.40), (0.26, 0.58), (0.08, 0.74)]
        part(rig, "head", lathe(hood, 28, 1.0, 1.05, arc=(-52, 232)), col, T((0, 0.02, 0.02)))
        part(rig, "head", lathe(hood[2:], 10, 1.0, 1.05, arc=(232, 308)), col, T((0, 0.02, 0.02)))
        part(rig, "head", tube([(0, 0.02, 0.68), (0, 0.22, 0.80), (0, 0.50, 0.72)], [0.17, 0.09, 0.008]), col)
        trim = [(0.21, -0.24, 0.00), (0.255, -0.275, 0.22), (0.22, -0.29, 0.42), (0.0, -0.31, 0.54),
                (-0.22, -0.29, 0.42), (-0.255, -0.275, 0.22), (-0.21, -0.24, 0.00)]
        part(rig, "head", tube(trim, [0.034] * len(trim), 8), "#b4925c")
        part(rig, "torso", ball(0.09, 0.06, 0.09), BRASS, T((0, -0.45, 0.56)), 0.3)
        # staff: +Z from the grip up to the orb
        part(rig, "weapon", tube([(0, 0, -0.72), (0, 0, 0.30), (0, 0, 0.80)], [0.050, 0.062, 0.070]), WOOD)
        part(rig, "weapon", lathe([(0.07, 0.72), (0.10, 0.80), (0.17, 0.90)], 14), BRASS, shine=0.35)
        rig.add("weapon", ball(0.16), flat(GLOW[team][1]), T((0, 0, 1.00)), line=0)
        rig.add("weapon", ball(0.085), flat(GLOW[team][0]), T((-0.04, -0.11, 1.04)), line=0)
        rig.add("weapon", ball(0.29), glow(GLOW[team][1], 0.55), T((0, 0, 1.00)), line=0)
        rig.add("charge", ball(0.46), glow(GLOW[team][1], 0.95), line=0)
        rig.add("charge", ball(0.17), flat(GLOW[team][0]), line=0)

    def super_build(rig: Rig, team: str) -> None:
        c, col = SUPER, CLOTH[team]
        g, w = c["girth"], c["shoulder"]
        soldier_legs(rig, c)
        part(rig, "torso", lathe([(0.25 * g, -0.12), (0.26 * g, 0.14), (w * 0.82, 0.52), (w * 0.80, 0.72), (w * 0.48, 0.88),
                                  (0.16, 0.95)], 24, 1.0, 0.70), STEEL, shine=0.22)  # fmt: skip
        tabard(rig, c, col)
        part(rig, "torso", lathe([(0.305 * g, 0.03), (0.30 * g, 0.18)], 24, 1.06, 0.82), LEATHER)
        part(rig, "torso", ball(0.10, 0.07, 0.10), BRASS, T((0, -0.43, 0.10)), 0.35)
        soldier_arms(rig, c, DARK, DARK)
        for side, sx in (("r", -1), ("l", 1)):
            part(rig, f"farm_{side}", lathe([(0.17, 0.14), (0.22, 0.24), (0.19, 0.50)], 18), STEEL, shine=0.3)
            at = T((sx * w * 0.98, 0, 0.76)) @ R("Y", sx * 0.45)
            part(rig, "torso", lathe([(0.40, -0.12), (0.38, 0.06), (0.27, 0.20), (0.08, 0.27)], 22), col, at)
            part(rig, "torso", lathe([(0.42, -0.13), (0.42, -0.02)], 22), BRASS, at, 0.25)
        face(rig)
        part(rig, "head", lathe([(0.34, 0.26), (0.32, 0.46), (0.24, 0.57), (0.09, 0.63), (0.01, 0.64)], 24), STEEL, shine=0.45)
        part(rig, "head", lathe([(0.31, -0.02), (0.33, 0.30)], 22, arc=(-52, 232)), STEEL, shine=0.25)
        part(rig, "head", plate([(-0.23, -0.02), (0.23, -0.02), (0.25, 0.17), (-0.25, 0.17)], 0.09), IRON, T((0, -0.23, 0.0)), 0.25)
        part(rig, "head", box(0.62, 0.09, 0.09, 0.03), BRASS, T((0, -0.29, 0.36)), 0.3)
        for sx in (-1, 1):
            part(rig, "head", tube([(sx * 0.28, 0, 0.42), (sx * 0.47, 0, 0.50), (sx * 0.52, -0.02, 0.70)], [0.10, 0.068, 0.008]), "#b3a78c")
        # great maul: +Z from the grip to the head
        part(rig, "weapon", tube([(0, 0, -0.34), (0, 0, 0.90)], [0.075, 0.090]), WOOD)
        part(rig, "weapon", ball(0.12), BRASS, T((0, 0, -0.36)), 0.3)
        part(rig, "weapon", box(0.68, 0.42, 0.44, 0.09), STEEL, T((0, 0, 0.98)), 0.3)
        for sx in (-1, 1):
            part(rig, "weapon", box(0.11, 0.47, 0.49, 0.04), BRASS, T((sx * 0.25, 0, 0.98)), 0.25)

    def soldier_pose(kind: str, clip: str, i: int, yaw: float) -> tuple[dict[str, Matrix], Matrix]:
        c = {"melee": MELEE, "caster": CASTER, "super": SUPER}[kind]
        heavy = kind == "super"
        hip_z = 1.08
        p = base_pose(0.36 if heavy else 0.25)
        p["hip"] = V((0, 0.02, hip_z))
        p["head_pitch"] = -0.22
        root = Matrix()
        s = smooth(0, 4, i) if clip == "death" else 0.0
        swing = 0.0
        if clip == "idle":
            b = idle_breath(p, i)
        elif clip == "walk":
            swing = walk_legs(p, i, 0.40 if heavy else 0.46, 0.36 if heavy else 0.46)
            for side, sx in (("r", -1), ("l", 1)):
                p[f"foot_{side}"].x = sx * (0.34 if heavy else 0.22)
            p["hip"] = V((p["hip"].x, 0, hip_z - 0.07 + 0.13 * abs(math.sin(2 * math.pi * i / 8))))
        elif clip == "death":
            root, drop = fall(i)
            p["hip"] = V((0, 0.02, hip_z - drop * 0.7))
            p["lean"] = keys([-0.15, 0.25, 0.05, -0.08, -0.04, -0.04], i)
        lift = V((0, 0, 0.035 * b)) if clip == "idle" else V((0, 0, 0))
        charge = 0.0
        d = V((0, 0, 1))
        if kind == "melee":
            grip, d = V((-0.64, -0.20, 1.10)) + lift, V((-0.42, -0.30, 0.86))
            p["hand_l"] = V((0.42, -0.50, 1.18)) + lift
            if clip == "walk":
                grip = V((-0.64, -0.14 + 0.34 * swing, 1.14 + 0.07 * abs(swing)))
                p["hand_l"] = V((0.42, -0.50 - 0.12 * swing, 1.20))
            elif clip == "attack":
                d = V(keys([(-0.3, 0.0, 1.0), (-0.3, 0.55, 0.8), (-0.2, 0.45, 0.9), (0.2, -0.95, 0.20), (0.3, -0.85, -0.40), (-0.3, -0.45, 0.8)], i))
                grip = V(keys([(-0.66, -0.20, 1.45), (-0.70, 0.08, 1.75), (-0.66, 0.02, 1.85), (-0.36, -0.68, 1.50), (-0.30, -0.66, 0.98), (-0.62, -0.28, 1.15)], i))
            elif clip == "death":
                grip = V((-0.72 - 0.12 * s, -0.22, 1.15 - 0.2 * s))
                d = V((-0.42 - 0.5 * s, -0.30 + 0.2 * s, 0.86 - 0.8 * s))
                p["hand_l"] = V((0.68, -0.34, 1.16 - 0.2 * s))
        elif kind == "caster":
            grip, d = V((-0.60, -0.46, 1.18)) + lift, V((-0.10, -0.16, 1.0))
            p["hand_l"] = V((0.54, -0.20, 1.04)) + lift
            if clip == "walk":
                grip = V((-0.60, -0.44 + 0.14 * swing, 1.20))
                p["hand_l"] = V((0.54, -0.14 - 0.24 * swing, 1.06))
            elif clip == "attack":
                d = V(keys([(-0.1, 0.1, 1.0), (-0.1, 0.35, 0.95), (0.0, 0.2, 1.0), (0.1, -0.75, 0.66), (0.1, -0.70, 0.70), (-0.1, -0.2, 1.0)], i))
                grip = V(keys([(-0.60, -0.3, 1.30), (-0.58, -0.10, 1.55), (-0.52, -0.16, 1.66), (-0.38, -0.66, 1.42), (-0.40, -0.62, 1.36), (-0.58, -0.3, 1.22)], i))
                p["hand_l"] = V(keys([(0.54, -0.2, 1.1), (0.55, -0.45, 1.4), (0.50, -0.55, 1.55), (0.56, -0.05, 1.2), (0.54, -0.1, 1.15), (0.54, -0.2, 1.05)], i))
                charge = keys([0.0, 0.45, 0.85, 1.0, 0.55, 0.0], i)
            elif clip == "death":
                grip = V((-0.66 - 0.1 * s, -0.24, 1.18 - 0.25 * s))
                d = V((-0.1 - 0.9 * s, -0.05, 1.0 - 0.85 * s))
                p["hand_l"] = V((0.68, -0.24, 1.10 - 0.1 * s))
        else:  # super: maul over the right shoulder
            grip, d = V((-0.80, -0.44, 1.14)) + lift, V((-0.38, 0.30, 0.86))
            p["hand_l"] = V((0.90, -0.24, 1.04)) + lift
            if clip == "walk":
                grip = V((-0.80, -0.42 - 0.05 * swing, 1.16))
                p["hand_l"] = V((0.90, -0.14 - 0.30 * swing, 1.08))
            elif clip == "attack":  # overhead slam
                d = V(keys([(-0.3, 0.25, 0.9), (-0.1, 0.65, 0.75), (0.0, 0.5, 0.87), (0.05, -0.75, 0.66), (0.1, -0.90, -0.42), (-0.3, -0.1, 0.95)], i))
                grip = V(keys([(-0.70, -0.45, 1.40), (-0.50, -0.20, 1.95), (-0.45, -0.12, 2.05), (-0.34, -0.72, 1.62), (-0.30, -0.74, 0.86), (-0.66, -0.45, 1.10)], i))
                p["hand_l"] = V(keys([(0.6, -0.5, 1.3), (0.2, -0.3, 2.0), (0.2, -0.2, 2.1), (0.15, -0.85, 1.6), (0.15, -0.90, 0.85), (0.8, -0.3, 1.1)], i))
            elif clip == "death":
                grip = V((-0.90 - 0.1 * s, -0.35, 1.14 - 0.25 * s))
                d = V((-0.38 - 0.55 * s, 0.30 - 0.3 * s, 0.86 - 0.8 * s))
                p["hand_l"] = V((0.98, -0.24, 1.05 - 0.15 * s))
        if clip == "attack":
            p["twist"] = keys([-0.2, -0.45, -0.50, 0.25, 0.40, 0.0], i)
            p["lean"] = keys([0.0, -0.12, -0.14, 0.24, 0.34, 0.1], i)
            p["foot_l"] = V((p["foot_l"].x, keys([-0.1, -0.1, -0.15, -0.38, -0.38, -0.15], i), 0))
            p["hip"] = V((0, keys([0.0, 0.07, 0.09, -0.10, -0.12, 0.0], i), hip_z - keys([0.0, 0.0, 0.0, 0.04, 0.09, 0.0], i)))
        p["hand_r"] = grip + V((0, 0, hip_z - 0.97))
        d.normalize()
        p["hand_l"] = p["hand_l"] + V((0, 0, hip_z - 0.97))
        bones, pts = humanoid_pose(c, p)
        bones["head"] = bones["head"] @ S(*[c["head"]] * 3)
        hand = pts["hand_r"]
        bones["weapon"] = look(hand, hand + d, R("Z", -yaw) @ view)  # flat of the blade faces the camera
        if kind == "melee":
            bones["shield"] = T(pts["hand_l"] + V((0.08, -0.10, -0.02))) @ R("Z", 0.50) @ R("X", -0.14)
        if charge:
            bones["charge"] = T(hand + d * 1.02) @ S(charge, charge, charge)
        return bones, root

    # ---- siege cannon ----------------------------------------------------
    WHEEL_R, SPOKES = 0.56, 6

    def siege_build(rig: Rig, team: str) -> None:
        col = CLOTH[team]
        for side in "rl":
            bone = f"wheel_{side}"
            spin = R("Z", math.pi / 2)  # rings lie in the Y/Z plane
            part(rig, bone, torus(WHEEL_R - 0.05, 0.085), DARK, spin, 0.3)
            part(rig, bone, torus(WHEEL_R - 0.16, 0.07), WOOD, spin)
            for k in range(SPOKES):
                part(rig, bone, box(0.09, 0.09, WHEEL_R - 0.14, 0.02), WOOD,
                     R("X", 2 * math.pi * k / SPOKES) @ T((0, 0, (WHEEL_R - 0.14) / 2)))  # fmt: skip
            part(rig, bone, ball(0.17, 0.15, 0.15), BRASS, shine=0.35)
        part(rig, "carriage", tube([(-0.71, 0, WHEEL_R), (0.71, 0, WHEEL_R)], [0.09, 0.09]), DARK)
        # side cheeks in team colour, sloping back into a wooden trail that rests on the ground
        cheek = [(-0.46, 0.46), (-0.34, 0.90), (0.14, 0.94), (0.86, 0.46), (0.82, 0.24), (0.02, 0.36)]  # (y, z)
        for sx in (-1, 1):
            part(rig, "carriage", plate(cheek, 0.14), col, T((sx * 0.36 - 0.07, 0, 0)) @ R("Z", math.pi / 2))
            part(rig, "carriage", tube([(sx * 0.29, 0.55, 0.45), (sx * 0.12, 1.10, 0.09)], [0.10, 0.09]), WOOD)
        part(rig, "carriage", box(0.60, 0.50, 0.16, 0.04), WOOD, T((0, 0.06, 0.48)))
        part(rig, "carriage", box(0.40, 0.16, 0.14, 0.04), DARK, T((0, 1.12, 0.09)), 0.2)
        # barrel: +Z is the muzzle direction, pivot at the trunnions
        barrel = [(0.02, -0.66), (0.11, -0.62), (0.09, -0.54), (0.31, -0.48), (0.34, -0.30), (0.27, 0.10), (0.215, 0.72),
                  (0.27, 0.80), (0.29, 0.96), (0.20, 0.98)]  # fmt: skip
        part(rig, "barrel", lathe(barrel, 24), "#626c79", shine=0.55)
        for r, z in ((0.355, -0.33), (0.255, 0.46)):
            part(rig, "barrel", lathe([(r, z - 0.06), (r, z + 0.06)], 24), BRASS, shine=0.35)
        rig.add("barrel", lathe([(0.165, 0.975), (0.01, 0.99)], 20), flat("#14131a"), line=0)
        # cloth over the breech: team colour seen from every side and from above
        part(rig, "barrel", lathe([(0.375, -0.30), (0.34, 0.12)], 20, arc=(-25, 205)), col)
        # pennant; the cloth turns to face the camera whatever the cannon's heading
        part(rig, "pole", tube([(0, 0, 0), (0, 0, 1.32)], [0.05, 0.04]), WOOD)
        part(rig, "pole", ball(0.075), BRASS, T((0, 0, 1.35)), 0.35)
        part(rig, "flag", plate([(0.02, 0.0), (0.62, 0.02), (0.48, -0.22), (0.62, -0.46), (0.02, -0.44)], 0.05), col,
             T((0, 0.02, 0)))  # fmt: skip
        for rx, rz, z, hex_, power in ((0.34, 0.50, 0.34, "#ff8a2a", 0.80), (0.20, 0.36, 0.24, "#fff0b8", 1.0)):
            rig.add("flash", ball(rx, rx, rz), glow(hex_, power), T((0, 0, z)), line=0)
        for n, (x, y, z, r) in enumerate(((0.0, 0.0, 0.0, 0.22), (0.20, 0.06, 0.14, 0.16), (-0.18, -0.04, 0.16, 0.14))):
            part(rig, f"smoke{n % 2}", ball(r * 1.25), "#77716c", T((x, y, z)))

    def siege_pose(clip: str, i: int, yaw: float) -> tuple[dict[str, Matrix], Matrix]:
        roll = -2 * (2 * math.pi / SPOKES) * i / 8 if clip == "walk" else 0.0  # two spokes per cycle, so it loops
        recoil, elev, tilt, bounce, dip = 0.0, 0.14, 0.0, 0.0, 0.0
        flash = smoke = 0.0
        flag_wave = 0.0
        if clip == "idle":
            flag_wave = 0.10 * i
        elif clip == "walk":
            bounce = 0.022 * abs(math.sin(2 * math.pi * i / 8))
            flag_wave = 0.14 * math.sin(2 * math.pi * i / 8)
        elif clip == "attack":
            recoil = keys([0.0, -0.03, 0.26, 0.30, 0.16, 0.04], i)
            elev = keys([0.18, 0.24, 0.30, 0.24, 0.18, 0.14], i)
            flash = keys([0.0, 0.0, 1.55, 0.90, 0.0, 0.0], i)
            smoke = keys([0.0, 0.0, 0.0, 0.8, 1.2, 0.9], i)
        elif clip == "death":  # the left wheel comes off and the gun slumps onto that side
            tilt = keys([0.04, 0.16, 0.34, 0.46, 0.42, 0.42], i)
            elev = keys([0.34, 0.40, 0.10, -0.20, -0.30, -0.30], i)
            dip = keys([0.0, 0.02, 0.10, 0.18, 0.18, 0.18], i)
            smoke = keys([0.9, 1.2, 1.3, 1.0, 0.7, 0.45], i)
        frame = T((0, recoil, bounce - dip)) @ T((0, 0, 0.40)) @ R("Y", tilt) @ T((0, 0, -0.40))
        bones: dict[str, Matrix] = {"carriage": frame}
        for side, sx in (("r", -1), ("l", 1)):
            bones[f"wheel_{side}"] = frame @ T((sx * 0.69, 0, WHEEL_R)) @ R("X", roll + recoil * 2)
        barrel = frame @ T((0, -0.08, 0.98)) @ R("X", math.pi / 2 - elev)  # +Z forward (-Y), raised by elev
        if clip == "death":  # the barrel jumps its trunnions and ends up on the ground, askew
            s = smooth(1, 4, i)
            lying = T((-0.30, -0.42, 0.30)) @ R("Z", -0.75) @ R("X", math.pi / 2)
            loose = barrel.to_quaternion().slerp(lying.to_quaternion(), s).to_matrix().to_4x4()
            barrel = T(barrel.to_translation().lerp(lying.to_translation(), s) + V((0, 0, 0.5 * math.sin(math.pi * s)))) @ loose
        bones["barrel"] = barrel
        pole = frame @ T((-0.42, 0.62, 0.45))
        if clip == "death":
            s = smooth(0, 3, i)
            fallen = T((1.02, 0.12, 0.12)) @ R("Y", math.pi / 2)  # flat on the ground beside the carriage
            start = bones["wheel_l"]
            loose = start.to_quaternion().slerp(fallen.to_quaternion(), s).to_matrix().to_4x4()
            bones["wheel_l"] = T(start.to_translation().lerp(fallen.to_translation(), s)) @ loose
            pole = pole @ R("Y", -1.25 * s) @ R("X", -0.3 * s)
        bones["pole"] = pole
        top = pole @ V((0, 0, 1.27))
        bones["flag"] = T(top) @ R("Z", -yaw + flag_wave) @ R("Y", 0.55 * smooth(0, 3, i) if clip == "death" else 0.0)
        muzzle = barrel @ V((0, 0, 1.0))
        ahead = (barrel.to_3x3() @ V((0, 0, 1))).normalized()
        if flash:
            bones["flash"] = look(muzzle, muzzle + ahead) @ S(flash, flash, flash)
        if smoke:
            at = muzzle + ahead * 0.20 if clip == "attack" else frame @ V((0, 0.1, 1.0))
            for n in range(2):
                drift = V((0, 0, 0.10 * i + 0.12 * n))
                bones[f"smoke{n}"] = T(at + drift) @ S(*[smoke * (0.9 - 0.2 * n)] * 3)
        return bones, Matrix()

    # model units -> world units, set so the idle figure stands `tall` above its ground point
    KINDS = {"melee": (128, 90, 1.0, 0.493), "caster": (128, 90, 1.0, 0.445),
             "siege": (192, 120, 1.2, 0.630), "super": (192, 128, 1.35, 0.645)}  # fmt: skip

    def minion_job(kind: str, team: str) -> Callable[[], dict[str, Any]]:
        cell, foot, tall, k = KINDS[kind]
        build = {"melee": melee_build, "caster": caster_build, "super": super_build, "siege": siege_build}[kind]

        def pose(clip: str, i: int, yaw: float) -> tuple[dict[str, Matrix], Matrix]:
            bones, root = siege_pose(clip, i, yaw) if kind == "siege" else soldier_pose(kind, clip, i, yaw)
            return bones, S(k, k, k) @ root

        return lambda: unit_sheet(f"minion-{kind}-{team}", "minion", cell, foot, tall, lambda rig: build(rig, team), pose,
                                  False, folder=out or MINIONS, clips_spec=MINION_CLIPS, ppu=MINION_PPU,
                                  drift=0.0 if kind == "siege" else 0.42 * k, finish=edged, samples=32, colors=96, balance=0.5,
                                  layout=MINION_LAYOUT)  # fmt: skip

    # ---- wolves ----------------------------------------------------------
    # pack layout: (x, y, size, phase); the lead wolf stands in front (-Y)
    PACK = ((0.0, -0.42, 1.0, 0.0), (-0.78, 0.46, 0.80, 0.37), (0.78, 0.50, 0.80, 0.68))

    def wolves_build(rig: Rig) -> None:
        fur, dark, pale = "#737a86", "#434954", "#b9bab4"
        for n in range(len(PACK)):
            add = lambda bone, mesh, mat, m=None, line=0.028: rig.add(f"{bone}{n}", mesh, mat, m, line)  # noqa: B023,E731
            add("body", ball(0.37, 0.47, 0.36), paint(fur), T((0, -0.22, 0.02)))
            add("body", ball(0.29, 0.46, 0.28), paint(fur), T((0, 0.26, -0.01)))
            add("body", ball(0.27, 0.34, 0.24), paint(pale), T((0, -0.34, -0.10)), 0)
            add("body", ball(0.24, 0.52, 0.15), paint(dark), T((0, 0.02, 0.23)), 0)
            tuft = [(0.13, 0.0), (0.07, 0.14), (0.004, 0.32)]
            for y, z, r, col in ((-0.34, 0.27, -0.75, dark), (-0.14, 0.30, -1.0, dark), (0.08, 0.28, -1.15, dark), (0.30, 0.22, -1.25, dark)):
                add("body", lathe(tuft, 5, 0.8, 1.0, smooth=False), paint(col), T((0, y, z)) @ R("X", r), 0.016)
            for sx in (-1, 1):
                for y, z, col in ((-0.46, -0.06, pale), (-0.24, 0.04, fur), (0.34, 0.02, fur)):
                    add("body", lathe(tuft, 5, 0.6, 1.0, smooth=False), paint(col),
                        T((sx * 0.27, y, z)) @ R("Y", sx * 1.9) @ R("X", -0.9), 0.016)  # fmt: skip
                add("head", lathe(tuft, 5, 0.6, 1.0, smooth=False), paint(pale), T((sx * 0.15, 0.0, -0.05)) @ R("Y", sx * 2.0), 0.014)
            add("neck", capsule(0.23, 0.17, 0.34), paint(fur))
            add("neck", lathe([(0.31, -0.02), (0.20, 0.24), (0.03, 0.36)], 9, smooth=False), paint(dark), line=0.02)
            add("head", ball(0.23, 0.22, 0.21), paint(fur))
            add("head", tube([(0, -0.12, -0.02), (0, -0.30, -0.05), (0, -0.46, -0.06)], [0.135, 0.095, 0.065]), paint(pale))
            add("head", ball(0.062), flat("#1c1a20"), T((0, -0.48, -0.035)), 0.012)
            add("jaw", tube([(0, -0.04, -0.02), (0, -0.20, -0.04), (0, -0.33, -0.04)], [0.085, 0.06, 0.035]), paint(pale), line=0.02)
            for sx in (-1, 1):
                add("head", lathe([(0.11, 0.0), (0.075, 0.13), (0.005, 0.30)], 5, 1.0, 0.6, smooth=False), paint(dark),
                    T((sx * 0.14, 0.03, 0.13)) @ R("Y", sx * 0.3), 0.022)  # fmt: skip
                add("head", ball(0.045, 0.03, 0.03), flat("#ffd452"), T((sx * 0.105, -0.195, 0.045)), 0.01)
            for leg in ("fr", "fl", "br", "bl"):
                back = leg[0] == "b"
                add(f"up_{leg}", capsule(0.155 if back else 0.125, 0.08, 0.36), paint(fur))
                add(f"lo_{leg}", capsule(0.075, 0.058, 0.38), paint(fur))
                add(f"paw_{leg}", ball(0.095, 0.13, 0.065), paint(pale), T((0, -0.04, 0.0)), 0.022)
            add("tail", tube([(0, 0, 0), (0, 0.24, 0.02), (0, 0.48, -0.06), (0, 0.66, -0.22)], [0.10, 0.155, 0.12, 0.015]), paint(fur))
            add("tail", tube([(0, 0.48, -0.06), (0, 0.66, -0.22), (0, 0.72, -0.30)], [0.122, 0.05, 0.005]), paint(dark), line=0)

    def wolves_pose(clip: str, i: int) -> tuple[dict[str, Matrix], Matrix]:
        bones: dict[str, Matrix] = {}
        for n, (ox, oy, size, phase) in enumerate(PACK):
            body_y, body_z, pitch, head_pitch, head_z, jaw, wag = 0.0, 0.70, 0.0, 0.05, 0.0, 0.10, 0.0
            feet = {"fr": V((-0.22, -0.44, 0)), "fl": V((0.22, -0.36, 0)), "br": V((-0.21, 0.46, 0)), "bl": V((0.21, 0.54, 0))}
            roll = 0.0
            if clip == "idle":
                a = 2 * math.pi * (i / 4 + phase)
                body_z += 0.022 * math.sin(a)
                head_z = 0.04 * math.sin(a + 0.8)
                wag = 0.3 * math.sin(a)
                head_pitch = 0.05 + 0.08 * math.sin(a + 1.6)
            elif clip == "walk":
                ph = (i / 8 + (0.0, 0.25, 0.5)[n]) % 1
                for leg, off in (("fr", 0.0), ("bl", 0.0), ("fl", 0.5), ("br", 0.5)):  # trot: diagonal pairs
                    u = (ph + off) % 1
                    feet[leg].y += -0.34 * math.cos(2 * math.pi * u)
                    feet[leg].z = 0.26 * math.sin(2 * math.pi * (u - 0.5)) if u > 0.5 else 0.0
                body_z += 0.05 * abs(math.sin(2 * math.pi * ph))
                head_z = 0.035 * math.cos(4 * math.pi * ph)
                wag = 0.22 * math.sin(2 * math.pi * ph)
            elif clip == "attack":
                j = i if n == 0 else max(i - 1, 0) if i < 5 else 5
                body_y = keys([0.06, 0.14, -0.12, -0.24, -0.18, -0.02], j)
                body_z = keys([0.62, 0.54, 0.86, 0.72, 0.68, 0.70], j)
                pitch = keys([0.05, 0.12, -0.30, 0.10, 0.08, 0.0], j)
                head_pitch = keys([0.15, 0.25, -0.35, 0.30, 0.25, 0.08], j)
                jaw = keys([0.2, 0.35, 0.85, 0.10, 0.15, 0.1], j)
                for leg in ("fr", "fl"):
                    feet[leg] = feet[leg] + V((0, keys([0, 0.04, -0.36, -0.48, -0.36, -0.04], j), keys([0, 0, 0.36, 0.04, 0, 0], j)))
                wag = keys([0, -0.2, 0.3, -0.2, 0.2, 0], j)
            else:  # death: fold the legs, then roll onto the side
                s = smooth(0, 3, i)
                body_z = 0.70 - 0.42 * s
                head_z = -0.14 * s
                head_pitch = keys([-0.3, -0.1, 0.2, 0.4, 0.45, 0.45], i)
                jaw = keys([0.6, 0.5, 0.3, 0.2, 0.15, 0.15], i)
                roll = (1 if n != 1 else -1) * keys([0.0, 0.1, 0.45, 0.95, 1.25, 1.30], i)
                for leg in feet:
                    feet[leg] = feet[leg] + V((0, -0.14 * s if leg[0] == "f" else 0.14 * s, 0))
            spread = 1 + 0.35 * smooth(1, 4, i) if clip == "death" else 1  # fallen wolves need room to read
            base = T((ox * spread, oy * spread, 0)) @ S(size, size, size)
            centre = V((0, body_y, body_z))
            body = T(centre) @ R("Y", roll) @ R("X", pitch)
            local: dict[str, Matrix] = {"body": body}
            neck_a = body @ V((0, -0.46, 0.08))
            head_at = body @ V((0, -0.70, 0.46 + head_z))
            local["neck"] = look(neck_a, head_at)
            head = T(head_at) @ R("Y", roll) @ R("X", head_pitch - 0.12 + pitch * 0.5) @ S(1.30, 1.30, 1.30)
            local["head"] = head
            local["jaw"] = head @ T((0, -0.12, -0.11)) @ R("X", jaw * 0.9)
            local["tail"] = body @ T((0, 0.62, 0.10)) @ R("Z", wag) @ R("X", 0.35 if clip != "death" else -0.2)
            for leg in feet:
                sx = -1 if leg[1] == "r" else 1
                back = leg[0] == "b"
                joint = body @ V((sx * 0.20, 0.42 if back else -0.34, -0.06))
                foot = V(feet[leg])
                if clip == "death":
                    foot = foot.lerp(body @ V((sx * 0.22, 0.55 if back else -0.55, -0.55)), smooth(1, 4, i))
                    foot.z = max(foot.z, 0)
                mid, end = ik(joint, foot + V((0, 0, 0.07)), 0.36, 0.38, (0, 1 if back else -0.4, 0) if not back else (0, -1, 0))
                local[f"up_{leg}"] = look(joint, mid)
                local[f"lo_{leg}"] = look(mid, end)
                local[f"paw_{leg}"] = T(end)
            for name, m in local.items():
                bones[f"{name}{n}"] = base @ m
        return bones, S(1.0, 1.0, 1.0)

    # ---- tower -----------------------------------------------------------
    def tower_build(rig: Rig, team: str, state: str) -> None:
        stone, deep, gold = "#7d858a", "#59616a", "#a37446"
        glow = {"blue": ("#8fdcff", "#3aa0f0"), "red": ("#ffb0bd", "#f04070")}[team]
        turn = R("Z", math.pi / 4)  # corner toward the camera, like the painted structures
        dmg = state == "damaged"
        rng = np.random.default_rng(7)

        def add(mesh: Any, mat: Any, m: Matrix, line: float = 0.035) -> None:
            rig.add("t", mesh, mat, m, line)

        def prism(r0: float, r1: float, h: float) -> Any:
            """Square frustum; r = half side."""
            v = [(sx * r, sy * r, z) for r, z in ((r0, 0), (r1, h)) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
            f = [(0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)]
            return mesh_from(v, f, False)

        def rubble(n: int, reach: float, size: float) -> None:
            for _ in range(n):
                a, rad = rng.uniform(0, 2 * math.pi), rng.uniform(0.55, reach)
                s = size * rng.uniform(0.6, 1.3)
                add(box(s * 1.3, s, s * 0.8, s * 0.18), paint(stone if rng.random() < 0.6 else deep),
                    T((rad * math.cos(a), rad * math.sin(a) * 0.9, s * 0.35)) @ R("Z", rng.uniform(0, 3)) @ R("X", rng.uniform(-0.5, 0.5)), 0.028)  # fmt: skip

        add(prism(0.90, 0.86, 0.18), paint(deep), turn)
        add(prism(0.74, 0.70, 0.16), paint(stone), turn @ T((0, 0, 0.18)))
        for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
            add(prism(0.13, 0.11, 0.34), paint(stone), turn @ T((sx * 0.76, sy * 0.76, 0.04)), 0.028)
        # braziers on the left and right corners (camera frame)
        for sx in (-1, 1):
            at = V((sx * 1.07, 0, 0.38))
            if dmg and sx < 0:
                add(lathe([(0.08, 0), (0.17, 0.14), (0.20, 0.18)], 12), paint(gold), T((-1.15, -0.25, 0.14)) @ R("Y", -1.5))
                continue
            if state == "destroyed":
                add(lathe([(0.08, 0), (0.17, 0.14), (0.20, 0.18)], 12), paint(gold), T((sx * 1.05, -0.3, 0.12)) @ R("Y", sx * 1.4))
                continue
            add(lathe([(0.11, 0), (0.06, 0.10), (0.18, 0.24), (0.20, 0.28)], 14), paint(gold), T(at))
            add(lathe([(0.15, 0.0), (0.17, 0.10), (0.09, 0.28), (0.005, 0.52)], 8), flat(glow[1]), T(at + V((0, 0, 0.27))), 0)
            add(lathe([(0.09, 0.0), (0.09, 0.09), (0.005, 0.30)], 8), flat(glow[0]), T(at + V((0, -0.09, 0.29))), 0)
        add(prism(0.52, 0.48, 0.42), paint(stone), turn @ T((0, 0, 0.34)))
        add(prism(0.58, 0.55, 0.10), paint(deep), turn @ T((0, 0, 0.74)))
        front = (turn @ V((0, -1, 0)), turn @ V((-1, 0, 0)))

        if state == "destroyed":
            # jagged stump with a hollow top
            verts, faces = [], []
            heights = [2.05, 1.45, 1.80, 1.15, 1.60, 1.30, 1.95, 1.20]
            ring = [(-1, -1), (0, -1), (1, -1), (1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0)]
            for (sx, sy), h in zip(ring, heights):
                verts += [(sx * 0.44, sy * 0.44, 0.84), (sx * 0.35, sy * 0.35, h), (sx * 0.20, sy * 0.20, h - 0.12), (sx * 0.20, sy * 0.20, 0.95)]
            for k in range(8):
                a, b = k * 4, (k + 1) % 8 * 4
                faces += [(a, b, b + 1, a + 1), (a + 1, b + 1, b + 2, a + 2), (a + 2, b + 2, b + 3, a + 3)]
            faces.append(tuple(k * 4 + 3 for k in range(8)))
            faces.append(tuple(k * 4 for k in range(8)))
            add(mesh_from(verts, faces, False), paint(stone), turn)
            rubble(24, 1.35, 0.20)
            for x, y, a, z in ((-0.85, -0.55, 1.35, 0.20), (0.95, -0.40, -1.15, 0.18)):
                add(lathe([(0.02, -0.40), (0.17, -0.15), (0.15, 0.22), (0.01, 0.42)], 6, smooth=False), paint("#5f7486"), T((x, y, z)) @ R("Y", a) @ R("Z", 0.5))
            return

        add(prism(0.43, 0.29, 1.62), paint(stone), turn @ T((0, 0, 0.84)))
        for k, n in enumerate(front):
            side = R("Z", math.pi / 4 - k * math.pi / 2)
            half = lambda z: 0.43 - 0.14 * (z - 0.84) / 1.62 + 0.015  # noqa: E731
            path = [(0.0, 1.00), (0.0, 1.22), (-0.10, 1.38), (0.02, 1.56), (0.12, 1.72), (0.0, 1.88), (-0.02, 2.14), (0.0, 2.32)]
            add(tube([side @ V((x, -half(z), z)) for x, z in path], [0.028, 0.04, 0.04, 0.045, 0.045, 0.04, 0.035, 0.012], 6),
                flat(glow[0] if not dmg else glow[1]), Matrix(), 0)  # fmt: skip
            for z in (1.56, 1.88):
                add(tube([side @ V((x, -half(zz), zz)) for x, zz in ((0.0, z + 0.14), (0.13, z), (0.0, z - 0.14), (-0.13, z), (0.0, z + 0.14))],
                         [0.022] * 5, 6), flat(glow[1]), Matrix(), 0)  # fmt: skip
        for z in (1.10, 1.40, 1.66, 1.94, 2.22):  # block courses
            h = 0.43 - 0.14 * (z - 0.84) / 1.62
            add(prism(h + 0.012, h + 0.008, 0.028), paint("#3b414b"), turn @ T((0, 0, z)), 0)
        for x, y, z in ((-0.62, -0.28, 0.33), (0.30, -0.62, 0.20), (-0.20, -0.45, 0.36), (0.55, -0.20, 0.34)):
            add(ball(0.13, 0.10, 0.035), paint("#5f7436"), T((x, y, z)), 0)
        add(prism(0.40, 0.44, 0.16), paint(deep), turn @ T((0, 0, 2.46)))
        add(prism(0.34, 0.30, 0.14), paint(stone), turn @ T((0, 0, 2.62)))
        # pointed arch holding the crystal, facing the camera
        left = [(-0.34, 0, 2.72), (-0.46, 0, 3.10), (-0.44, 0, 3.50), (-0.30, 0, 3.84), (0.0, 0, 4.14)]
        right = [(-x, y, z) for x, y, z in left]
        add(tube(left, [0.13, 0.13, 0.12, 0.10, 0.07], 8), paint(stone), Matrix())
        if dmg:  # the right side of the arch is broken off
            add(tube(right[:3], [0.13, 0.13, 0.11], 8), paint(stone), Matrix())
        else:
            add(tube(right, [0.13, 0.13, 0.12, 0.10, 0.07], 8), paint(stone), Matrix())
        add(lathe([(0.005, 2.86), (0.24, 3.18), (0.22, 3.42), (0.005, 3.86)], 6, smooth=False), paint(glow[1]) if dmg else flat(glow[1]), Matrix(), 0.03)
        add(lathe([(0.005, 2.98), (0.11, 3.22), (0.005, 3.70)], 4, smooth=False), flat(glow[0]), T((-0.05, -0.20, 0)), 0)
        if dmg:
            for x0, z0 in ((-0.12, 2.40), (0.20, 1.62), (-0.24, 1.20)):
                side = turn if x0 < 0 else R("Z", -math.pi / 4)
                crack = [(x0, z0), (x0 + 0.12, z0 - 0.18), (x0 + 0.02, z0 - 0.32), (x0 + 0.16, z0 - 0.52)]
                add(tube([side @ V((x * 0.8, -(0.46 - 0.14 * (z - 0.84) / 1.62), z)) for x, z in crack], [0.012, 0.045, 0.035, 0.008], 6),
                    flat("#17151c"), Matrix(), 0)  # fmt: skip
            rubble(12, 1.25, 0.17)

    # ---- render loop -----------------------------------------------------
    def camera_for(cell: int, foot: int, ppu: int = PPU) -> None:
        cam.data.ortho_scale = cell / ppu
        cam.data.shift_y = (foot - cell / 2) / cell
        scene.render.resolution_x = scene.render.resolution_y = cell * SS

    tmp_dir = tempfile.TemporaryDirectory(prefix="pilot-")  # honours TMPDIR
    tmp = Path(tmp_dir.name)

    def shot(finish: Callable[[np.ndarray], np.ndarray] = downsample) -> np.ndarray:
        scene.render.filepath = str(tmp / "f.png")
        bpy.ops.render.render(write_still=True)
        return finish(np.array(Image.open(tmp / "f.png").convert("RGBA")))

    def unit_sheet(uid: str, kind: str, cell: int, foot: int, tall: float, build: Callable[[Rig], None],
                   pose: Callable[[str, int, float], tuple[dict[str, Matrix], Matrix]], own_cast: bool,
                   folder: Path = out or OUT, clips_spec: dict[str, tuple[int, int]] = CLIPS, ppu: int = PPU,
                   drift: float = 0.42, finish: Callable[[np.ndarray], np.ndarray] = downsample,
                   samples: int = 12, colors: int = 255, balance: float = 1.0,
                   layout: dict[str, tuple[int, int]] | None = None) -> dict[str, Any]:  # fmt: skip
        rig = Rig()
        build(rig)
        camera_for(cell, foot, ppu)
        scene.cycles.samples = samples
        rendered = [c for c in clips_spec if own_cast or c != "cast"]
        clips = {}
        for k, name in enumerate(rendered):
            row, col = layout[name] if layout else (k * DIRS, 0)
            clips[name] = {"row": row, **({"col": col} if layout else {}), "frames": clips_spec[name][0], "fps": clips_spec[name][1]}
        if not own_cast:
            clips["cast"] = dict(clips["attack"])
        high = max(c["row"] for c in clips.values()) + DIRS
        wide = max(c.get("col", 0) + c["frames"] for c in clips.values()) if layout else 8
        sheet = np.zeros((high * cell, wide * cell, 4), np.uint8)
        for name in rendered:
            for d in dirs if dirs is not None else range(DIRS):
                yaw = -d * 2 * math.pi / DIRS  # clockwise from screen-down
                for f in range(clips[name]["frames"]):
                    bones, root = pose(name, f, yaw)
                    back = drift * smooth(0, 4, f) if name == "death" else 0.0
                    rig.set(bones, T((0, back, 0)) @ R("Z", yaw) @ root)
                    y, x = (clips[name]["row"] + d) * cell, (clips[name].get("col", 0) + f) * cell
                    sheet[y : y + cell, x : x + cell] = shot(finish)
            print(f"{uid} {name}", file=sys.stderr, flush=True)
        rig.remove()
        folder.mkdir(parents=True, exist_ok=True)
        save_palette_png(sheet, folder / f"{uid}.png", colors, balance)
        return {"id": uid, "kind": kind, "image": f"{uid}.png", "cell": cell, "directions": DIRS,
                "clips": {c: clips[c] for c in CLIPS}, "footY": foot, "unitsTall": tall, "pxPerUnit": ppu}  # fmt: skip

    def tower_sheet(uid: str, team: str) -> dict[str, Any]:
        cell, foot = 240, 204
        camera_for(cell, foot)
        scene.cycles.samples = 12
        sheet = np.zeros((3 * cell, cell, 4), np.uint8)
        for row, state in enumerate(TOWER_STATES):
            rig = Rig()
            tower_build(rig, team, state)
            rig.set({"t": Matrix()}, S(0.80, 0.80, 1.0))
            sheet[row * cell : (row + 1) * cell] = shot()
            rig.remove()
        save_palette_png(sheet, (out or OUT) / f"{uid}.png")
        clips = {s: {"row": r, "frames": 1, "fps": 1} for r, s in enumerate(TOWER_STATES)}
        return {"id": uid, "kind": "tower", "image": f"{uid}.png", "cell": cell, "directions": 1,
                "clips": clips, "footY": foot, "unitsTall": 3.3, "pxPerUnit": PPU}  # fmt: skip

    jobs: dict[str, Callable[[], dict[str, Any]]] = {
        "huntress": lambda: unit_sheet("huntress", "champion", 192, 142, 2.3, huntress_build,
                                       huntress_pose, True),  # fmt: skip
        "rhedan": lambda: unit_sheet("rhedan", "champion", 192, 140, 2.3, rhedan_build, rhedan_pose, True),
        "wolves": lambda: unit_sheet("wolves", "camp", 208, 134, 1.3, wolves_build, lambda c, i, yaw: wolves_pose(c, i), False),
        "tower-blue-outer": lambda: tower_sheet("tower-blue-outer", "blue"),
    }
    minion_jobs = {f"minion-{kind}-{team}": minion_job(kind, team) for kind in KINDS for team in TEAM}
    for folder, group in ((out or OUT, jobs), (out or MINIONS, minion_jobs)):
        wanted = [uid for uid in group if not only or uid in only]
        if not wanted:
            continue
        folder.mkdir(parents=True, exist_ok=True)
        fresh = {uid: group[uid]() for uid in wanted}
        path = folder / "manifest.json"
        entries = {e["id"]: e for e in json.loads(path.read_text())} if path.exists() else {}
        entries.update(fresh)
        order = [*jobs, *minion_jobs]
        path.write_text(json.dumps(sorted(entries.values(), key=lambda e: order.index(e["id"])), indent=2) + "\n")
    tmp_dir.cleanup()


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", type=Path, help="write (and check) here instead of the asset folders")
    ap.add_argument("--only", nargs="*", default=[], help="unit ids to (re)render")
    ap.add_argument("--dirs", nargs="*", type=int, help="render only these directions (preview)")
    ap.add_argument("--check", action="store_true")
    args = ap.parse_args()
    if not args.check:
        render(args.out, args.only, args.dirs)
        if args.dirs is not None:
            return 0
    failed = 0
    folders = [args.out] if args.out else [OUT, MINIONS]
    for folder in folders:
        errors = check(folder, MINION_MAX_BYTES if folder == MINIONS else MAX_BYTES)
        total = sum(p.stat().st_size for p in folder.iterdir())
        for e in errors[:40]:
            print(e)
        print(f"check: {len(errors)} problem(s), {total} bytes in {folder}")
        failed += len(errors)
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
