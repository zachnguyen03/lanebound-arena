#!/usr/bin/env python3
"""Brings every piece of MOBA world art to 64 px per world unit, in src/assets/moba/hd/.

    sync_resolution.py --weights RealESRGAN_x4plus.pth   # rebuild (torch, CUDA, PIL, numpy, scipy)
    sync_resolution.py --check                           # verify and measure (PIL, numpy, skimage)

Model: Real-ESRGAN RealESRGAN_x4plus (RRDBNet, 23 blocks), official release
https://github.com/xinntao/Real-ESRGAN/releases/download/v0.1.0/RealESRGAN_x4plus.pth
Licence: BSD 3-Clause (xinntao/Real-ESRGAN). The weights are not part of this repo.
SHA-256: 4fa0d38905f75ac06eb49a7951b426670021be3018265fd191d2125df9d682f1

Upscaled art is 70% model and 30% Lanczos, which keeps the brush grain; art that is
only scaled down is Lanczos. Drawn sizes are read from the stage sources, so a
changed size changes the targets and the check fails until the art is rebuilt.
The originals are never written.
"""
import argparse
import hashlib
import json
import re
import sys
from collections.abc import Callable
from pathlib import Path
from typing import NamedTuple

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

APP = Path(__file__).resolve().parents[1]
REPO = APP.parents[1]
ART = APP / "src/assets/moba"
HD = ART / "hd"
CHAMPIONS = REPO / "apps/watch/public/champions"
SANCTUM = REPO / "sim/moba/map/sanctum.json"

PPU = 64
PPU_RANGE = (60.0, 68.0)
MAX_BYTES = 25_000_000
MAX_SHIFT_PX = 2.0
STRENGTH = 0.7
QUALITY = 92
WEIGHTS_SHA256 = "4fa0d38905f75ac06eb49a7951b426670021be3018265fd191d2125df9d682f1"

# Complete pines traced on the 4096 map: trunk base, then the painted outline.
PINES: dict[str, tuple[tuple[int, int], str]] = {
    "pine-0": ((2085, 1298), "2087,1127 2081,1136 2075,1147 2068,1156 2059,1165 2066,1168 2062,1174 2059,1182 2063,1184 2055,1192 2044,1197 2048,1202 2057,1204 2052,1212 2046,1219 2042,1228 2038,1237 2041,1241 2034,1253 2040,1256 2046,1260 2043,1267 2049,1271 2047,1278 2056,1284 2062,1279 2069,1291 2077,1286 2084,1298 2091,1291 2100,1296 2105,1286 2113,1283 2118,1273 2128,1270 2130,1263 2139,1261 2149,1257 2140,1251 2134,1244 2128,1236 2122,1226 2117,1219 2122,1210 2128,1202 2119,1198 2112,1192 2115,1188 2119,1181 2111,1177 2103,1170 2108,1165 2101,1158 2096,1147 2092,1136"),  # noqa: E501
    "pine-1": ((1440, 680), "1437,526 1431,535 1427,546 1420,554 1420,561 1413,566 1416,570 1408,574 1412,579 1419,579 1414,586 1408,593 1406,601 1405,610 1409,613 1404,620 1400,627 1397,634 1389,640 1383,646 1392,649 1402,646 1406,653 1415,650 1420,659 1426,657 1429,668 1436,668 1440,680 1446,670 1453,671 1458,662 1467,664 1472,655 1481,654 1486,646 1496,643 1490,634 1485,626 1490,621 1483,611 1476,602 1482,598 1475,590 1466,581 1471,578 1464,571 1458,564 1466,558 1457,556 1451,551 1446,544 1441,534"),  # noqa: E501
    "pine-2": ((1962, 3558), "1962,3393 1958,3403 1953,3415 1947,3426 1942,3435 1937,3444 1941,3448 1930,3455 1934,3459 1918,3466 1927,3470 1928,3478 1922,3486 1916,3495 1920,3499 1908,3509 1912,3513 1901,3524 1910,3529 1918,3526 1920,3537 1929,3534 1933,3547 1941,3544 1948,3558 1954,3553 1961,3564 1968,3554 1976,3561 1982,3550 1991,3553 1997,3543 2007,3545 2012,3538 2022,3540 2031,3537 2025,3529 2018,3521 2012,3515 2015,3511 2009,3504 2004,3498 2009,3489 2003,3483 2008,3478 2018,3478 2007,3471 1999,3466 1994,3458 1987,3450 1996,3444 1987,3440 1982,3432 1975,3423 1970,3412 1966,3401"),  # noqa: E501
}


