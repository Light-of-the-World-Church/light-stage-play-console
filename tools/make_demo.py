#!/usr/bin/env python3
"""Makes a small demo play, so the console can be tried without any recordings: python3 -I tools/make_demo.py [name]

A new project "Demo – The Lost Sheep" appears in the projects folder (SCENKA_DATA, else ~/Documents/Stage Play Console) and becomes the
open one. The music and the pictures are computed here and the voices are the Mac's own (say). A project that already exists is never
touched. The pictures are shown by the console's own window (the "Pictures" button): nothing is sent to ProPresenter.
"""
import json
import math
import os
import random
import struct
import subprocess
import sys
import tempfile
import wave
import zlib
from concurrent.futures import ThreadPoolExecutor

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, ROOT)
sys.dont_write_bytecode = True
import server  # noqa: E402

SR = 22050
NOTE = {"C": 261.63, "D": 293.66, "E": 329.63, "F": 349.23, "G": 392.00, "A": 440.00, "B": 493.88}
MUSIC, VOICES, SONGS, BACKUPS = server.AUDIO_FOLDERS          # the folders on the disk (their names are the same in every language)
VOICE = "Samantha"


def pad(progression, secs=6.0):
    """Soft chords: (root, minor?)."""
    out, n = [], int(SR * secs)
    for root, minor in progression:
        f = NOTE[root]
        chord = [f / 2, f, f * 2 ** ((3 if minor else 4) / 12), f * 2 ** (7 / 12)]
        for i in range(n):
            t = i / SR
            env = min(1, t / 1.2) * min(1, (secs - t) / 1.2)
            out.append(0.15 * env * sum(math.sin(2 * math.pi * x * t + k) * (0.6 if k == 0 else 0.35) for k, x in enumerate(chord)))
    return out


def bells(notes, step=0.45):
    out = [0.0] * int(SR * (len(notes) * step + 2.5))
    for j, name in enumerate(notes):
        if name == "-":
            continue
        f, st = NOTE[name[0]] * (2 if name.endswith("'") else 1), int(j * step * SR)
        for i in range(min(int(SR * 2.4), len(out) - st)):
            t = i / SR
            out[st + i] += 0.26 * math.exp(-t * 2.2) * (math.sin(2 * math.pi * f * t) + 0.3 * math.sin(4 * math.pi * f * t))
    return out


def m4a(src, out):
    subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", "-b", "64000", src, out], check=True)


def sound(out, samples):
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "s.wav")
        with wave.open(p, "wb") as w:
            w.setnchannels(1)
            w.setsampwidth(2)
            w.setframerate(SR)
            w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s)) * 32000)) for s in samples))
        m4a(p, out)


def say(out, text):
    with tempfile.TemporaryDirectory() as td:
        p = os.path.join(td, "v.aiff")
        subprocess.run(["say", "-v", VOICE, "-r", "165", "-o", p, text], check=True)
        m4a(p, out)


