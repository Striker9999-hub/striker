#!/usr/bin/env python3
"""Renders assets/icon/*.svg to public/icon/<size>.png.

Headless Chrome draws each SVG at 1024 px on a transparent background, and
Pillow scales it down (LANCZOS). 16 px uses the simplified striker-16.svg,
32 px striker-32.svg (thicker line, no ring); 48 and 128 use striker.svg. Needs google-chrome and Pillow; the PNGs are
committed, so building the extension doesn't need this script.
"""
import pathlib
import subprocess
import sys
import tempfile

from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = ROOT / "assets" / "icon"
OUT = ROOT / "public" / "icon"
BIG = 1024
SIZES = {16: "striker-16.svg", 32: "striker-32.svg", 48: "striker.svg", 128: "striker.svg"}


def render(svg: pathlib.Path, tmp: pathlib.Path) -> Image.Image:
    html = tmp / f"{svg.stem}.html"
    png = tmp / f"{svg.stem}.png"
    html.write_text(f'<html><body style="margin:0;background:transparent"><img src="{svg.as_uri()}" width="{BIG}" height="{BIG}"></body></html>')
    subprocess.run(
        ["google-chrome", "--headless=new", "--disable-gpu", "--hide-scrollbars", "--default-background-color=00000000",
         f"--window-size={BIG},{BIG}", f"--screenshot={png}", html.as_uri()],
        check=True, capture_output=True,
    )
    return Image.open(png).convert("RGBA").crop((0, 0, BIG, BIG))


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as t:
        tmp = pathlib.Path(t)
        big = {name: render(SRC / name, tmp) for name in set(SIZES.values())}
        for size, name in SIZES.items():
            big[name].resize((size, size), Image.LANCZOS).save(OUT / f"{size}.png", optimize=True)
            print(f"public/icon/{size}.png")
    return 0


if __name__ == "__main__":
    sys.exit(main())
