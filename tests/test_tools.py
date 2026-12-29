"""Тестове на помощниците в tools/ (иконата на десктопа и пускането).

Не пускат сървър, не отварят Chrome и не пипат десктопа.
"""
import os
import re
import struct
import subprocess
import sys
import tempfile
import unittest
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "tools", "icon"))
import make_icns  # noqa: E402


def tiny_png(size):
    """Квадратна сива PNG картинка size×size (само със стандартната библиотека)."""
    def chunk(t, d):
        return struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    raw = b"".join(b"\x00" + b"\x80" * size for _ in range(size))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", size, size, 8, 0, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


class ToolsTest(unittest.TestCase):
    def test_icns_from_pngs(self):
        with tempfile.TemporaryDirectory() as tmp:
            pngs = []
            for n in (1024, 32):
                p = os.path.join(tmp, "%d.png" % n)
                with open(p, "wb") as f:
                    f.write(tiny_png(n))
                pngs.append(p)
            out = os.path.join(tmp, "a.icns")
            make_icns.main(out, pngs)
            with open(out, "rb") as f:
                data = f.read()
            self.assertEqual(data[:4], b"icns")
            self.assertEqual(struct.unpack(">I", data[4:8])[0], len(data), "дължината в заглавието е вярна")
            self.assertIn(b"ic10", data, "1024 px запис")
            self.assertIn(b"ic11", data, "32 px запис")
            with self.assertRaises(AssertionError):
                bad = os.path.join(tmp, "bad.png")
                with open(bad, "wb") as f:
                    f.write(tiny_png(100))
                make_icns.main(out, [bad])

    def test_launcher_scripts(self):
        for rel in ("tools/start.sh", "tools/make_app.sh", "tools/run_tests.sh", "tools/screens.sh", "Старт сценка.command", "Start.command", "Stop.command", "Tests.command"):
            p = os.path.join(ROOT, rel)
            self.assertTrue(os.access(p, os.X_OK), rel + " се пуска с двоен клик / от иконата")
            self.assertEqual(subprocess.run(["bash", "-n", p]).returncode, 0, rel + ": синтаксис")
        with open(os.path.join(ROOT, "tools", "start.sh"), encoding="utf-8") as f:
            s = f.read()
        self.assertIn("--app=", s, "отделен прозорец без раздели")
        self.assertIn("Scenka-Chrome", s, "собствен профил на Chrome")
        self.assertIn("api/projects", s, "проверява, че сървърът е новият (с проекти)")
        self.assertIn("tools/server_check.py", s, "стар сървър – пуска се наново от иконата")
        self.assertIn("lsof -tiTCP:$PORT -sTCP:LISTEN", s, "спира се по порт")
        with open(os.path.join(ROOT, "tools", "icon", "icon.svg"), encoding="utf-8") as f:
            self.assertIn("<svg", f.read())

    def test_dev_tools(self):
        """Инструментите за проверка (docs/ПРОВЕРКА при промяна.md): снимки, мутации – пускат се и не пипат залата."""
        import json
        import py_compile
        p = os.path.join(ROOT, "tools", "screens.sh")
        self.assertTrue(os.access(p, os.X_OK), "screens.sh се пуска")
        self.assertEqual(subprocess.run(["bash", "-n", p]).returncode, 0, "screens.sh: синтаксис")
        with open(p, encoding="utf-8") as f:
            s = f.read()
        self.assertIn("SCENKA_PP=off", s, "снимките не пращат нищо към ProPresenter")
        self.assertIn("--mute-audio", s, "снимките са без звук")
        self.assertIn("?test&shot=", s, "снимките са на пробния адрес")
        self.assertIn("shot_hold.py", s, "снимката чака пулта да е готов")
        for rel in ("tools/mutate.py", "tools/shot_hold.py", "tools/server_check.py"):
            py_compile.compile(os.path.join(ROOT, rel), doraise=True)
        mdir = os.path.join(ROOT, "tests", "мутации")
        for name in os.listdir(mdir):
            if name.endswith(".json"):
                with open(os.path.join(mdir, name), encoding="utf-8") as f:
                    muts = json.load(f)
                for m in muts:
                    self.assertTrue({"file", "old", "new", "why"} <= set(m), name + ": " + str(m)[:80])
                    with open(os.path.join(ROOT, m["file"]), encoding="utf-8") as f:
                        self.assertEqual(f.read().count(m["old"]), 1, name + ": текстът за мутация трябва да е точно веднъж – " + m["why"])



