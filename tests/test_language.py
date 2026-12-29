"""The two languages of the console (docs/HOW IT WORKS.md → Languages).

Text on screen is written in English in the code and goes through tx(); app/lang/bg.js holds the Bulgarian.
These checks read the code: a text that skips tx(), a missing or left-over translation, or a lost space fails here,
not in front of an audience. They also check which language a computer gets.
"""
import json
import os
import re
import shutil
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, ROOT)
import server  # noqa: E402

CYR = re.compile("[А-Яа-я]")
# Cyrillic that is data, not text on screen: names of files and folders on the disk, and the made-up play for the pictures (SHOTS in main.js).
DATA = {"ПРИМЕР", "Музика", "Гласове", "Песни", "Деца (бекъп)", "Видеа", "Аудио", "Екран", "Документи", "Резервни копия", "сценарий.json",
        "Български"}
DATA_IN = {"main.js": ("Видеа/Opening.m4a",), "ui-dialogs.js": ("Аудио/",), "propresenter.js": ("Extracted from the video",), "prompter.html": ("ф", "Ф")}          # the key F on a Bulgarian keyboard


def literals(s):
    """The string literals of a JavaScript file: (start, end, text). Comments and regular expressions are skipped."""
    out, i, n, prev = [], 0, len(s), ""
    while i < n:
        c = s[i]
        if s.startswith("//", i):
            j = s.find("\n", i)
            i = n if j < 0 else j
            continue
        if s.startswith("/*", i):
            i = s.find("*/", i) + 2
            continue
        if c == "/" and (not prev or prev in "(,=:[!&|?{};+-*%~^<>" or s[max(0, i - 8):i].rstrip().endswith("return")):
            j, cl = i + 1, False
            while j < n and (s[j] != "/" or cl):
                if s[j] == "\\":
                    j += 1
                elif s[j] == "[":
                    cl = True
                elif s[j] == "]":
                    cl = False
                elif s[j] == "\n":
                    break
                j += 1
            if j < n and s[j] == "/":
                i, prev = j + 1, "/"
                continue
        if c in "'\"`":
            j = i + 1
            while s[j] != c:
                j += 2 if s[j] == "\\" else 1
            out.append((i, j + 1, s[i + 1:j]))
            i, prev = j + 1, c
            continue
        if not c.isspace():
            prev = c
        i += 1
    return out


def plain(raw):
    return re.sub(r"\\(u[0-9a-fA-F]{4}|.)", lambda m: {"n": "\n", "t": "\t"}.get(m[1], chr(int(m[1][1:], 16)) if len(m[1]) == 5 else m[1]), raw)


def read(*p):
    with open(os.path.join(ROOT, *p), encoding="utf-8") as f:
        return f.read()


def scripts():
    for n in sorted(os.listdir(os.path.join(ROOT, "app", "js"))):
        if n.endswith(".js"):
            yield n, read("app", "js", n)
    for n in ("prompter.html", "wall.html"):
        yield n, re.findall(r"<script>(.*?)</script>", read("app", n), re.S)[-1]
    yield "desktop/main.js", read("desktop", "code", "main.js")


def page_texts(name):
    s = re.sub(r"<!--.*?-->|<style.*?</style>|<script.*?</script>", "", read("app", name), flags=re.S)
    for m in re.finditer(r'title="([^"]*)"|>([^<>]+)<', s):
        t = (m[1] or m[2] or "").strip().replace("&#10;", "\n")
        if re.search(r"[^\W\d_]", t):
            yield t


