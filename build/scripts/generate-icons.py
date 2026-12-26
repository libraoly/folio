#!/usr/bin/env python3
"""Generate Folio cross-platform icon and DMG assets from canonical SVGs in build/svg/."""

import base64
import contextlib
import json
import os
import platform
import re
import shutil
import struct
import subprocess
import sys
import tempfile
import time
import zlib

sys.dont_write_bytecode = True

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
BUILD_DIR = os.path.dirname(SCRIPT_DIR)
SVG_DIR = os.path.join(BUILD_DIR, "svg")

CHROME_CANDIDATES = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
]


def find_renderer() -> str:
    if shutil.which("rsvg-convert"):
        return "rsvg-convert"
    if shutil.which("inkscape"):
        return "inkscape"
    try:
        import cairosvg  # noqa: F401
        return "cairosvg"
    except Exception:
        pass
    for c in CHROME_CANDIDATES:
        if os.path.isabs(c) and os.path.exists(c):
            return c
        found = shutil.which(c)
        if found:
            return found
    raise RuntimeError("No SVG renderer found (tried rsvg-convert, inkscape, cairosvg, Chrome/Chromium)")


@contextlib.contextmanager
def tempdir():
    path = tempfile.mkdtemp(prefix="folio_icons_")
    try:
        yield path
    finally:
        for _ in range(10):
            shutil.rmtree(path, ignore_errors=True)
            if not os.path.exists(path):
                break
            time.sleep(0.1)


def _stop_proc(proc: subprocess.Popen) -> None:
    if proc.poll() is not None:
        return
    proc.terminate()
    try:
        proc.wait(timeout=4)
    except subprocess.TimeoutExpired:
        proc.kill()


def render_svg(renderer: str, svg_path: str, out_png: str, width: int, height: int, opaque_bg: str | None = None) -> None:
    os.makedirs(os.path.dirname(os.path.abspath(out_png)), exist_ok=True)
    if renderer == "rsvg-convert":
        cmd = ["rsvg-convert", "-w", str(width), "-h", str(height), "-o", out_png]
        if opaque_bg:
            cmd.extend(["-b", opaque_bg])
        cmd.append(svg_path)
        subprocess.run(cmd, check=True)
        return
    if renderer == "inkscape":
        cmd = ["inkscape", svg_path, "--export-type=png", f"--export-filename={out_png}", "-w", str(width), "-h", str(height)]
        if opaque_bg:
            cmd.append(f"--export-background={opaque_bg}")
        subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        return
    if renderer == "cairosvg":
        import cairosvg  # type: ignore
        cairosvg.svg2png(url=svg_path, write_to=out_png, output_width=width, output_height=height)
        return

    with open(svg_path, "rb") as fh:
        b64 = base64.b64encode(fh.read()).decode("ascii")
    bg_css = opaque_bg if opaque_bg else "transparent"
    bg_arg = "FFFFFFFF" if opaque_bg else "00000000"
    html = (
        f"<!doctype html><html><head><style>"
        f"html,body{{margin:0;padding:0;background:{bg_css};width:{width}px;height:{height}px;overflow:hidden}}"
        f"img{{display:block;width:{width}px;height:{height}px}}"
        f"</style></head><body><img src='data:image/svg+xml;base64,{b64}'></body></html>"
    )
    with tempdir() as tmp:
        html_path = os.path.join(tmp, "render.html")
        shot = os.path.join(tmp, "shot.png")
        with open(html_path, "w", encoding="utf-8") as fh:
            fh.write(html)
        cmd = [
            renderer,
            "--headless=new",
            "--disable-gpu",
            "--hide-scrollbars",
            "--no-first-run",
            "--no-default-browser-check",
            "--use-mock-keychain",
            "--password-store=basic",
            "--disable-extensions",
            "--force-device-scale-factor=1",
            f"--default-background-color={bg_arg}",
            f"--window-size={width},{height}",
            f"--screenshot={shot}",
            f"--user-data-dir={os.path.join(tmp, 'profile')}",
            "file://" + html_path,
        ]
        proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        deadline = time.time() + 45
        last = -1
        while time.time() < deadline:
            if os.path.exists(shot):
                sz = os.path.getsize(shot)
                if sz > 0 and sz == last:
                    break
                last = sz
            if proc.poll() is not None and os.path.exists(shot):
                break
            time.sleep(0.15)
        try:
            proc.wait(timeout=1.0)
        except subprocess.TimeoutExpired:
            pass
        _stop_proc(proc)
        if not os.path.exists(shot):
            raise RuntimeError(f"Renderer failed to produce {out_png}")
        shutil.move(shot, out_png)


