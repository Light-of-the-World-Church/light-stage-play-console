"""Бързото връщане (tools/rollback.py): пълно копие → обновяване → връщане байт по байт; нищо не се трие."""
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


class RollbackTest(unittest.TestCase):
    def setUp(self):
        self.t = tempfile.mkdtemp(prefix="scenka-rb-")
        self.root, self.data = os.path.join(self.t, "програма"), os.path.join(self.t, "данни")
        self.proj = os.path.join(self.data, "Проекти", "Проба")
        for d in ("app/js", "tools", "tests", "docs", "backups/code"):
            os.makedirs(os.path.join(self.root, d))
        os.makedirs(self.proj)
        shutil.copy2(os.path.join(HERE, "tools", "rollback.py"), os.path.join(self.root, "tools"))
        for f, s in {"server.py": "1", "app/index.html": "стар", "app/js/a.js": "стар код", "ПРОЧЕТИ МЕ.md": "стар"}.items():
            self.w(os.path.join(self.root, f), s)
        self.w(os.path.join(self.data, ".пулт.json"), json.dumps({"current": "Проба"}))
        self.script = os.path.join(self.proj, "сценарий.json")
        self.w(self.script, '{"title": "стар"}')

    def tearDown(self):
        shutil.rmtree(self.t, ignore_errors=True)

    def w(self, p, s):
        with open(p, "w", encoding="utf-8") as f:
            f.write(s)

    def r(self, *p):
        with open(os.path.join(*p), encoding="utf-8") as f:
            return f.read()

    def run_tool(self, *a):
        return subprocess.run([sys.executable, "-I", os.path.join(self.root, "tools", "rollback.py"), *a], capture_output=True, text=True, env=dict(os.environ, SCENKA_DATA=self.data))

    def update(self):
        self.w(os.path.join(self.root, "app/js/a.js"), "нов код")
        self.w(os.path.join(self.root, "app/js/нов.js"), "нов файл")
        self.w(self.script, '{"title": "нов"}')

    def test_all(self):
        self.assertEqual(self.run_tool("status").returncode, 1, "преди обновяване няма какво да се върне")
        self.assertEqual(self.run_tool("save", "екран").returncode, 0)
        self.assertIn("Преди екран", self.run_tool("status").stdout)
        self.update()
        x = self.run_tool("restore", "all")
        self.assertEqual(x.returncode, 0, x.stderr)
        self.assertEqual(self.r(self.root, "app/js/a.js"), "стар код")
        self.assertEqual(self.r(self.script), '{"title": "стар"}')
        self.assertTrue(os.path.isfile(os.path.join(self.root, "app/js/нов.js")), "нищо не се трие")
        kept = [d for d in os.listdir(os.path.join(self.root, "backups/code")) if d.endswith("преди връщане")]
        self.assertEqual(self.r(self.root, "backups/code", kept[0], "app/js/a.js"), "нов код", "новото се пази")
        b = [f for f in os.listdir(os.path.join(self.proj, "Резервни копия")) if f.startswith("show-") and f.endswith("преди-връщане.json")]
        self.assertEqual(self.r(self.proj, "Резервни копия", b[0]), '{"title": "нов"}', "и новият сценарий се пази")

    def test_program_only_and_broken(self):
        self.run_tool("save", "екран")
        self.update()
        self.assertEqual(self.run_tool("restore", "program").returncode, 0)
        self.assertEqual(self.r(self.root, "app/js/a.js"), "стар код")
        self.assertEqual(self.r(self.script), '{"title": "нов"}', "сценарият не се пипа")
        self.update()
        with open(os.path.join(self.root, "backups/връщане.json"), encoding="utf-8") as f:
            st = json.load(f)
        self.w(st["script"], "{ повреден")
        self.assertNotEqual(self.run_tool("restore", "all").returncode, 0)
        self.assertEqual(self.r(self.root, "app/js/a.js"), "нов код", "повредено копие – нищо не е пипнато")


