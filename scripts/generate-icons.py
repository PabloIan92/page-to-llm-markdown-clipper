#!/usr/bin/env python3
"""
Generate crisp anti-aliased PNG icons (16, 48, 128) and SVG source for
LLM Markdown & Table Clipper using only the Python standard library.
"""

from pathlib import Path
import struct
import zlib

ROOT = Path(__file__).resolve().parent.parent
ICONS_DIR = ROOT / "extension" / "icons"

SVG_SOURCE = """<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <rect x="6" y="6" width="116" height="116" rx="24" fill="#1B4FD8"/>
  <rect x="14" y="14" width="100" height="100" rx="18" fill="none" stroke="#FFFFFF" stroke-opacity="0.22" stroke-width="2"/>
  <!-- Markdown 'M' + Down Arrow geometric emblem -->
  <path d="M28 84V44h12l14 19 14-19h12v40H68V62L54 80 40 62v22H28z" fill="#FFFFFF"/>
  <!-- Precision table/grid accent bars on right -->
  <rect x="88" y="44" width="14" height="10" rx="2" fill="#34D399"/>
  <rect x="88" y="59" width="14" height="10" rx="2" fill="#FFFFFF" fill-opacity="0.88"/>
  <rect x="88" y="74" width="14" height="10" rx="2" fill="#FFFFFF" fill-opacity="0.62"/>
</svg>
"""


def in_rounded_rect(x: float, y: float, rx0: float, ry0: float, rw: float, rh: float, r: float) -> bool:
    if x < rx0 or x > rx0 + rw or y < ry0 or y > ry0 + rh:
        return False
    cx0 = rx0 + r
    cx1 = rx0 + rw - r
    cy0 = ry0 + r
    cy1 = ry0 + rh - r
    if x < cx0 and y < cy0:
        return (x - cx0) ** 2 + (y - cy0) ** 2 <= r ** 2
    if x > cx1 and y < cy0:
        return (x - cx1) ** 2 + (y - cy0) ** 2 <= r ** 2
    if x < cx0 and y > cy1:
        return (x - cx0) ** 2 + (y - cy1) ** 2 <= r ** 2
    if x > cx1 and y > cy1:
        return (x - cx1) ** 2 + (y - cy1) ** 2 <= r ** 2
    return True


def point_in_poly(x: float, y: float, poly: list[tuple[float, float]]) -> bool:
    inside = False
    n = len(poly)
    j = n - 1
    for i in range(n):
        xi, yi = poly[i]
        xj, yj = poly[j]
        if ((yi > y) != (yj > y)) and (x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi):
            inside = not inside
        j = i
    return inside


# Geometric 'M' polygon in 128x128 coordinate space
M_POLY = [
    (26.0, 86.0),
    (26.0, 42.0),
    (38.0, 42.0),
    (52.0, 62.0),
    (66.0, 42.0),
    (78.0, 42.0),
    (78.0, 86.0),
    (66.0, 86.0),
    (66.0, 61.0),
    (52.0, 80.0),
    (38.0, 61.0),
    (38.0, 86.0),
]


def sample_color(u: float, v: float) -> tuple[float, float, float, float]:
    """Evaluate RGBA (0..255) at coordinate (u, v) in [0, 128]."""
    if not in_rounded_rect(u, v, 6.0, 6.0, 116.0, 116.0, 24.0):
        return (0.0, 0.0, 0.0, 0.0)

    # Subtle vertical tonal depth inside cobalt badge (#1B4FD8 -> #153EB0)
    t = max(0.0, min(1.0, (v - 6.0) / 116.0))
    r = 27.0 * (1.0 - t) + 21.0 * t
    g = 79.0 * (1.0 - t) + 62.0 * t
    b = 216.0 * (1.0 - t) + 176.0 * t
    a = 255.0

    # Inner hairline frame
    outer_frame = in_rounded_rect(u, v, 13.0, 13.0, 102.0, 102.0, 19.0)
    inner_frame = in_rounded_rect(u, v, 15.5, 15.5, 97.0, 97.0, 17.0)
    if outer_frame and not inner_frame:
        alpha = 0.22
        r = r * (1 - alpha) + 255.0 * alpha
        g = g * (1 - alpha) + 255.0 * alpha
        b = b * (1 - alpha) + 255.0 * alpha

    # White M glyph
    if point_in_poly(u, v, M_POLY):
        return (255.0, 255.0, 255.0, 255.0)

    # 3 stacked table-cell bars on right
    if in_rounded_rect(u, v, 86.0, 42.0, 16.0, 11.0, 2.5):
        return (52.0, 211.0, 153.0, 255.0)  # Signal emerald top header cell
    if in_rounded_rect(u, v, 86.0, 58.5, 16.0, 11.0, 2.5):
        alpha = 0.90
        return (r * (1 - alpha) + 255.0 * alpha, g * (1 - alpha) + 255.0 * alpha, b * (1 - alpha) + 255.0 * alpha, 255.0)
    if in_rounded_rect(u, v, 86.0, 75.0, 16.0, 11.0, 2.5):
        alpha = 0.65
        return (r * (1 - alpha) + 255.0 * alpha, g * (1 - alpha) + 255.0 * alpha, b * (1 - alpha) + 255.0 * alpha, 255.0)

    return (r, g, b, a)


def write_png(path: Path, size: int) -> None:
    ss = 4  # 4x4 supersampling for smooth anti-aliased edges
    raw_rows = bytearray()
    scale = 128.0 / size

    for y in range(size):
        raw_rows.append(0)  # filter type 0
        for x in range(size):
            ar = ag = ab = aa = 0.0
            for sy in range(ss):
                for sx in range(ss):
                    u = (x + (sx + 0.5) / ss) * scale
                    v = (y + (sy + 0.5) / ss) * scale
                    cr, cg, cb, ca = sample_color(u, v)
                    # Premultiply alpha for clean edge blending
                    af = ca / 255.0
                    ar += cr * af
                    ag += cg * af
                    ab += cb * af
                    aa += ca
            n = ss * ss
            aa_avg = aa / n
            if aa_avg > 0.5:
                inv = 255.0 / aa
                rr = int(round(min(255.0, max(0.0, ar * inv))))
                gg = int(round(min(255.0, max(0.0, ag * inv))))
                bb = int(round(min(255.0, max(0.0, ab * inv))))
                a_out = int(round(min(255.0, max(0.0, aa_avg))))
            else:
                rr = gg = bb = a_out = 0
            raw_rows.extend((rr, gg, bb, a_out))

    def chunk(tag: bytes, data: bytes) -> bytes:
        crc = zlib.crc32(tag + data) & 0xFFFFFFFF
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 6, 0, 0, 0)
    idat = zlib.compress(bytes(raw_rows), level=9)
    png = b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", idat) + chunk(b"IEND", b"")
    path.write_bytes(png)


def main() -> None:
    ICONS_DIR.mkdir(parents=True, exist_ok=True)
    (ICONS_DIR / "icon.svg").write_text(SVG_SOURCE, encoding="utf-8")
    for sz in (16, 48, 128):
        out = ICONS_DIR / f"icon{sz}.png"
        write_png(out, sz)
        print(f"Generated {out.relative_to(ROOT)} ({out.stat().st_size} bytes)")


if __name__ == "__main__":
    main()