def png_ihdr(path: str) -> tuple[int, int, int, int]:
    with open(path, "rb") as fh:
        data = fh.read(32)
    if data[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError(f"Invalid PNG: {path}")
    w, h, depth, ctype = struct.unpack(">IIBB", data[16:26])
    return w, h, depth, ctype


def strip_png_alpha_to_rgb(path: str) -> None:
    """Convert an RGBA PNG with opaque pixels (e.g. DMG background) to 24-bit RGB PNG cleanly."""
    with open(path, "rb") as fh:
        data = fh.read()
    pos = 8
    w = h = depth = ctype = 0
    idat = []
    while pos < len(data):
        ln = struct.unpack(">I", data[pos : pos + 4])[0]
        ct = data[pos + 4 : pos + 8]
        chunk = data[pos + 8 : pos + 8 + ln]
        pos += 12 + ln
        if ct == b"IHDR":
            w, h, depth, ctype = struct.unpack(">IIBB", chunk[:10])
        elif ct == b"IDAT":
            idat.append(chunk)
        elif ct == b"IEND":
            break
    if ctype == 2:
        return
    if ctype != 6 or depth != 8:
        return

    raw = zlib.decompress(b"".join(idat))
    stride_in = 1 + w * 4
    rgb_rows = bytearray()
    prev = bytearray(w * 4)

    def paeth(a: int, b: int, c: int) -> int:
        p = a + b - c
        pa, pb, pc = abs(p - a), abs(p - b), abs(p - c)
        if pa <= pb and pa <= pc:
            return a
        return b if pb <= pc else c

    for y in range(h):
        off = y * stride_in
        ft = raw[off]
        cur = bytearray(raw[off + 1 : off + stride_in])
        if ft == 1:
            for i in range(4, len(cur)):
                cur[i] = (cur[i] + cur[i - 4]) & 0xFF
        elif ft == 2:
            for i in range(len(cur)):
                cur[i] = (cur[i] + prev[i]) & 0xFF
        elif ft == 3:
            for i in range(len(cur)):
                a = cur[i - 4] if i >= 4 else 0
                cur[i] = (cur[i] + ((a + prev[i]) >> 1)) & 0xFF
        elif ft == 4:
            for i in range(len(cur)):
                a = cur[i - 4] if i >= 4 else 0
                b = prev[i]
                c = prev[i - 4] if i >= 4 else 0
                cur[i] = (cur[i] + paeth(a, b, c)) & 0xFF
        prev = cur
        rgb_rows.append(0)
        for x in range(w):
            rgb_rows.extend(cur[x * 4 : x * 4 + 3])

    def chunk(tag: bytes, payload: bytes) -> bytes:
        crc = zlib.crc32(tag + payload) & 0xFFFFFFFF
        return struct.pack(">I", len(payload)) + tag + payload + struct.pack(">I", crc)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)
    compressed = zlib.compress(bytes(rgb_rows), 9)
    with open(path, "wb") as fh:
        fh.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", compressed) + chunk(b"IEND", b""))


def pack_ico(frames: list[tuple[int, bytes]], out_ico: str) -> None:
    """Pack PNG frames [(size, png_bytes), ...] into a standard Windows .ico file (largest-first)."""
    ordered = sorted(frames, key=lambda x: x[0], reverse=True)
    header = struct.pack("<HHH", 0, 1, len(ordered))
    dir_entries = bytearray()
    payload = bytearray()
    offset = 6 + 16 * len(ordered)
    for size, png_bytes in ordered:
        dim_byte = size % 256
        dir_entries.extend(struct.pack("<BBBBHHII", dim_byte, dim_byte, 0, 0, 1, 32, len(png_bytes), offset))
        payload.extend(png_bytes)
        offset += len(png_bytes)
    os.makedirs(os.path.dirname(os.path.abspath(out_ico)), exist_ok=True)
    with open(out_ico, "wb") as fh:
        fh.write(header + dir_entries + payload)


def pack_icns_fallback(png_map: dict[str, bytes], out_icns: str) -> None:
    """Fallback ICNS writer when iconutil is unavailable (Linux/Windows)."""
    icns_types = [
        ("ic10", "icon_512x512@2x.png"),
        ("ic14", "icon_256x256@2x.png"),
        ("ic09", "icon_512x512.png"),
        ("ic13", "icon_128x128@2x.png"),
        ("ic08", "icon_256x256.png"),
        ("ic07", "icon_128x128.png"),
        ("ic12", "icon_32x32@2x.png"),
        ("ic11", "icon_16x16@2x.png"),
        ("ic04", "icon_16x16.png"),
    ]
    body = bytearray()
    for ostype, fname in icns_types:
        data = png_map.get(fname)
        if not data:
            continue
        body.extend(ostype.encode("ascii"))
        body.extend(struct.pack(">I", len(data) + 8))
        body.extend(data)
    with open(out_icns, "wb") as fh:
        fh.write(b"icns" + struct.pack(">I", len(body) + 8) + body)