class DemoTest(unittest.TestCase):
    """tools/make_demo.py: пробната сценка за нов човек – отваря се, пълна е и не пипа съществуващ проект."""

    def test_demo_play(self):
        import json
        with tempfile.TemporaryDirectory() as tmp:
            env = dict(os.environ, SCENKA_DATA=tmp, SCENKA_LEGACY=os.path.join(tmp, "няма"))
            run = lambda: subprocess.run([sys.executable, "-I", os.path.join(ROOT, "tools", "make_demo.py")], env=env, capture_output=True, text=True)      # noqa: E731
            r = run()
            self.assertEqual(r.returncode, 0, r.stderr)
            d = os.path.join(tmp, "Проекти", "Demo – The Lost Sheep")
            p = os.path.join(d, "сценарий.json")
            with open(p, encoding="utf-8") as f:
                raw = f.read()
            show = json.loads(raw)
            self.assertEqual(len(show["cues"]), 8)
            self.assertEqual(show["settings"]["pp"]["out"], "own", "картините са от прозореца на пулта – ProPresenter не получава нищо")
            pics = [i["target"] for c in show["cues"] for i in c["items"] if i["type"] == "pp"]
            self.assertEqual(len(pics), 4)
            for n in pics:
                with open(os.path.join(d, "Екран", n), "rb") as f:
                    b = f.read()
                self.assertEqual((b[:8], b[16:24], b[-8:-4]), (b"\x89PNG\r\n\x1a\n", bytes([0, 0, 3, 192, 0, 0, 2, 28]), b"IEND"), n)
                self.assertGreater(len(b), 8000, n)
            files = [i[k] for c in show["cues"] for i in c["items"] for k in ("file", "backup") if i.get(k)]
            self.assertGreater(len(files), 5)
            for n in files:
                self.assertGreater(os.path.getsize(os.path.join(d, "Аудио", n)), 1000, n)
            self.assertIsNone(re.search("[а-яА-Я]", json.dumps([[c["name"], c["scene"]] for c in show["cues"]], ensure_ascii=False)), "на английски")
            again = run()
            self.assertNotEqual(again.returncode, 0, "втори път – отказва")
            with open(p, encoding="utf-8") as f:
                self.assertEqual(f.read(), raw, "и не пипа първата")


class StopTest(unittest.TestCase):
    """Stop.command спира само сървъра на пулта и само на посочения порт (проба до пулт, който се ползва, не го закача).

    Истинските lsof и ps са подменени: проверката никога не стига до истински сървър."""

    def stop(self, name, command, port):
        with tempfile.TemporaryDirectory() as tmp:
            victim = subprocess.Popen(["/bin/sleep", "30"])
            try:
                for n, body in {"lsof": 'echo "$*" > "%s/asked"; echo %d' % (tmp, victim.pid), "ps": "echo '%s'" % command, "sleep": ":"}.items():
                    with open(os.path.join(tmp, n), "w", encoding="utf-8") as f:
                        f.write("#!/bin/bash\n" + body + "\n")
                    os.chmod(os.path.join(tmp, n), 0o755)
                env = dict(os.environ, PATH=tmp + ":" + os.environ["PATH"])
                env.pop("SCENKA_PORT", None)
                if port:
                    env["SCENKA_PORT"] = port
                out = subprocess.run(["bash", os.path.join(ROOT, name)], env=env, capture_output=True, text=True).stdout
                with open(os.path.join(tmp, "asked"), encoding="utf-8") as f:
                    asked = f.read()
                try:
                    victim.wait(2 if "server.py" in command else 0.3)
                except subprocess.TimeoutExpired:
                    pass
                return asked, victim.poll() is not None, out
            finally:
                if victim.poll() is None:
                    victim.kill()
                victim.wait()

    def test_only_the_console_and_only_its_port(self):
        for name in ("Stop.command", "Спри сценка.command"):
            asked, stopped, out = self.stop(name, "python3 server.py", "8794")
            self.assertIn("TCP:8794", asked, name + ": пробният порт")
            self.assertNotIn("8765", asked, name)
            self.assertTrue(stopped, out)
            asked, stopped, out = self.stop(name, "/Applications/Друго.app/друго", None)
            self.assertIn("TCP:8765", asked, name + ": обичайният порт")
            self.assertFalse(stopped, name + ": чужда програма на този порт не се спира")


class DocumentsTest(unittest.TestCase):
    """Документите: всяка препратка води до файл, и посочените програми съществуват."""

    def test_links_lead_somewhere(self):
        import urllib.parse
        docs = [os.path.join(d, n) for d, _, ns in os.walk(ROOT) if "/." not in d[len(ROOT):] for n in ns if n.endswith(".md")]
        self.assertGreater(len(docs), 8)
        bad = []
        for p in docs:
            with open(p, encoding="utf-8") as f:
                s = f.read()
            for u in re.findall(r"\]\(([^)#\s]+)(?:#[^)]*)?\)", s):
                if not re.match(r"[a-z]+:", u) and not os.path.exists(os.path.join(os.path.dirname(p), urllib.parse.unquote(u))):
                    bad.append("%s → %s" % (os.path.relpath(p, ROOT), u))
            for u in re.findall(r"`((?:app|tools|tests|docs|desktop)/[^`<>…*{]*\.(?:js|py|sh|md|json|html|css))`", s):
                if not os.path.exists(os.path.join(ROOT, u)):
                    bad.append("%s → `%s`" % (os.path.relpath(p, ROOT), u))
        self.assertEqual(bad, [])


