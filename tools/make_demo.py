#!/usr/bin/env python3
"""Makes a small demo play, so the console can be tried without any recordings: python3 -I tools/make_demo.py [name]

A new project "Demo – The Lost Sheep" appears in the projects folder (SCENKA_DATA, else ~/Documents/Stage Play Console) and becomes the
open one. The music is computed here and the voices are the Mac's own (say). A project that already exists is never touched.
The pictures are only names: nothing is sent to ProPresenter until the wall is turned on and real pictures are chosen in Properties.
"""
import json
import math
import os
import struct
import subprocess
import sys
import tempfile
import wave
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
    picture = lambda n, start=0: {"id": iid(), "type": "pp", "layer": "L-screen", "start": start, "action": "media", "playlist": "demo", "playlistName": "Demo pictures",
                                  "target": "demo-" + n.lower().replace(" ", "-"), "targetName": n, "mediaType": "image", "duration": 0}   # noqa: E731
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
    with ThreadPoolExecutor(4) as pool:
        jobs = [pool.submit(sound, audio(MUSIC, n), pad(p * 2)) for n, p in TUNES.items()] + [pool.submit(sound, audio(SONGS, SONG), bells(mel * 2))]
        jobs += [pool.submit(say, audio(VOICES, n), t) for n, t in NARRATOR.items()] + [pool.submit(say, audio(BACKUPS, n), t) for n, t in SPOKEN.items()]
        for j in jobs:
            j.result()
    path = os.path.join(pdir, server.SHOW_FILE)
    show = server.read_json(path)
    show["layers"], show["cues"] = play()
    show["settings"] = {"duck": 0.35, "crossfade": 3, "pp": {"enabled": False}}
    server.write_json(path, show)
    server.set_current(name)
    print("Made: " + pdir)


if __name__ == "__main__":
    try:
        main(*sys.argv[1:2])
    except (FileExistsError, ValueError) as e:
        sys.exit(str(e))