class InstallTest(unittest.TestCase):
    """tools/install.py: проверената версия отива в папката, от която се ползва пултът – и се връща с rollback.py."""

    def setUp(self):
        self.t = tempfile.mkdtemp(prefix="scenka-in-")
        self.live, self.data = os.path.join(self.t, "жив пулт"), os.path.join(self.t, "данни")
        os.makedirs(os.path.join(self.data, "Проекти", "Проба"))
        for n in ("app", "tools", "docs"):
            shutil.copytree(os.path.join(HERE, n), os.path.join(self.live, n), ignore=shutil.ignore_patterns("__pycache__", "bg" if n == "docs" else "-"))
        for f, s in {"server.py": "# стар", "app/js/core.js": "// стар", "CLAUDE.md": "правилата тук", "ПРОЧЕТИ МЕ.md": "старо описание",
                     "docs/само тук.md": "бележки", "app/js/наш.js": "// само тук"}.items():
            self.w(f, s)
        with open(os.path.join(self.data, ".пулт.json"), "w", encoding="utf-8") as f:
            json.dump({"current": "Проба"}, f)
        with open(os.path.join(self.data, "Проекти", "Проба", "сценарий.json"), "w", encoding="utf-8") as f:
            f.write("{}")
        sys.path.insert(0, os.path.join(HERE, "tools"))
        import install
        self.install = install
        self.env = os.environ.get("SCENKA_DATA")
        os.environ["SCENKA_DATA"] = self.data

    def tearDown(self):
        os.environ.pop("SCENKA_DATA")
        if self.env is not None:
            os.environ["SCENKA_DATA"] = self.env
        shutil.rmtree(self.t, ignore_errors=True)

    def w(self, f, s):
        with open(os.path.join(self.live, f), "w", encoding="utf-8") as h:
            h.write(s)

    def r(self, f, root=None):
        with open(os.path.join(root or self.live, f), encoding="utf-8") as h:
            return h.read()

    def go(self, *a, busy=False):
        import contextlib
        import io
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            code = self.install.main([self.live, *a], busy=lambda: busy)
        return code, out.getvalue()

    def test_the_folder_gets_all_that_its_own_tests_read(self):
        self.assertEqual(self.go()[0], 0)
        for f in ("desktop/code/main.js", "app/lang/bg.js", "docs/bg/КАРТА НА КОДА.md", "tests/test_language.py"):
            self.assertEqual(self.r(f), self.r(f, HERE), f)

    def test_the_licence_goes_with_every_copy(self):
        self.assertIn("LICENSE", self.install.files(HERE), "лицензът иска редът с авторите да върви с програмата")
        with open(os.path.join(HERE, "LICENSE"), encoding="utf-8") as f:
            self.assertIn("Light of the World Church, Plovdiv, Bulgaria", f.read())

    def test_check_and_a_running_play_change_nothing(self):
        code, out = self.go("--check")
        self.assertEqual(code, 0)
        self.assertIn("changed  app/js/core.js", out)
        self.assertIn("only there, stays  app/js/наш.js", out)
        self.assertEqual(self.go(busy=True)[0], 3, "сценката върви – отказва")
        self.assertEqual(self.r("app/js/core.js"), "// стар")
        self.assertFalse(os.path.exists(os.path.join(self.live, "backups")))

    def test_puts_the_version_and_it_can_come_back(self):
        self.assertEqual(self.go()[0], 0)
        self.assertEqual(self.r("app/js/core.js"), self.r("app/js/core.js", HERE))
        self.assertEqual(self.r("server.py"), self.r("server.py", HERE))
        self.assertEqual(self.r("CLAUDE.md"), "правилата тук", "правилата на компютъра остават")
        self.assertEqual(self.r("docs/само тук.md") + self.r("app/js/наш.js"), "бележки// само тук", "нищо не се трие")
        self.assertEqual(self.r("ПРОЧЕТИ МЕ.md"), self.r("docs/bg/ПРОЧЕТИ МЕ.md", HERE), "старото място на описанието също е обновено")
        self.assertIn("0 files to copy", self.go()[1], "втори път – няма какво")
        x = subprocess.run([sys.executable, "-I", os.path.join(self.live, "tools", "rollback.py"), "restore", "program"], capture_output=True, text=True)
        self.assertEqual(x.returncode, 0, x.stderr)
        self.assertEqual(self.r("app/js/core.js") + self.r("server.py"), "// стар# стар")

    def test_other_folders_are_refused(self):
        self.assertEqual(self.install.main([self.t], busy=lambda: False), 2)
        self.assertEqual(self.install.main([HERE], busy=lambda: False), 2)

    def test_knows_whether_a_play_runs(self):
        import socket
        with socket.socket() as s:                       # свободен порт: няма пулт
            s.bind(("127.0.0.1", 0))
            free = s.getsockname()[1]
        self.assertFalse(self.install.play_is_running("http://127.0.0.1:%d/" % free))
        import threading
        import time
        from http.server import BaseHTTPRequestHandler, HTTPServer
        st = {}

        class H(BaseHTTPRequestHandler):
            def do_GET(self):
                b = json.dumps(st).encode()
                self.send_response(200)
                self.send_header("Content-Length", str(len(b)))
                self.end_headers()
                self.wfile.write(b)

            def log_message(self, *a):
                pass
        srv = HTTPServer(("127.0.0.1", 0), H)
        threading.Thread(target=srv.serve_forever, daemon=True).start()
        base = "http://127.0.0.1:%d/" % srv.server_address[1]
        try:
            self.assertFalse(self.install.play_is_running(base), "отворен, но нищо не свири")
            st["a"] = {"_seen": time.time(), "transport": "running"}
            self.assertTrue(self.install.play_is_running(base))
        finally:
            srv.shutdown()
            srv.server_close()


if __name__ == "__main__":
    unittest.main()