def painting(out, top, low, hills, light=None, stars=0, house=False, w=960, h=540):
    """A quiet landscape, as a PNG. top, low – the colours of the sky; hills – (height, colour) from the far one to the near one; light – (x, y, radius, colour)."""
    sky = [[top[k] + (low[k] - top[k]) * min(1, y / (h * .72)) for k in range(3)] for y in range(h)]
    rows = [bytearray(bytes(int(c) for c in sky[y]) * w) for y in range(h)]

    def paint(x, y, colour, a):
        if 0 <= x < w and 0 <= y < h and a > 0:
            i, row, a = x * 3, rows[y], min(1, a)
            for k in range(3):
                row[i + k] = int(row[i + k] + (colour[k] - row[i + k]) * a)
    rnd = random.Random(3)                                                      # the same stars every time
    for _ in range(stars):
        x, y, a = rnd.randrange(w), rnd.randrange(int(h * .5)), rnd.uniform(.3, .95)
        paint(x, y, (255, 255, 240), a)
        paint(x + 1, y, (255, 255, 240), a * .5)
    if light:
        cx, cy, rad, colour = light
        for y in range(max(0, cy - rad * 4), min(h, cy + rad * 4)):
            for x in range(max(0, cx - rad * 4), min(w, cx + rad * 4)):
                d = math.hypot(x - cx, y - cy)
                paint(x, y, colour, rad + .5 - d if d < rad + .5 else .45 * max(0, 1 - (d - rad) / (rad * 3)) ** 2)
    for n, (height, colour) in enumerate(hills):
        for x in range(w):
            edge = h * (1 - height) - h * .07 * math.sin(x / w * (3.1 + n) + n * 2.2) - h * .025 * math.sin(x / w * 9 + n)
            if house and n == len(hills) - 1 and abs(x - w * .3) < 46:
                edge = min(edge, h * (1 - height) - 40 + max(0, abs(x - w * .3) - 6) * .9)
            for y in range(max(0, int(edge)), h):
                a, i, row = min(1, y + 1 - edge), x * 3, rows[y]
                shade = 1 - .35 * (y - edge) / h
                for k in range(3):
                    row[i + k] = int(row[i + k] * (1 - a) + colour[k] * shade * a)
    if house:
        for y in range(int(h * (1 - hills[-1][0])) - 4, int(h * (1 - hills[-1][0])) + 14):
            for x in range(int(w * .3) - 7, int(w * .3) + 7):
                paint(x, y, (255, 214, 120), 1)
    chunk = lambda kind, data: struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))      # noqa: E731
    with open(out, "wb") as f:
        f.write(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0))
                + chunk(b"IDAT", zlib.compress(b"".join(b"\0" + bytes(row) for row in rows), 6)) + chunk(b"IEND", b""))


PICTURES = {"Hills at sunset": dict(top=(62, 48, 92), low=(248, 158, 88), light=(610, 300, 34, (255, 226, 160)), hills=[(.40, (122, 78, 92)), (.31, (84, 58, 74)), (.19, (44, 40, 52))]),
            "Night hills": dict(top=(8, 12, 32), low=(34, 48, 84), light=(730, 110, 26, (232, 236, 250)), stars=170, hills=[(.38, (24, 34, 58)), (.29, (16, 24, 42)), (.18, (9, 14, 26))]),
            "Morning light": dict(top=(120, 170, 214), low=(255, 222, 170), light=(300, 270, 40, (255, 248, 214)), hills=[(.40, (128, 160, 140)), (.30, (92, 134, 98)), (.19, (62, 100, 66))]),
            "Home": dict(top=(34, 40, 84), low=(222, 128, 98), stars=40, house=True, hills=[(.39, (92, 70, 98)), (.27, (50, 44, 66))])}
TUNES = {"Evening": [("C", 0), ("F", 0), ("A", 1), ("G", 0)], "Searching": [("A", 1), ("F", 0), ("D", 1), ("E", 1)], "Home again": [("G", 0), ("C", 0), ("D", 0), ("G", 0)]}
NARRATOR = {"Narrator 1": "Once there was a shepherd who had a hundred sheep. Every evening he counted them.",
            "Narrator 2": "The wind was cold, and the hills were dark. But the shepherd went on.",
            "Narrator 3": "And there was more joy over that one sheep than over all the others."}
SPOKEN = {"Shepherd – counts": "Ninety-eight, ninety-nine. One is missing!", "Child – asks": "Will you go out in the dark for only one?",
          "Shepherd – answers": "For only one. I know her by name."}
SONG = "Song – A hundred sheep"