def build_icns(renderer: str, large_svg: str, small_svg: str, out_icns: str) -> None:
    slots = [
        ("icon_16x16.png", 16, small_svg),
        ("icon_16x16@2x.png", 32, small_svg),
        ("icon_32x32.png", 32, small_svg),
        ("icon_32x32@2x.png", 64, large_svg),
        ("icon_128x128.png", 128, large_svg),
        ("icon_128x128@2x.png", 256, large_svg),
        ("icon_256x256.png", 256, large_svg),
        ("icon_256x256@2x.png", 512, large_svg),
        ("icon_512x512.png", 512, large_svg),
        ("icon_512x512@2x.png", 1024, large_svg),
    ]
    with tempdir() as tmp:
        iconset = os.path.join(tmp, "folio.iconset")
        os.makedirs(iconset, exist_ok=True)
        cache: dict[tuple[str, int], bytes] = {}
        png_map: dict[str, bytes] = {}
        for fname, size, src_svg in slots:
            key = (src_svg, size)
            out_p = os.path.join(iconset, fname)
            if key not in cache:
                render_svg(renderer, src_svg, out_p, size, size)
                with open(out_p, "rb") as fh:
                    cache[key] = fh.read()
            else:
                with open(out_p, "wb") as fh:
                    fh.write(cache[key])
            png_map[fname] = cache[key]

        os.makedirs(os.path.dirname(os.path.abspath(out_icns)), exist_ok=True)
        if platform.system() == "Darwin" and shutil.which("iconutil"):
            subprocess.run(["iconutil", "--convert", "icns", "--output", out_icns, iconset], check=True)
        else:
            pack_icns_fallback(png_map, out_icns)


def validate_icon_composer_bundle(bundle_dir: str) -> None:
    json_path = os.path.join(bundle_dir, "icon.json")
    assets_dir = os.path.join(bundle_dir, "Assets")
    with open(json_path, encoding="utf-8") as fh:
        doc = json.load(fh)

    assert isinstance(doc.get("groups"), list) and len(doc["groups"]) > 0, "icon.json: missing groups"
    assert isinstance(doc.get("supported-platforms"), dict), "icon.json: missing supported-platforms"

    def check_color(c: str) -> None:
        if c.startswith("named:"):
            return
        space, _, vals = c.partition(":")
        nums = vals.split(",")
        if space in ("srgb", "extended-srgb", "display-p3"):
            assert len(nums) == 4, f"Expected 4 components in {c}"
        elif space in ("gray", "extended-gray"):
            assert len(nums) == 2, f"Expected 2 components in {c}"
        else:
            raise AssertionError(f"Unknown color space in {c}")

    def check_fill(fill_obj) -> None:
        if isinstance(fill_obj, str):
            assert fill_obj in ("automatic", "none", "system-light", "system-dark"), f"Bad fill keyword: {fill_obj}"
            return
        assert isinstance(fill_obj, dict) and len(fill_obj) == 1
        k, v = next(iter(fill_obj.items()))
        if k in ("solid", "automatic-gradient"):
            check_color(v)
        elif k == "linear-gradient":
            for item in v:
                check_color(item)

    if "fill" in doc:
        check_fill(doc["fill"])
    for spec in doc.get("fill-specializations", []):
        check_fill(spec["value"])

    referenced: set[str] = set()
    for gi, grp in enumerate(doc["groups"]):
        if "shadow" in grp:
            assert "kind" in grp["shadow"] and "opacity" in grp["shadow"], f"group {gi} incomplete shadow"
        if "translucency" in grp:
            assert "enabled" in grp["translucency"] and "value" in grp["translucency"], f"group {gi} incomplete translucency"
        for li, layer in enumerate(grp["layers"]):
            assert "name" in layer, f"group {gi} layer {li} missing name"
            if "image-name" in layer:
                referenced.add(layer["image-name"])
            for spec in layer.get("image-name-specializations", []):
                referenced.add(spec["value"])
            if "fill" in layer:
                check_fill(layer["fill"])
            for spec in layer.get("fill-specializations", []):
                check_fill(spec["value"])

    on_disk = {fn for fn in os.listdir(assets_dir) if not fn.startswith(".")}
    missing = referenced - on_disk
    unused = on_disk - referenced
    assert not missing, f"Missing Assets in {bundle_dir}: {sorted(missing)}"
    assert not unused, f"Unused Assets in {bundle_dir}: {sorted(unused)}"


