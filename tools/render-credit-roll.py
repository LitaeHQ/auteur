#!/usr/bin/env python3
"""Measure and rasterize an authored credit ribbon with the supplied OpenType font."""
import json
import math
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, features
from fontTools.ttLib import TTFont


class Rejection(Exception):
    def __init__(self, reason, **details):
        self.reason = reason
        self.details = details


def gate(ok, reason, **details):
    if not ok:
        raise Rejection(reason, **details)


def stamp(font, text):
    opts = {"anchor": "ls", "direction": "ltr", "language": "en"}
    left, top, right, bottom = font.getbbox(text, **opts)
    img = Image.new("L", (max(1, right-left)+8, max(1, bottom-top)+8))
    ImageDraw.Draw(img).text((4-left, 4-top), text, font=font, fill=236, **opts)
    box = img.getbbox()
    gate(box is not None, "glyph-row-has-no-actual-ink")
    return img.crop(box), top+box[1]-4


def render(spec_path, font_path, raw_path, layout_path):
    cfg = json.loads(Path(spec_path).read_text(encoding="utf-8"))
    gate(features.check("raqm"), "no-freetype-raqm-text-layout-available")
    with TTFont(font_path, checkChecksums=1) as font:
        cmap = font.getBestCmap()
        gate(bool(cmap), "supplied-font-has-no-nominal-unicode-mapping")
        for row in cfg["rows"]:
            for component in ("role", "name"):
                missing = sorted({ord(ch) for ch in row[component] if ord(ch) not in cmap or cmap[ord(ch)] == ".notdef"})
                gate(not missing, "pinned-font-does-not-cover-approved-glyph-space", id=row["id"], component=component,
                     missingCodepoints=missing)
    w, h = cfg["raster"]
    left, top, right, bottom = cfg["safe"]
    d = cfg["design"]
    rate_layout = ImageFont.Layout.RAQM
    fonts = {
        "role": ImageFont.truetype(font_path, d["rolePx"], layout_engine=rate_layout),
        "name": ImageFont.truetype(font_path, d["namePx"], layout_engine=rate_layout),
    }
    pitch, speed = d["linePx"], d["speedPx"]
    ribbon = Image.new("L", (w, pitch*len(cfg["rows"])))
    left_col = d["dividerX"] - d["gutterPx"] // 2
    right_col = d["dividerX"] + math.ceil(d["gutterPx"] / 2)
    rows = []
    for i, auth in enumerate(cfg["rows"]):
        baseline = pitch*i+math.floor(pitch*.68)
        bounds = {}
        for role, x_limit in (("role", left_col), ("name", right_col)):
            img, ink_top = stamp(fonts[role], auth[role])
            x = x_limit-img.width if role == "role" else x_limit
            y = baseline+ink_top
            box = [x, y, x+img.width, y+img.height]
            gate(x>=left+4 and x+img.width<=right-4 and y>=pitch*i+3 and y+img.height<=pitch*(i+1)-3,
                 "actual-font-ink-does-not-fit-credit-cell", id=auth["id"], component=role,
                 ink=[img.width,img.height], aperture=cfg["safe"], rowPitch=pitch)
            ribbon.paste(img, (x, y))
            bounds[role] = box
        y1 = min(b[1] for b in bounds.values())
        y2 = max(b[3] for b in bounds.values())
        first = max(1, math.ceil((y2+4)/speed))
        last = min(cfg["scrollFrames"], math.floor((bottom+y1-top-4)/speed))
        full_count = last-first+1
        gate(full_count >= d["minFullyVisibleFrames"], "actual-row-has-insufficient-full-safe-aperture-dwell",
             id=auth["id"], fullyVisibleFrames=max(0, full_count), minimum=d["minFullyVisibleFrames"])
        offset = d["headBlank"]-1
        a, b = first+offset, last+offset
        rows.append({"id":auth["id"], "inkOnRibbon": bounds, "fullyVisible":[a, b+1],
                     "witnessFrames":[a+math.floor((b-a)*.20), a+math.floor((b-a)*.80)]})
    summary = {"raster":cfg["raster"], "frames":cfg["clock"]["frames"], "dimensionsOfRibbon":[w,ribbon.height], "rows":rows}
    Path(layout_path).write_text(json.dumps(summary, separators=(",",":"))+"\n", encoding="utf-8")
    with open(raw_path, "xb") as output:
        for index in range(cfg["clock"]["frames"]):
            frame = Image.new("L", (w, h))
            if d["headBlank"]<=index<d["headBlank"]+cfg["scrollFrames"]:
                y = bottom-(index-d["headBlank"]+1)*speed
                src_top = max(0,top-y)
                src_bottom = min(ribbon.height,bottom-y)
                if src_top<src_bottom:
                    frame.paste(ribbon.crop((0,src_top,w,src_bottom)), (0,src_top+y))
            output.write(frame.convert("RGB").tobytes())


if __name__ == "__main__":
    try:
        render(*sys.argv[1:])
    except Rejection as failure:
        print(json.dumps({"reason":failure.reason, "details":failure.details}, ensure_ascii=False))
        sys.exit(2)