class WordsTest(unittest.TestCase):
    bg = server.words("bg")

    def used(self):
        """Every key the program can ask for → where."""
        keys = {}
        for name, s in scripts():
            lits = literals(s)
            for k, (a, b, raw) in enumerate(lits):
                m = re.search(r"\b(txf?)\($", s[:a])
                if m and name != "lang.js":
                    note = lits[k + 1] if k + 1 < len(lits) and s[b:lits[k + 1][0]].strip() == "," and m[1] == "tx" else None
                    keys.setdefault(plain(raw) + ("|" + plain(note[2]) if note else ""), name)
        for m in re.finditer(r'\bL\("((?:[^"\\]|\\.)*)"\)', read("server.py")):
            keys.setdefault(m[1], "server.py")
        for f in ("index.html", "prompter.html", "wall.html"):
            for t in page_texts(f):
                if t in self.bg or t + "|page" in self.bg:
                    keys.setdefault(t + "|page" if t + "|page" in self.bg else t, f)
        return keys

    def test_nothing_skips_the_translation(self):
        bad = []
        for name, s in scripts():
            for a, b, raw in literals(s):
                t = plain(raw)
                if not CYR.search(t) or t in DATA or any(x in t for x in DATA_IN.get(name, ())):
                    continue
                if name == "desktop/main.js" and (re.search(r"(log|file|Error)\($", s[:a]) or re.search(r"\blog\([^;]*$", s[max(0, a - 160):a]) or t in ("Пулт за сценки", "Настройки на програмата.json")):
                    continue                                          # its log, for us; the folder of its settings
                bad.append("%s:%d %s" % (name, s.count("\n", 0, a) + 1, t[:70]))
        self.assertEqual(bad, [], "Bulgarian in the code that is not in app/lang/bg.js")
        for f in ("index.html", "prompter.html", "wall.html"):
            self.assertEqual([t for t in page_texts(f) if CYR.search(t)], [], f)
        css = re.sub(r"/\*.*?\*/", "", read("app", "style.css"), flags=re.S)
        self.assertIsNone(CYR.search(css), "text in the style sheet")

    def test_every_text_has_a_translation_and_none_is_left_over(self):
        used = self.used()
        self.assertGreater(len(used), 1100, "the check reads the code")
        self.assertEqual(sorted(k + "  ← " + w for k, w in used.items() if k not in self.bg), [], "no Bulgarian for these")
        self.assertEqual(sorted(k for k in self.bg if k not in used), [], "translations nobody asks for")
        letters = [t for f in ("index.html", "prompter.html", "wall.html") for t in page_texts(f) if t not in self.bg and t + "|page" not in self.bg]
        self.assertEqual([t for t in letters if t not in ("GO", "Enter", "Esc", "T")], [], "texts in the page without a translation")

    def test_a_translation_keeps_the_shape(self):
        bad = []
        for k, v in self.bg.items():
            en = k.split("|")[0] if k != "description|" else k
            edge = lambda s: (re.match(r"\s*", s)[0], re.search(r"\s*$", s)[0])      # noqa: E731
            if edge(en) != edge(v) and not k.endswith("|"):
                bad.append("spaces at the ends: %r → %r" % (en, v))
            if en.count("\n") != v.count("\n"):
                bad.append("lines: %r" % en)
            if sorted(re.findall(r"\{\w+\}|%[sd]", en)) != sorted(re.findall(r"\{\w+\}|%[sd]", v)):
                bad.append("values: %r → %r" % (en, v))
        self.assertEqual(bad, [])


class WhichLanguageTest(unittest.TestCase):
    """English for a new computer; a computer from before the languages stays Bulgarian until someone changes it."""

    def setUp(self):
        self.env = os.environ.pop("SCENKA_LANG", None)
        self.dir = tempfile.mkdtemp(prefix="scenka-lang-")
        self.old = server.DATA
        server.configure(os.path.join(self.dir, "data"), os.path.join(self.dir, "none"))

    def tearDown(self):
        server.configure(self.old, os.path.join(self.dir, "none"))
        shutil.rmtree(self.dir, ignore_errors=True)
        if self.env is not None:
            os.environ["SCENKA_LANG"] = self.env

    def test_new_computer_is_english(self):
        self.assertEqual(server.current_lang(), "en")
        self.assertEqual(server.read_prefs()["lang"], "en")
        self.assertEqual(server.current_project_name(), "New play", "the first project has an English name")
        self.assertEqual(server.L("invalid script"), "invalid script")

    def test_settings_from_before_the_languages_stay_bulgarian(self):
        os.makedirs(server.DATA, exist_ok=True)
        server.write_json(server.PREFS_FILE, {"sinkName": "Studio 24c", "master": 0.8, "pp": {"host": "127.0.0.1", "port": 43567}})
        self.assertEqual(server.current_lang(), "bg")
        self.assertEqual(server.read_prefs()["lang"], "bg")
        self.assertEqual(server.L("invalid script"), "невалиден сценарий")
        self.assertEqual(server.L("a text without a translation"), "a text without a translation")
        # a window that was opened before the languages saves its settings without one
        self.assertEqual(server.write_prefs({"sinkName": "X", "master": 1})["lang"], "bg", "an old window does not change the language")
        self.assertEqual(server.write_prefs({"sinkName": "X", "master": 1, "lang": "en"})["lang"], "en", "the setting does")
        self.assertEqual(server.write_prefs({"sinkName": "X", "master": 1})["lang"], "en")
        self.assertEqual(server.write_prefs({"lang": "xx"})["lang"], "en", "an unknown language is not kept")
        self.assertEqual(server.read_json(server.PREFS_FILE)["lang"], "en", "written in the file")

    def test_old_project_with_the_hall_in_it_is_bulgarian(self):
        d = os.path.join(server.PROJECTS, "Стар")
        server.skeleton(d)
        server.write_json(os.path.join(d, server.SHOW_FILE), {"title": "Стар", "settings": {"sinkName": "Studio 24c"}, "cues": []})
        self.assertEqual(server.read_prefs()["lang"], "bg")

    def test_names_of_the_start_files(self):
        for names in server.START_STOP.values():
            for n in names:
                self.assertTrue(os.access(os.path.join(ROOT, n), os.X_OK), n)


if __name__ == "__main__":
    unittest.main()