def main() -> None:
    renderer = find_renderer()
    print(f"Using SVG renderer: {renderer}")

    svg_universal = os.path.join(SVG_DIR, "folio-appicon-universal.svg")
    svg_fullbleed = os.path.join(SVG_DIR, "folio-appicon-fullbleed.svg")
    svg_small_fullbleed = os.path.join(SVG_DIR, "folio-appicon-small-fullbleed.svg")
    svg_desktop = os.path.join(SVG_DIR, "folio-appicon-desktop.svg")
    svg_small = os.path.join(SVG_DIR, "folio-appicon-small.svg")
    svg_dmg_bg = os.path.join(SVG_DIR, "folio-dmg-background.svg")
    svg_dmg_vol = os.path.join(SVG_DIR, "folio-dmg-file-icon.svg")

    generated: list[tuple[str, str]] = []

    # 1. Master universal appicon.png FIRST (so .icns and .ico stay newer than appicon.png)
    appicon_png = os.path.join(BUILD_DIR, "appicon.png")
    render_svg(renderer, svg_universal, appicon_png, 1024, 1024)
    generated.append(("appicon.png", appicon_png))

    # 2. macOS .icns (full-bleed artwork so macOS 26+ applies native squircle & glass rim cleanly) + DMG assets
    darwin_icns = os.path.join(BUILD_DIR, "darwin", "icons.icns")
    build_icns(renderer, svg_fullbleed, svg_small_fullbleed, darwin_icns)
    generated.append(("darwin/icons.icns", darwin_icns))

    dmg_bg_png = os.path.join(BUILD_DIR, "darwin", "dmg-background.png")
    render_svg(renderer, svg_dmg_bg, dmg_bg_png, 540, 380, opaque_bg="#F5F5F5")
    strip_png_alpha_to_rgb(dmg_bg_png)
    generated.append(("darwin/dmg-background.png", dmg_bg_png))

    dmg_vol_png = os.path.join(BUILD_DIR, "darwin", "dmg-file-icon.png")
    render_svg(renderer, svg_dmg_vol, dmg_vol_png, 1024, 1024)
    generated.append(("darwin/dmg-file-icon.png", dmg_vol_png))

    dmg_vol_icns = os.path.join(BUILD_DIR, "darwin", "dmg-file-icon.icns")
    build_icns(renderer, svg_dmg_vol, svg_dmg_vol, dmg_vol_icns)
    generated.append(("darwin/dmg-file-icon.icns", dmg_vol_icns))

    # 3. Windows .ico (16, 24, 32 small variant; 48, 64, 128, 256 desktop variant)
    win_ico = os.path.join(BUILD_DIR, "windows", "icon.ico")
    win_frames: list[tuple[int, bytes]] = []
    with tempdir() as tmp:
        for sz in (256, 128, 64, 48, 32, 24, 16):
            src = svg_small if sz <= 32 else svg_desktop
            p = os.path.join(tmp, f"win_{sz}.png")
            render_svg(renderer, src, p, sz, sz)
            with open(p, "rb") as fh:
                win_frames.append((sz, fh.read()))
    pack_ico(win_frames, win_ico)
    generated.append(("windows/icon.ico", win_ico))

    # 4. Linux Freedesktop hicolor icon theme (16..512 PNGs + scalable SVG)
    hicolor = os.path.join(BUILD_DIR, "linux", "icons", "hicolor")
    for sz in (16, 24, 32, 48, 64, 128, 256, 512):
        src = svg_small if sz <= 32 else svg_desktop
        out_p = os.path.join(hicolor, f"{sz}x{sz}", "apps", "folio.png")
        render_svg(renderer, src, out_p, sz, sz)
        generated.append((f"linux/icons/hicolor/{sz}x{sz}/apps/folio.png", out_p))

    scalable_dir = os.path.join(hicolor, "scalable", "apps")
    os.makedirs(scalable_dir, exist_ok=True)
    scalable_svg = os.path.join(scalable_dir, "folio.svg")
    shutil.copyfile(svg_desktop, scalable_svg)
    generated.append(("linux/icons/hicolor/scalable/apps/folio.svg", scalable_svg))

    # 5. Validate Icon Composer .icon bundle
    validate_icon_composer_bundle(os.path.join(BUILD_DIR, "appicon.icon"))

    # Verification summary
    print("\nGenerated Assets Verification:")
    for label, path in generated:
        sz_bytes = os.path.getsize(path)
        if path.endswith(".png"):
            w, h, depth, ctype = png_ihdr(path)
            alpha = "RGBA" if ctype == 6 else ("RGB" if ctype == 2 else f"type={ctype}")
            print(f"  OK  {label:46s} {w:4d}x{h:<4d} {depth}bit {alpha:4s} ({sz_bytes} B)")
        else:
            print(f"  OK  {label:46s} ({sz_bytes} B)")
    print("  OK  appicon.icon (schema & Assets cross-check passed)")


if __name__ == "__main__":
    main()
