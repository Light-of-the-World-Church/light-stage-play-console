#!/usr/bin/env python3
"""Puts this version of the console into the folder where it is used.

    python3 -I tools/install.py <folder> --check     only says what would change
    python3 -I tools/install.py <folder>             saves the version that is there, then puts this one in its place

This folder (the repository) is where the console is changed; <folder> is where the church runs it. "Screens" shows the running
console, so it needs nothing more. Refuses while a play is running. Nothing is deleted: files that are only in <folder> stay and
are listed, and so does its CLAUDE.md. The version before it comes back with tools/rollback.py (or „Върни предишната версия.command“).
Afterwards open the console again from its icon: an older server restarts by itself.
"""
import os
import shutil
import subprocess
import sys
import time
import urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
sys.path.insert(0, os.path.join(ROOT, "tools"))
import server_check  # noqa: E402

FOLDERS = ("app", "tests", "tools", "docs", "desktop")
SKIP = {"__pycache__", ".DS_Store"}
KEEP = {"CLAUDE.md"}                             # the rules of that computer


def read(p):
    try:
        with open(p, "rb") as f:
            return f.read()
    except OSError:
        return None


def files(root):
    """The program, without what belongs to one computer (backups, logs, the built window)."""
    out = [n for n in os.listdir(root) if (n.endswith((".py", ".md", ".command")) or n == "LICENSE") and n not in KEEP and os.path.isfile(os.path.join(root, n))]
    for top in FOLDERS:
        for d, ds, fs in os.walk(os.path.join(root, top)):
            ds[:] = [x for x in ds if x not in SKIP]
            out += [os.path.relpath(os.path.join(d, f), root) for f in fs if f not in SKIP]
    return sorted(out)


def plan(target):
    """(what is copied: from → to, what is only there)."""
    here, there = files(ROOT), files(target)
    pairs = [(f, f) for f in here]
    # The Bulgarian documents used to be at the top of the folder and in docs/: where they still are, they are kept up to date too.
    old = [(f, os.path.join(d, os.path.basename(f))) for f in here if os.path.dirname(f) == os.path.join("docs", "bg") for d in ("", "docs")]
    pairs += [(a, b) for a, b in old if b in there and b not in here]
    change = [(a, b) for a, b in pairs if read(os.path.join(ROOT, a)) != read(os.path.join(target, b))]
    return change, sorted(set(there) - {b for _, b in pairs})


def main(args, busy=None):
    check = "--check" in args
    names = [a for a in args if not a.startswith("--")]
    if len(names) != 1:
        print(__doc__)
        return 2
    target = os.path.abspath(names[0])
    if not all(os.path.exists(os.path.join(target, x)) for x in ("server.py", "app/index.html", "tools/rollback.py")):
        print("Not a console folder: " + target)
        return 2
    if os.path.realpath(target) == os.path.realpath(ROOT):
        print("This is the same folder.")
        return 2
    change, only = plan(target)
    for a, b in change:
        print(("new      " if read(os.path.join(target, b)) is None else "changed  ") + b)
    for f in only:
        print("only there, stays  " + f)
    print("%d files to copy." % len(change))
    if check or not change:
        return 0
    if (busy or play_is_running)():
        print("A play is running (or it is not known). Nothing was changed: press STOP, close the console and try again.")
        return 3
    r = subprocess.run([sys.executable, "-I", os.path.join(target, "tools", "rollback.py"), "save", "обновяване от хранилището"])
    if r.returncode:
        print("The version that is there could not be saved. Nothing was changed.")
        return 4
    for a, b in change:
        dst = os.path.join(target, b)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        shutil.copy2(os.path.join(ROOT, a), dst + ".new")
        os.replace(dst + ".new", dst)            # never a half-written file
    left = plan(target)[0]
    print("Done. Open the console again from its icon." if not left else "NOT COMPLETE: " + ", ".join(b for _, b in left))
    return 1 if left else 0


def play_is_running(base="http://127.0.0.1:%s/" % os.environ.get("SCENKA_PORT", "8765")):
    try:
        status = server_check.get(base + "api/status")
    except urllib.error.URLError:
        return False                             # nothing answers there: the console is closed
    except Exception:
        return True                              # it answers, but not in a way that can be read
    return server_check.decide(None, status, time.time()) == 2


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