class Element(NamedTuple):
    group: str
    src: Path
    out: Path
    units: float  # world units across one cell, as the stage draws it
    cells: int = 1

    @property
    def cell_px(self) -> int:
        return round(self.units * PPU)


def stage(file: str, pattern: str) -> tuple[str, ...]:
    """The groups of `pattern` in a stage source; a miss means the source moved on."""
    found = re.search(pattern, (APP / "src/stage" / file).read_text())
    if not found:
        sys.exit(f"stage/{file} no longer matches /{pattern}/: update sync_resolution.py")
    return found.groups()


def number(file: str, pattern: str) -> float:
    return float(stage(file, pattern)[0])


def elements() -> list[Element]:
    def art(group: str, key: str, units: float) -> Element:
        return Element(group, ART / key, HD / Path(key).with_suffix(".webp"), units)

    out = [art("map", "terrain/map-bare.jpg", float(json.loads(SANCTUM.read_text())["width"]))]

    # A 128 px pose cell holds a body CHAMP_BODY_PX tall.
    champion = number("units.ts", r"UNIT_HEIGHT = \{ champion: ([\d.]+)") * 128 / number("units.ts", r"CHAMP_BODY_PX = (\d+);")
    for sheet in sorted(CHAMPIONS.glob("*/mini-25d-poses.png")):
        out.append(Element("champion", sheet, HD / "champions" / f"{sheet.parent.name}.webp", champion, cells=4))

    for kind, group in (("tower", "tower"), ("inhibitor", "inhibitor"), ("nexus", "nexus")):
        box = number("structures.ts", rf"\b{kind}: \{{ box: ([\d.]+)")
        out += [art(group, f"structures/{p.name}", box) for p in sorted((ART / "structures").glob(f"{kind}-*.png"))]

    # Which fit each painting gets follows campKindFor and the archetypes in sim/moba/map.ts.
    camp = {a: number("structures.ts", rf'"{a}"\) return \{{ box: ([\d.]+)') for a in ("leviathan", "serpent", "buff")}
    minor = number("structures.ts", r"\n  return \{ box: ([\d.]+)")
    for name in ("sentinel", "bramble", "wolves", "raptors", "krugs", "scuttle"):
        out.append(art("camp", f"camps/{name}.png", camp["buff"] if name in ("sentinel", "bramble") else minor))
    for name, archetype in (("dragon", "serpent"), ("baron", "leviathan")):
        out += [art("objective", f"objectives/{name}-{s}.png", camp[archetype]) for s in ("idle", "attack")]

    for kind in ("stealth", "control"):
        box = number("structures.ts", rf"\b{kind}: \{{ box: ([\d.]+)")
        out += [art("ward", f"wards/ward-{team}-{kind}.png", box) for team in ("blue", "red")]

    grass = number("occluders.ts", r"GRASS = \{ box: ([\d.]+)")
    names = stage("occluders.ts", r"GRASS_ART = \[(.*)\]")[0]
    out += [art("brush", key, grass) for key in sorted(set(re.findall(r'"([^"]+)"', names)))]

    big, small = stage("terrain.ts", r'objective \? "(terrain/[^"]+)" : "(terrain/[^"]+)"')
    big_units, small_units = stage("terrain.ts", r"\(objective \? ([\d.]+) : ([\d.]+)\) \* PX")
    out += [art("decal", big, float(big_units)), art("decal", small, float(small_units))]
    return out


# ---- resampling -------------------------------------------------------------


def lanczos(plane: np.ndarray, size: int) -> np.ndarray:
    return np.asarray(Image.fromarray(plane.astype(np.float32), "F").resize((size, size), Image.LANCZOS))


def premultiplied(rgb: np.ndarray, alpha: np.ndarray, size: int) -> tuple[np.ndarray, np.ndarray]:
    a = alpha.astype(np.float32) / 255
    colour = np.stack([lanczos(rgb[..., i] * a, size) for i in range(3)], -1)
    return colour, np.clip(lanczos(a, size), 0, 1)