def play():
    """The script. The format is described in docs/code-map.md."""
    seq = iter(range(1, 1000))
    iid = lambda: "d%03d" % next(seq)                                                        # noqa: E731
    music = lambda n, start=0: {"id": iid(), "type": "audio", "layer": "L-music", "start": start, "file": "%s/%s.m4a" % (MUSIC, n), "label": n, "fadeIn": 3, "fadeOut": 3, "loop": True}      # noqa: E731
    voice = lambda n, start: {"id": iid(), "type": "audio", "layer": "L-voice", "start": start, "file": "%s/%s.m4a" % (VOICES, n), "label": n, "text": NARRATOR[n]}                          # noqa: E731
    picture = lambda n, start=0: {"id": iid(), "type": "pp", "layer": "L-screen", "start": start, "action": "media", "playlist": "own", "playlistName": server.D_SCREEN,
                                  "target": n + ".png", "targetName": n, "mediaType": "image", "duration": 0}   # noqa: E731
    line = lambda who, what, start: {"id": iid(), "type": "line", "layer": "L-text", "start": start, "who": who, "text": SPOKEN[what], "backup": "%s/%s.m4a" % (BACKUPS, what), "duck": True}  # noqa: E731
    act = lambda text, after="": {"id": iid(), "type": "action", "layer": "L-action", "text": text, "after": after}                                                                       # noqa: E731
    cue = lambda scene, name, items, notes="", **k: dict({"id": iid(), "scene": scene, "name": name, "notes": notes, "items": items, "stopLayers": []}, **k)                               # noqa: E731
    count, ask, answer = line("Shepherd", "Shepherd – counts", 1), line("Child", "Child – asks", 1), line("Shepherd", "Shepherd – answers", 8)
    cues = [
        cue("The evening", "The hills at sunset", [music("Evening"), picture("Hills at sunset"), voice("Narrator 1", 3)], "Wait until the room is quiet. Then the lights go down."),
        cue("The evening", "The shepherd counts", [count, act("The shepherd walks along the fence and counts"), act("Wait until he looks at the empty place – then GO", count["id"])]),
        cue("The evening", "For only one", [ask, answer], "The child comes in from the left."),
        cue("The search", "Out into the dark", [music("Searching"), picture("Night hills"), voice("Narrator 2", 2.5)], "The lantern is behind the rock.", end="next", endDelay=2),
        cue("The search", "He finds her", [picture("Morning light", 1), act("The shepherd kneels and lifts the sheep on his shoulders")], "Take your time here."),
        cue("Home again", "The song", [{"id": iid(), "type": "audio", "layer": "L-music", "start": 0, "file": "%s/%s.m4a" % (SONGS, SONG), "label": SONG, "fadeIn": 0, "fadeOut": 2, "loop": False}], "Everyone sings.", end="next"),
        cue("Home again", "There is joy", [music("Home again"), picture("Home"), voice("Narrator 3", 2)]),
        cue("Home again", "The end", [{"id": iid(), "type": "fade", "layer": "L-music", "start": 0, "fade": 6}], "Everyone comes to the front."),
    ]
    layers = [{"id": "L-music", "kind": "audio", "name": "Music", "color": "#7b96b8", "carry": True, "duck": True, "ducks": False},
              {"id": "L-voice", "kind": "audio", "name": "Voices", "color": "#9d8cc0", "carry": False, "duck": False, "ducks": True},
              {"id": "L-screen", "kind": "screen", "name": "Screen", "color": "#74a89b", "carry": True},
              {"id": "L-text", "kind": "text", "name": "Lines", "color": "#bba476", "carry": False},
              {"id": "L-action", "kind": "action", "name": "Actions", "color": "#c98276", "carry": False}]
    return layers, cues


def main(name="Demo – The Lost Sheep"):
    name = server.create_project(name)                     # refuses a name that already exists
    pdir = os.path.join(server.PROJECTS, name)
    audio = lambda folder, n: os.path.join(pdir, server.D_AUDIO, folder, n + ".m4a")          # noqa: E731
    mel = "E G A G E - C' - A G E D - E C - E G A G E - C' - A G E D C - - -".split()
    os.makedirs(os.path.join(pdir, server.D_SCREEN), exist_ok=True)
    with ThreadPoolExecutor(4) as pool:
        jobs = [pool.submit(sound, audio(MUSIC, n), pad(p * 2)) for n, p in TUNES.items()] + [pool.submit(sound, audio(SONGS, SONG), bells(mel * 2))]
        jobs += [pool.submit(say, audio(VOICES, n), t) for n, t in NARRATOR.items()] + [pool.submit(say, audio(BACKUPS, n), t) for n, t in SPOKEN.items()]
        jobs += [pool.submit(painting, os.path.join(pdir, server.D_SCREEN, n + ".png"), **p) for n, p in PICTURES.items()]
        for j in jobs:
            j.result()
    path = os.path.join(pdir, server.SHOW_FILE)
    show = server.read_json(path)
    show["layers"], show["cues"] = play()
    show["settings"] = {"duck": 0.35, "crossfade": 3, "pp": {"enabled": True, "out": "own"}}
    server.write_json(path, show)
    server.set_current(name)
    print("Made: " + pdir)


if __name__ == "__main__":
    try:
        main(*sys.argv[1:2])
    except (FileExistsError, ValueError) as e:
        sys.exit(str(e))