class ColorsTest(unittest.TestCase):
    """style.css: зелено и червено има само в променливите – иначе „обърнатите цветове“ ще пропуснат нещо."""

    def test_state_colours_only_through_their_meaning(self):
        import colorsys
        with open(os.path.join(ROOT, "app", "style.css"), encoding="utf-8") as f:
            css = re.sub(r"/\*.*?\*/", "", f.read(), flags=re.S)
        roots = [r for r in re.findall(r":root[^{]*\{([^}]*)\}", css) if "--go:" in r]
        self.assertEqual(len(roots), 2, "основните и обърнатите")
        names = [set(re.findall(r"(--(?:go|stop|bad)[a-z-]*):", r)) for r in roots]
        self.assertEqual(names[0], names[1], "всеки цвят, който се обръща, го има и на двете места")
        self.assertFalse(re.findall(r"--(?:ok|del)", roots[1]), "„наред“ и триенето не се обръщат")
        rest = re.sub(r":root[^{]*\{[^}]*\}", "", css)
        found = []
        for m in re.finditer(r"#([0-9a-fA-F]{6})\b|rgba?\((\d+), ?(\d+), ?(\d+)", rest):
            r, g, b = [int(m[1][i:i + 2], 16) for i in (0, 2, 4)] if m[1] else [int(m[i]) for i in (2, 3, 4)]
            h, _, sat = colorsys.rgb_to_hls(r / 255, g / 255, b / 255)
            if sat > .25 and (h * 360 < 15 or h * 360 > 345 or 95 < h * 360 < 165):
                found.append(rest[rest.rfind("\n", 0, m.start()) + 1:m.end()])
        self.assertEqual(found, [], "зелено или червено направо в правилото")


class ShotHoldTest(unittest.TestCase):
    """tools/shot_hold.py: всяка снимка чака своето „готово“, не чуждото (по три се правят наведнъж)."""

    def test_each_picture_waits_for_its_own(self):
        import threading
        import time
        import urllib.request
        sys.path.insert(0, os.path.join(ROOT, "tools"))
        import shot_hold
        srv = shot_hold.ThreadingHTTPServer(("127.0.0.1", 0), shot_hold.H)
        srv.daemon_threads = True
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        get = lambda p: urllib.request.urlopen("http://127.0.0.1:%d%s" % (srv.server_port, p), timeout=10).read()      # noqa: E731
        done = []
        try:
            ts = {n: threading.Thread(target=lambda n=n: (get("/hold?" + n), done.append(n)), daemon=True) for n in ("a", "b")}
            for t in ts.values():
                t.start()
            time.sleep(0.3)
            self.assertEqual(done, [], "чакат")
            get("/ready?b")
            ts["b"].join(5)
            time.sleep(0.2)
            self.assertEqual(done, ["b"], "само готовата тръгва")
            get("/ready?a")
            ts["a"].join(5)
            self.assertEqual(done, ["b", "a"])
        finally:
            srv.shutdown()
            srv.server_close()


class ServerCheckTest(unittest.TestCase):
    """tools/server_check.py: иконата пуска наново стар сървър само ако нищо не свири."""

    def test_decide(self):
        sys.path.insert(0, os.path.join(ROOT, "tools"))
        import server_check as sc
        now = 1000.0
        idle = {"a": {"_seen": now - 2, "transport": "top", "playing": []}}
        self.assertEqual(sc.decide({"fresh": True}, None, now), 0, "сегашният код – нищо")
        self.assertEqual(sc.decide(None, idle, now), 1, "без /api/version (стар) и нищо не свири – наново")
        self.assertEqual(sc.decide({"fresh": False}, {}, now), 1, "сменен код, няма прозорци – наново")
        self.assertEqual(sc.decide({"fresh": False}, {"a": {"_seen": now - 2, "transport": "running"}}, now), 2, "сценката върви – не")
        self.assertEqual(sc.decide(None, {"a": {"_seen": now - 2, "transport": "stopped", "playing": [{"kind": "audio"}]}}, now), 2, "затихва звук – не")
        self.assertEqual(sc.decide(None, {"a": {"_seen": now - 25, "transport": "running"}}, now), 1, "прозорецът отдавна мълчи (затворен) – наново")
        self.assertEqual(sc.decide(None, None, now), 2, "не се знае – не")


if __name__ == "__main__":
    unittest.main()