def resize_cell(rgba: np.ndarray, size: int, model: Callable[[np.ndarray], np.ndarray]) -> np.ndarray:
    """One square RGBA cell to size x size. Colour and transparency are scaled apart, so no halo."""
    from scipy.ndimage import distance_transform_edt

    rgb, alpha = rgba[..., :3], rgba[..., 3]
    opaque = bool((alpha == 255).all())
    if not opaque:
        # Spread edge colour outwards so the filters never see what lies under transparency.
        # Only under empty pixels: glows, strings and motion lines are faint but keep their colour.
        empty = alpha < 8
        _, (iy, ix) = distance_transform_edt(empty, return_indices=True)
        rgb = np.where(empty[..., None], rgb[iy, ix], rgb)
    colour, a = premultiplied(rgb, alpha, size)
    if size > rgba.shape[0]:
        big = model(rgb)
        big_alpha = np.full(big.shape[:2], 255) if opaque else model(np.repeat(alpha[..., None], 3, 2)).mean(-1)
        m_colour, m_a = premultiplied(big, big_alpha, size)
        colour = STRENGTH * m_colour + (1 - STRENGTH) * colour
        a = STRENGTH * m_a + (1 - STRENGTH) * a
    a = np.where(a < 2 / 255, 0, a)
    colour = np.where(a[..., None] > 0, np.clip(colour / np.maximum(a, 1 / 255)[..., None], 0, 255), 0)
    return np.dstack([colour, a * 255]).round().astype(np.uint8)


