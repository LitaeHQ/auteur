"""Plays the timeline of a film the way another editor would, and compares it with the film.

  uv run --no-project --no-config --python 3.12 --with opentimelineio --with numpy python -I -X utf8 tools/check/open-film.py <x.otio> <film.mp4>

It shares nothing with Auteur: the official OpenTimelineIO library reads the timeline, ffmpeg decodes the files, and what a clip,
a gap, a dissolve and a stack of tracks mean is worked out here from the documentation of that library. One line of JSON comes out.
"""
import json, os, subprocess, sys
import numpy as np
import opentimelineio as otio

W, H, RATE = 320, 180, 48000
path, film = sys.argv[1], sys.argv[2]
here = os.path.dirname(os.path.abspath(path))
timeline = otio.adapters.read_from_file(path)
fps = timeline.metadata["auteur"]["fps"][0] / timeline.metadata["auteur"]["fps"][1]
frames = round(timeline.duration().value_rescaled_to(fps))
count = lambda t: round(t.value_rescaled_to(fps))
problems = []


def ffmpeg(*args):
    r = subprocess.run(["ffmpeg", "-v", "error", *args, "-"], capture_output=True)
    if r.returncode:
        raise SystemExit(json.dumps({"ok": False, "why": r.stderr.decode()[-400:]}))
    return r.stdout


def pictures(file, alpha=False):
    c = 4 if alpha else 3
    return np.frombuffer(ffmpeg("-i", file, "-vf", f"scale={W}:{H}:flags=area", "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgba" if alpha else "rgb24"), np.uint8).reshape(-1, H, W, c)


def where(url):
    if os.path.isabs(url) or "://" in url:
        problems.append(f"{url} is not relative to the timeline")
    p = os.path.join(here, url)
    if not os.path.isfile(p):
        problems.append(f"{url} is not there")
    return p


media = {}


def shown(clip, at):
    """The picture of a clip at a frame of its media, as red, green, blue and cover (0 to 1)."""
    ref = clip.media_reference
    if isinstance(ref, otio.schema.ImageSequenceReference):
        i = at - count(ref.available_range.start_time)
        name = f"{ref.target_url_base}{ref.name_prefix}{ref.start_frame + i:0{ref.frame_zero_padding}d}{ref.name_suffix}"
        px = pictures(where(name), True)[0]
    else:
        url, still = ref.target_url, ref.target_url.endswith(".png")
        if url not in media:
            media[url] = pictures(where(url), still)
            if not still and len(media[url]) != count(ref.available_range.duration):
                problems.append(f"{url} has {len(media[url])} pictures, the timeline says {count(ref.available_range.duration)}")
        px = media[url][0 if still else min(at, len(media[url]) - 1)]
        if not still and at >= len(media[url]):
            problems.append(f"{url} is needed at {at} and ends before")
    px = px.astype(np.float32)
    return (px[..., :3], px[..., 3:] / 255) if px.shape[-1] == 4 else (px, np.ones((H, W, 1), np.float32))


def row(track):
    """The things of a track with their places: [item, from, to], and dissolves as [from, to, before, after]."""
    items, mixes, kids = [], [], list(track)
    for k in kids:
        if not isinstance(k, otio.schema.Transition):
            r = track.range_of_child(k)
            items.append((k, count(r.start_time), count(r.start_time + r.duration)))
    for i, k in enumerate(kids):
        if isinstance(k, otio.schema.Transition):
            before, after = (kids[i - 1] if i else None), (kids[i + 1] if i + 1 < len(kids) else None)
            cut = next(a for x, a, b in items if x is after) if after is not None else items[-1][2]
            mixes.append((cut - count(k.in_offset), cut + count(k.out_offset), before, after))
    return items, mixes


def layer(track, f, items, mixes):
    """What a track shows at a frame: colour times cover, and cover."""
    def one(item):
        if item is None or isinstance(item, otio.schema.Gap):
            return np.zeros((H, W, 3), np.float32), np.zeros((H, W, 1), np.float32)
        begin = next(a for x, a, b in items if x is item)
        c, a = shown(item, count(item.source_range.start_time) + f - begin)
        return c * a, a
    for a, b, before, after in mixes:
        if a <= f < b:
            u, p, q = (f - a + 1) / (b - a + 1), one(before), one(after)
            return p[0] * (1 - u) + q[0] * u, p[1] * (1 - u) + q[1] * u
    return one(next((x for x, a, b in items if a <= f < b), None))


tracks = [(t, *row(t)) for t in timeline.video_tracks()]
real = pictures(film)
if len(real) != frames:
    problems.append(f"the film has {len(real)} pictures, the timeline {frames}")
apart = []
for f in range(min(frames, len(real))):
    out = np.zeros((H, W, 3), np.float32)
    for t, items, mixes in tracks:
        c, a = layer(t, f, items, mixes)
        out = out * (1 - a) + c
    apart.append(float(np.abs(out - real[f]).mean()))
apart = np.array(apart)

sound = {}
total = round(frames * RATE / fps)
mix = np.zeros((total, 2), np.float64)
for t in timeline.audio_tracks():
    for c, a, b in row(t)[0]:
        if isinstance(c, otio.schema.Gap):
            continue
        s = np.frombuffer(ffmpeg("-i", where(c.media_reference.target_url), "-f", "f32le", "-ac", "2", "-ar", str(RATE)), np.float32).reshape(-1, 2)
        at = int(a * RATE / fps)
        n = min(len(s), total - at)
        mix[at:at + n] += s[:n]
if len(timeline.audio_tracks()):
    heard = np.frombuffer(ffmpeg("-i", film, "-f", "f32le", "-ac", "2", "-ar", str(RATE)), np.float32).reshape(-1, 2)[:total]
    n = min(len(heard), total)
    db = lambda x: round(float(20 * np.log10(max(1e-9, np.sqrt(np.mean(np.square(x)))))), 1)
    best = min(range(-96, 97), key=lambda k: float(np.square(mix[200 + k:n - 200 + k, 0] - heard[200:n - 200, 0]).sum()))
    sound = {"filmDb": db(heard[:n]), "restDb": db(mix[:n] - heard[:n]), "lateMs": round(best / RATE * 1000, 2)}

# Two encodings of one picture differ by a few levels, and AAC changes the sound by about 45 dB less than it is loud. Another shot is far over both.
if apart.max() > 15:
    problems.append(f"picture {int(apart.argmax())} is another one in the film")
if sound and sound["restDb"] > sound["filmDb"] - 25:
    problems.append("the sound is not that of the film")
print(json.dumps({"ok": not problems, "library": otio.__version__, "problems": sorted(set(problems))[:8], "frames": frames,
    "tracks": [f"{t.kind} {t.name}: {len([x for x in t if isinstance(x, otio.schema.Clip)])}" for t in timeline.tracks],
    "names": [c.name for c in timeline.video_tracks()[0].find_clips()],
    "apart": {"mean": round(float(apart.mean()), 2), "most": round(float(apart.max()), 2), "at": int(apart.argmax())}, "sound": sound}))
