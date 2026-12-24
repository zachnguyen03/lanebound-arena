#!/usr/bin/env python3
"""Crop each champion's painting to the tall slab used by the manager's match intro.

Usage (from the repo root, needs Pillow): python3 apps/watch/scripts/hero-portraits.py
Writes apps/watch/public/champions/portraits/hero/<slug>.webp.
"""
from pathlib import Path

from PIL import Image

CHAMPIONS = Path(__file__).resolve().parents[1] / "public/champions"
OUT = CHAMPIONS / "portraits/hero"
SIZE = (310, 780)
CROP_HEIGHT = 0.86  # share of the painting's height that the slab shows
CROP_TOP = 0.02
PIXEL_ART = {"huntress", "sedge"}  # their big portraits are pixel art; only the 64 px one is painted
# Horizontal centre of the face, as a share of the painting's width. Default 0.5.
FACE_X = {
    "fenwick": 0.47,
    "garrow": 0.38,
    "helvar": 0.52,
    "hobb": 0.47,
    "huntress": 0.42,
    "isra": 0.54,
    "maelis": 0.53,
    "mirren": 0.49,
    "mott": 0.66,
    "ostra": 0.52,
    "pell": 0.52,
    "quill": 0.53,
    "rhedan": 0.49,
    "saelo": 0.46,
    "tarq": 0.55,
    "tavi": 0.46,
    "tolle": 0.62,
    "vashti": 0.54,
    "ves": 0.55,
    "wenna": 0.47,
    "yarrow": 0.49,
    "ysol": 0.48,
}


def source(slug: str) -> Path:
    painted = CHAMPIONS / f"portraits/painted/{slug}/{slug}-64.png"
    if slug in PIXEL_ART:
        return painted
    options = [CHAMPIONS / slug / "card/master-1024.png", CHAMPIONS / slug / "portrait/portrait@4x.png", painted]
    return next(path for path in options if path.exists())


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    for folder in sorted((CHAMPIONS / "portraits/painted").iterdir()):
        slug = folder.name
        image = Image.open(source(slug)).convert("RGB")
        width, height = image.size
        crop_width = height * CROP_HEIGHT * SIZE[0] / SIZE[1]
        left = min(max(FACE_X.get(slug, 0.5) * width - crop_width / 2, 0), width - crop_width)
        top = height * CROP_TOP
        box = (left, top, left + crop_width, top + height * CROP_HEIGHT)
        image.resize(SIZE, Image.LANCZOS, box=box).save(OUT / f"{slug}.webp", quality=82)


if __name__ == "__main__":
    main()