def load_model(weights: Path) -> Callable[[np.ndarray], np.ndarray]:
    """Returns rgb uint8 -> rgb uint8 at 4x, computed in tiles."""
    import torch
    from torch import nn
    from torch.nn import functional as F

    if hashlib.sha256(weights.read_bytes()).hexdigest() != WEIGHTS_SHA256:
        sys.exit(f"{weights} is not the pinned RealESRGAN_x4plus release")

    def conv(i: int, o: int) -> nn.Conv2d:
        return nn.Conv2d(i, o, 3, 1, 1)

    class Dense(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            for i in range(5):
                setattr(self, f"conv{i + 1}", conv(64 + i * 32, 32 if i < 4 else 64))

        def forward(self, x):
            xs = [x]
            for i in range(4):
                xs.append(F.leaky_relu(getattr(self, f"conv{i + 1}")(torch.cat(xs, 1)), 0.2))
            return x + 0.2 * self.conv5(torch.cat(xs, 1))

    class RRDB(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.rdb1, self.rdb2, self.rdb3 = Dense(), Dense(), Dense()

        def forward(self, x):
            return x + 0.2 * self.rdb3(self.rdb2(self.rdb1(x)))

    class RRDBNet(nn.Module):
        def __init__(self) -> None:
            super().__init__()
            self.conv_first = conv(3, 64)
            self.body = nn.Sequential(*[RRDB() for _ in range(23)])
            self.conv_body, self.conv_up1, self.conv_up2 = conv(64, 64), conv(64, 64), conv(64, 64)
            self.conv_hr, self.conv_last = conv(64, 64), conv(64, 3)

        def forward(self, x):
            f = self.conv_first(x)
            f = f + self.conv_body(self.body(f))
            for up in (self.conv_up1, self.conv_up2):
                f = F.leaky_relu(up(F.interpolate(f, scale_factor=2, mode="nearest")), 0.2)
            return self.conv_last(F.leaky_relu(self.conv_hr(f), 0.2))

    # The GPU is shared: stay under 6 GB.
    total = torch.cuda.get_device_properties(0).total_memory
    torch.cuda.set_per_process_memory_fraction(min(1.0, 6e9 / total))
    net = RRDBNet()
    net.load_state_dict(torch.load(weights, weights_only=True, map_location="cpu")["params_ema"])
    net.eval().cuda()

    @torch.no_grad()
    def x4(rgb: np.ndarray, tile: int = 256, pad: int = 32) -> np.ndarray:
        h, w, _ = rgb.shape
        x = torch.from_numpy(rgb.astype(np.float32) / 255).permute(2, 0, 1)[None].cuda()
        x = F.pad(x, (pad,) * 4, mode="reflect")
        out = np.zeros((h * 4, w * 4, 3), np.uint8)
        for top in range(0, h, tile):
            for left in range(0, w, tile):
                th, tw = min(tile, h - top), min(tile, w - left)
                y = net(x[..., top : top + th + 2 * pad, left : left + tw + 2 * pad])
                y = y[0, :, pad * 4 : (pad + th) * 4, pad * 4 : (pad + tw) * 4]
                out[top * 4 : (top + th) * 4, left * 4 : (left + tw) * 4] = (
                    (y.clamp(0, 1) * 255).round().byte().permute(1, 2, 0).cpu().numpy()
                )
        return out

    return x4


def serrate(points: list[tuple[float, ...]], tooth: float = 9.0, depth: float = 2.6) -> list[tuple[float, float]]:
    """Cuts needle tufts into the straight sides of a traced outline; only inward, so no background gets in."""
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(points, points[1:] + points[:1]))
    out: list[tuple[float, float]] = []
    for a, b in zip(points, points[1:] + points[:1]):
        dx, dy = b[0] - a[0], b[1] - a[1]
        length = float(np.hypot(dx, dy))
        out.append((a[0], a[1]))
        steps = int(length // tooth)
        if steps < 2:
            continue
        nx, ny = (-dy / length, dx / length) if area > 0 else (dy / length, -dx / length)
        for i in range(1, 2 * steps):
            t = i / (2 * steps)
            # Uneven depths, so the tufts do not look like a saw.
            d = depth * (0.6 + 0.4 * (i * 7 % 5) / 4) if i % 2 else 0.0
            out.append((a[0] + dx * t + nx * d, a[1] + dy * t + ny * d))
    return out


def cut_pine(map_art: Image.Image, foot: tuple[int, int], outline: str) -> tuple[Image.Image, dict]:
    """A square sprite centred on the trunk, and how the stage places it."""
    points = [tuple(map(float, p.split(","))) for p in outline.split()]
    xs, ys = zip(*points)
    half = max(foot[0] - min(xs), max(xs) - foot[0])
    side = int(max(2 * half, max(ys) - min(ys))) + 6
    left, top = round(foot[0] - side / 2), int(max(ys)) + 3 - side
    ss = 4
    mask = Image.new("L", (side * ss, side * ss))
    ImageDraw.Draw(mask).polygon([((x - left) * ss, (y - top) * ss) for x, y in serrate(points)], fill=255)
    alpha = np.asarray(mask.resize((side, side), Image.BOX))
    rgb = np.array(map_art.crop((left, top, left + side, top + side)), dtype=np.float32)
    # A canopy is never redder than it is green: trunk and earth caught by the trace turn dark green.
    rgb[..., 0] = np.minimum(rgb[..., 0], rgb[..., 1] * 0.9)
    # The painted pines carry a dark edge.
    inner = np.asarray(Image.fromarray(alpha).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.GaussianBlur(1.2)), np.float32)
    rgb *= (0.62 + 0.38 * inner / 255)[..., None]
    rgba = np.dstack([rgb.round().astype(np.uint8), alpha])
    rgba[rgba[..., 3] == 0] = 0
    fit = {
        "box": round(side / PPU, 4),
        "foot": round((foot[1] - top) / side, 4),
        "halfW": round(half / PPU, 2),
        "top": round((foot[1] - min(ys)) / PPU, 2),
    }
    return Image.fromarray(rgba, "RGBA"), fit


def save(image: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    image.save(path, "WEBP", quality=QUALITY, alpha_quality=100, method=6)


def build(weights: Path) -> None:
    model = load_model(weights)
    for element in elements():
        rgba = np.asarray(Image.open(element.src).convert("RGBA"))
        h = rgba.shape[0]
        cells = [resize_cell(rgba[:, i * h : (i + 1) * h], element.cell_px, model) for i in range(element.cells)]
        image = Image.fromarray(np.hstack(cells), "RGBA")
        if element.group == "map":
            image = image.convert("RGB")
            pines = {name: cut_pine(image, *trace) for name, trace in PINES.items()}
        save(image, element.out)
        print(element.out.relative_to(HD), image.size, flush=True)
    for name, (image, _) in pines.items():
        save(image, HD / "terrain" / f"{name}.webp")
    (HD / "terrain/pines.json").write_text(json.dumps({n: fit for n, (_, fit) in pines.items()}, indent=2) + "\n")


# ---- check ------------------------------------------------------------------


def moved_paint(src: Image.Image, hd: Image.Image) -> int:
    """Solid pixels of either silhouette with no paint within 2 px in the other."""
    from scipy.ndimage import maximum_filter

    a = np.asarray(src.getchannel("A").resize(hd.size, Image.BILINEAR))
    b = np.asarray(hd.getchannel("A"))
    return int(sum(((p >= 192) & ~maximum_filter(q >= 64, 5)).sum() for p, q in ((a, b), (b, a))))


def map_shift(original: Path, hd: Path) -> tuple[float, int]:
    """Largest offset in px between the two maps, in tiles around every wall vertex."""
    from skimage.registration import phase_cross_correlation

    b = np.asarray(Image.open(hd).convert("L"), np.float32)
    a = np.asarray(Image.open(original).convert("L").resize(b.shape[::-1], Image.BICUBIC), np.float32)
    doc = json.loads(SANCTUM.read_text())
    walls = next(layer for layer in doc["layers"] if layer["name"] == "walls")["objects"]
    scale = b.shape[0] / (doc["width"] * doc["tilewidth"])
    worst, tiles = 0.0, 0
    for wall in walls:
        for p in wall.get("polygon", []):
            x = min(max(round((wall["x"] + p["x"]) * scale), 48), b.shape[1] - 48)
            y = min(max(round((wall["y"] + p["y"]) * scale), 48), b.shape[0] - 48)
            cut = (slice(y - 48, y + 48), slice(x - 48, x + 48))
            window = np.outer(np.hanning(96), np.hanning(96))
            shift = phase_cross_correlation((a[cut] - a[cut].mean()) * window, (b[cut] - b[cut].mean()) * window, upsample_factor=20)[0]
            worst, tiles = max(worst, float(np.hypot(*shift))), tiles + 1
    return worst, tiles


def edge_width(image: Image.Image) -> float:
    """Median 10-90% rise distance, in px, across the edges of a picture as shown."""
    from scipy.ndimage import gaussian_filter, map_coordinates, sobel
    from skimage.feature import canny

    lum = np.asarray(image.convert("L"), np.float64) / 255
    points = np.argwhere(canny(lum, sigma=1.0, low_threshold=0.08, high_threshold=0.2))
    points = points[:: max(1, len(points) // 4000)]
    smooth = gaussian_filter(lum, 1.0)
    grad = np.stack([sobel(smooth, 0), sobel(smooth, 1)])[:, points[:, 0], points[:, 1]].T
    grad /= np.linalg.norm(grad, axis=1, keepdims=True) + 1e-12
    t = np.arange(-6, 6.01, 0.25)
    coords = points[:, None, :] + grad[:, None, :] * t[None, :, None]
    profiles = map_coordinates(lum, [coords[..., 0], coords[..., 1]], order=1, mode="nearest")
    widths = []
    for v in profiles:
        lo = hi = len(t) // 2
        while lo > 0 and v[lo - 1] < v[lo]:
            lo -= 1
        while hi < len(t) - 1 and v[hi + 1] > v[hi]:
            hi += 1
        rise = v[hi] - v[lo]
        if rise >= 0.08:
            ten, ninety = np.interp([v[lo] + 0.1 * rise, v[lo] + 0.9 * rise], v[lo : hi + 1], t[lo : hi + 1])
            widths.append(ninety - ten)
    return float(np.median(widths))


def as_shown(path: Path, box: tuple[int, int, int, int] | None, units: float, zoom: float) -> Image.Image:
    """The picture at `zoom` screen px per world unit, over plain ground."""
    image = Image.open(path).convert("RGBA")
    if box:
        image = image.crop(box)
    size = (round(units * zoom), round(units * zoom * image.height / image.width))
    image = image.convert("RGBa").resize(size, Image.BILINEAR).convert("RGBA")
    ground = Image.new("RGBA", size, (70, 84, 62, 255))
    ground.alpha_composite(image)
    return ground


def edge_table(found: list[Element], minions: list[dict]) -> None:
    zooms = (57.0, 77.5)  # the 16:9 camera at 1600 px wide; zoom 3.1
    print("\nmedian 10-90% edge width, screen px (before -> after)")
    print("element      " + "".join(f"  at {z:g} px/unit" for z in zooms))
    for group in ("map", "champion", "tower", "camp"):
        of = [e for e in found if e.group == group]
        cells = []
        for zoom in zooms:
            before, after = [], []
            for e in of:
                for path, out in ((e.src, before), (e.out, after)):
                    w, h = Image.open(path).size
                    out.append(edge_width(as_shown(path, (0, 0, w // e.cells, h), e.units, zoom)))
            cells.append(f"{np.mean(before):5.2f} -> {np.mean(after):4.2f}")
        print(f"{group:<13}" + "".join(f"{c:>16}" for c in cells))
    cells = []
    for zoom in zooms:
        widths = [
            edge_width(as_shown(ART / "minions" / m["image"], (0, 0, m["cell"], m["cell"]), m["cell"] / m["pxPerUnit"], zoom))
            for m in minions
        ]
        if widths:
            cells.append(f"{np.mean(widths):5.2f} -> {np.mean(widths):4.2f}")
    print(f"{'minion':<13}" + "".join(f"{c:>16}" for c in cells))


def check() -> int:
    failures: list[str] = []
    found = elements()
    groups: dict[str, list[tuple[float, float]]] = {}
    for e in found:
        name = str(e.out.relative_to(HD))
        if not e.out.exists():
            failures.append(f"{name}: missing")
            continue
        src, hd = Image.open(e.src), Image.open(e.out)
        before, after = src.height / e.units, hd.height / e.units
        groups.setdefault(e.group, []).append((before, after))
        if not PPU_RANGE[0] <= after <= PPU_RANGE[1]:
            failures.append(f"{name}: {after:.1f} px per unit")
        if hd.width != hd.height * e.cells:
            failures.append(f"{name}: {hd.size} is not {e.cells} square cells")
        if "A" in src.getbands():
            for i in range(e.cells):
                a, b = (im.crop((i * im.height, 0, (i + 1) * im.height, im.height)) for im in (src, hd.convert("RGBA")))
                if moved := moved_paint(a.convert("RGBA"), b):
                    failures.append(f"{name} cell {i}: {moved} px of the silhouette moved")

    placed = HD / "terrain/pines.json"
    pines = json.loads(placed.read_text()) if placed.exists() else {}
    for name in PINES:
        art_file = HD / "terrain" / f"{name}.webp"
        if name not in pines:
            failures.append(f"terrain/pines.json: {name} missing")
        elif not art_file.exists():
            failures.append(f"terrain/{name}.webp: missing")
        else:
            ppu = Image.open(art_file).height / pines[name]["box"]
            groups.setdefault("pine", []).append((0.0, ppu))
            if not PPU_RANGE[0] <= ppu <= PPU_RANGE[1]:
                failures.append(f"{name}: {ppu:.1f} px per unit")

    manifest = ART / "minions/manifest.json"
    minions = json.loads(manifest.read_text()) if manifest.exists() else []
    for m in minions:
        groups.setdefault("minion", []).append((m["pxPerUnit"], m["pxPerUnit"]))
        if not PPU_RANGE[0] <= m["pxPerUnit"] <= PPU_RANGE[1]:
            failures.append(f"{m['id']}: {m['pxPerUnit']} px per unit")
    if not minions:
        print("note: no minions/manifest.json, minions not checked")

    print(f"{'element':<11}{'files':>6}{'px/unit before':>17}{'after':>14}")
    for group, values in groups.items():
        spans = [f"{min(v):.1f}" if round(min(v), 1) == round(max(v), 1) else f"{min(v):.1f}-{max(v):.1f}" for v in zip(*values)]
        if group == "pine":
            spans[0] = "new"
        print(f"{group:<11}{len(values):>6}{spans[0]:>17}{spans[1]:>14}")
    stray = [p.name for p in HD.rglob("*") if p.suffix in (".png", ".jpg")]
    if stray:
        failures.append(f"the app's png/jpg glob would load {stray}")
    total = sum(p.stat().st_size for p in HD.rglob("*") if p.is_file())
    print(f"\ntotal {total / 1e6:.2f} MB (limit {MAX_BYTES / 1e6:.0f})")
    if total > MAX_BYTES:
        failures.append("over the size limit")

    ground = found[0]
    if ground.out.exists():
        shift, tiles = map_shift(ground.src, ground.out)
        print(f"map shift against the original: at most {shift:.2f} px over {tiles} wall vertices (limit {MAX_SHIFT_PX:g})")
        if shift > MAX_SHIFT_PX:
            failures.append(f"map shapes moved {shift:.2f} px")

    if not failures:
        edge_table(found, minions)
    for failure in failures:
        print("FAIL", failure)
    print("check", "FAILED" if failures else "passed")
    return 1 if failures else 0


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true")
    mode.add_argument("--weights", type=Path, help="RealESRGAN_x4plus.pth, to rebuild hd/")
    args = parser.parse_args()
    if args.check:
        return check()
    build(args.weights)
    return 0


if __name__ == "__main__":
    sys.exit(main())
