"""Тестове на сървъра (server.py) – пускат се с tools/run_tests.sh.

Работят върху временна папка с проекти: истинските проекти в ~/Documents/Пулт за сценки
не се пипат, Finder не се отваря, а ProPresenter не получава нищо.
"""
import http.client
import io
import json
import os
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import wave
import zipfile
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import quote

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import server  # noqa: E402

os.environ["SCENKA_LANG"] = "bg"   # съобщенията тук се проверяват на български; английският – в LanguageTest

OPENED = []   # какво „отвори във Finder“ сървърът (подменено – нищо не се отваря наистина)
server.open_in_finder = lambda path, reveal=False: OPENED.append((path, reveal))


def make_project(name, show=None, files=()):
    d = os.path.join(server.PROJECTS, name)
    server.skeleton(d)
    server.write_json(os.path.join(d, server.SHOW_FILE), show or {"title": name, "settings": {}, "cues": []})
    for rel, data in files:
        p = os.path.join(d, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as f:
            f.write(data)
    return d


class Base(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.mkdtemp(prefix="scenka-test-")
        server.configure(os.path.join(cls.tmp, "data"), legacy_dir=os.path.join(cls.tmp, "няма"))
        server.PP_OFF = True
        server.Handler.log_message = lambda *a: None      # без шум в изхода
        cls.srv = server.make_server(0)
        cls.port = cls.srv.server_address[1]
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        cls.srv.shutdown()
        cls.srv.server_close()
        shutil.rmtree(cls.tmp, ignore_errors=True)

    def req(self, method, path, body=None, headers=None):
        c = http.client.HTTPConnection("127.0.0.1", self.port, timeout=10)
        if isinstance(body, (dict, list)):
            body = json.dumps(body).encode("utf-8")
            headers = dict(headers or {}, **{"Content-Type": "application/json"})
        c.request(method, path, body=body, headers=headers or {})
        r = c.getresponse()
        data = r.read()
        c.close()
        return r, data

    def jreq(self, method, path, body=None, headers=None):
        r, data = self.req(method, path, body, headers)
        return r, (json.loads(data) if data else None)


class ManyWindowsTest(unittest.TestCase):
    """Два прозореца, отворени заедно, искат наведнъж десетки файлове – нито една връзка не се губи, докато сървърът е зает."""

    def test_many_connections_wait_for_their_turn(self):
        import socket
        srv = server.make_server(0)                      # още не приема – като сървър, зает за миг
        socks = []
        try:
            for _ in range(60):
                s = socket.create_connection(("127.0.0.1", srv.server_address[1]), timeout=1)
                socks.append(s)
        except OSError as e:
            self.fail("връзка %d е отказана: %s" % (len(socks) + 1, e))
        finally:
            for s in socks:
                s.close()
            srv.server_close()


class ServerTest(Base):
    """Сценарий, файлове, Range, качване, статус, ProPresenter – върху отворения проект „Тест“."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.proj = make_project("Тест", files=[(os.path.join("Аудио", "Музика", "тест.mp3"), bytes(range(100))),
                                               (os.path.join("Аудио", "бележка.txt"), "не е аудио".encode())])
        cls.SHOW = os.path.join(cls.proj, server.SHOW_FILE)
        cls.MEDIA = os.path.join(cls.proj, "Аудио")
        server.set_current("Тест")

    # ---------- звук на видео ----------
    def test_video_sound_is_extracted_once(self):
        import subprocess, urllib.parse, wave
        d = tempfile.mkdtemp(prefix="scenka-pp-", dir=self.tmp)
        w = wave.open(os.path.join(d, "з.wav"), "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(44100); w.writeframes(b"\x00\x10" * 44100); w.close()
        subprocess.run(["afconvert", "-f", "mp4f", "-d", "aac", os.path.join(d, "з.wav"), os.path.join(d, "Начало 1.mp4")], check=True)
        with open(os.path.join(d, "Тихо.mov"), "wb") as f:
            f.write(b"no sound here")
        os.environ["SCENKA_PP_ASSETS"] = d
        try:
            before = sorted(os.listdir(d))
            for n, want in (("Начало 1", True), ("Тихо", False), ("Няма такова", None), ("../Начало 1", None), ("", None)):
                self.assertIs(self.jreq("GET", "/api/video-sound?name=" + urllib.parse.quote(n))[1]["sound"], want, n)
            r, data = self.req("POST", "/api/video-sound", {"name": "Начало 1"})[:2]
            out = json.loads(data) if isinstance(data, (bytes, str)) else data
            self.assertEqual(out["path"], "Видеа/Начало 1.m4a")
            f = os.path.join(self.MEDIA, "Видеа", "Начало 1.m4a")
            t = os.path.getmtime(f); self.assertGreater(os.path.getsize(f), 500)
            self.req("POST", "/api/video-sound", {"name": "Начало 1.mp4"}); self.assertEqual(os.path.getmtime(f), t, "готовият файл не се прави пак")
            for bad, say in (("Тихо", "няма звук"), ("Няма такова", "не намирам"), ("../Начало 1", "не намирам"), ("", "не намирам")):
                r, data = self.req("POST", "/api/video-sound", {"name": bad})[:2]
                self.assertIn(say, data.decode("utf-8") if isinstance(data, bytes) else json.dumps(data, ensure_ascii=False))
            self.assertEqual(sorted(os.listdir(d)), before, "папката на ProPresenter не се пипа")
            self.assertEqual(sorted(os.listdir(os.path.dirname(f))), ["Начало 1.m4a"], "без остатъци")
        finally:
            del os.environ["SCENKA_PP_ASSETS"]

    # ---------- сценарий ----------
    def test_01_show_of_current_project(self):
        r, data = self.req("GET", "/api/show")
        self.assertEqual(r.status, 200)
        self.assertEqual(json.loads(data)["cues"], [])
        self.assertEqual(r.getheader("X-Project"), quote("Тест"))
        self.assertTrue(r.getheader("X-Rev"))

    def test_02_save_validates_and_backs_up(self):
        r, _ = self.req("PUT", "/api/show", b"{not json")
        self.assertEqual(r.status, 400)
        r, _ = self.req("PUT", "/api/show", {"title": "x"})          # няма cues
        self.assertEqual(r.status, 400)
        show = {"title": "Тест", "settings": {}, "cues": [{"id": "a", "name": "Стъпка", "items": []}]}
        r, data = self.req("PUT", "/api/show", show)
        self.assertEqual(r.status, 200)
        self.assertTrue(json.loads(data)["ok"])
        with open(self.SHOW, encoding="utf-8") as f:
            self.assertEqual(json.load(f), show)
        show["title"] = "Тест 2"
        self.req("PUT", "/api/show", show)
        r, data = self.req("GET", "/api/backups")
        names = json.loads(data)
        self.assertTrue(names, "има резервно копие")
        self.assertTrue(os.path.isfile(os.path.join(self.proj, "Резервни копия", names[0])), "в папката на проекта")
        r, data = self.req("GET", "/api/backup/" + names[0])
        self.assertEqual(json.loads(data)["title"], "Тест")
        r, data = self.req("GET", "/api/show")
        self.assertEqual(json.loads(data)["title"], "Тест 2")
        self.assertFalse(os.path.exists(self.SHOW + ".tmp"))

    def test_02b_conflict_when_changed_elsewhere(self):
        r, _ = self.req("GET", "/api/show")
        rev = r.getheader("X-Rev")
        show = {"title": "Тест", "settings": {}, "cues": [{"id": "мое", "items": []}]}
        r, j = self.jreq("PUT", "/api/show", show, {"X-Rev": rev})
        self.assertEqual(r.status, 200)
        new_rev = j["rev"]
        self.assertNotEqual(new_rev, rev)
        # някой друг (друг прозорец или ръчно) променя файла
        server.write_json(self.SHOW, {"title": "Тест", "settings": {}, "cues": [{"id": "чуждо", "items": []}]})
        r, j = self.jreq("PUT", "/api/show", show, {"X-Rev": new_rev})
        self.assertEqual(r.status, 409, "не презаписва чуждата промяна")
        self.assertTrue(j["conflict"])
        self.assertEqual(server.read_json(self.SHOW)["cues"][0]["id"], "чуждо")
        r, j = self.jreq("PUT", "/api/show", show, {"X-Rev": new_rev, "X-Force": "1"})
        self.assertEqual(r.status, 200, "с „запиши моята версия“ минава")
        self.assertEqual(server.read_json(self.SHOW)["cues"][0]["id"], "мое")
        r, _ = self.jreq("PUT", "/api/show", show)
        self.assertEqual(r.status, 200, "стар прозорец без X-Rev пак записва")

    # ---------- файлове ----------
    def test_03_media_list_only_audio(self):
        r, data = self.req("GET", "/api/media")
        paths = [m["path"] for m in json.loads(data)]
        self.assertIn("Музика/тест.mp3", paths)
        self.assertNotIn("бележка.txt", paths)

    def test_04_media_range(self):
        url = "/media/" + quote("Музика") + "/" + quote("тест.mp3")
        r, data = self.req("GET", url)
        self.assertEqual(r.status, 200)
        self.assertEqual(data, bytes(range(100)))
        r, data = self.req("GET", url, headers={"Range": "bytes=10-19"})
        self.assertEqual(r.status, 206)
        self.assertEqual(data, bytes(range(10, 20)))
        self.assertEqual(r.getheader("Content-Range"), "bytes 10-19/100")
        r, data = self.req("GET", url, headers={"Range": "bytes=-5"})
        self.assertEqual(data, bytes(range(95, 100)))
        r, _ = self.req("GET", url, headers={"Range": "bytes=500-"})
        self.assertEqual(r.status, 416)

    def test_05_no_path_escape(self):
        r, _ = self.req("GET", "/media/../../server.py")
        self.assertEqual(r.status, 404)
        r, _ = self.req("GET", "/media/%2e%2e/%2e%2e/" + quote(server.SHOW_FILE))
        self.assertEqual(r.status, 404)
        r, _ = self.req("PUT", "/api/upload/%2e%2e/evil.mp3", b"x")
        self.assertEqual(r.status, 400)
        self.assertIsNone(server.safe_join(self.MEDIA, "../x"))
        self.assertTrue(server.safe_join(self.MEDIA, "a/b.mp3").startswith(os.path.realpath(self.MEDIA)))
        r, _ = self.req("GET", "/api/show?p=" + quote("../Тест"))
        self.assertIn(r.status, (200, 404))
        self.assertIsNone(server.project_dir(".."))
        self.assertIsNone(server.project_dir(""))

    def test_06_upload_goes_into_project(self):
        r, _ = self.req("PUT", "/api/upload/" + quote("Гласове") + "/x.txt", b"abc")
        self.assertEqual(r.status, 400, "само аудио")
        r, data = self.req("PUT", "/api/upload/" + quote("Гласове") + "/" + quote("нов глас.mp3"), b"abcdef")
        self.assertEqual(r.status, 200)
        self.assertEqual(json.loads(data)["path"], "Гласове/нов глас.mp3")
        with open(os.path.join(self.MEDIA, "Гласове", "нов глас.mp3"), "rb") as f:
            self.assertEqual(f.read(), b"abcdef")

    def test_06b_upload_never_overwrites_and_never_doubles(self):
        def put(folder, name, data):
            r, d = self.req("PUT", "/api/upload/" + quote(folder) + "/" + quote(name), data)
            j = json.loads(d)
            return j.get("path"), j.get("how")
        def names():
            return sorted(os.path.relpath(os.path.join(d, n), self.MEDIA) for d, _, ns in os.walk(self.MEDIA) for n in ns)
        self.assertEqual(put("Музика", "проба.wav", b"A" * 70000), ("Музика/проба.wav", "new"))
        before = names()
        self.assertEqual(put("Гласове", "друго име.wav", b"A" * 70000), ("Музика/проба.wav", "same"), "същият файл не се удвоява")
        self.assertEqual(names(), before)
        self.assertEqual(put("Музика", "проба.wav", b"B" * 70000), ("Музика/проба 2.wav", "renamed"), "друг файл със същото име")
        self.assertEqual(put("Музика", "проба.wav", b"C"), ("Музика/проба 3.wav", "renamed"))
        with open(os.path.join(self.MEDIA, "Музика", "проба.wav"), "rb") as f:
            self.assertEqual(f.read(), b"A" * 70000, "старият не е пипнат")
        self.assertFalse([n for n in names() if ".качване" in n], "без временни файлове")
        self.assertGreater(json.loads(self.req("GET", "/api/disk")[1])["free"], 0)

    def test_06c_broken_upload_leaves_nothing(self):
        s = socket.create_connection(("127.0.0.1", self.port), timeout=5)
        s.sendall(("PUT /api/upload/" + quote("Музика") + "/" + quote("половин.wav") + " HTTP/1.1\r\nHost: 127.0.0.1:%d\r\nContent-Length: 1000\r\n\r\n" % self.port).encode() + b"x" * 10)
        s.shutdown(socket.SHUT_WR)
        self.assertIn(b"400", s.recv(200))
        s.close()
        self.assertFalse([n for n in os.listdir(os.path.join(self.MEDIA, "Музика")) if "половин" in n or ".качване" in n])

    # ---------- диагностика ----------
    def test_07_status(self):
        server.STATUS["стар"] = {"id": "стар", "_seen": time.time() - 999}
        r, _ = self.req("PUT", "/api/status", {"id": "abc", "cue": 3})
        self.assertEqual(r.status, 204)
        r, data = self.req("GET", "/api/status")
        st = json.loads(data)
        self.assertEqual(st["abc"]["cue"], 3)
        self.assertNotIn("стар", st, "старите се чистят")

    # ---------- ProPresenter ----------
    def test_08_pp_off_in_tests(self):
        r, data = self.req("GET", "/pp/version")
        self.assertEqual(r.status, 503)

    def test_09_pp_unreachable(self):
        server.PP_OFF = False
        try:
            server.write_prefs({"pp": {"host": "127.0.0.1", "port": 9}})   # адресът е на програмата
            r, data = self.req("GET", "/pp/version")
            self.assertEqual(r.status, 502)
            self.assertIn("ProPresenter", json.loads(data)["error"])
            self.assertIn("127.0.0.1:9", json.loads(data)["error"], "ползва адреса от настройките на програмата")
        finally:
            server.PP_OFF = True

    # ---------- приложението ----------
    def test_10_serves_app_and_tests(self):
        r, data = self.req("GET", "/")
        self.assertEqual(r.status, 200)
        self.assertIn(b"btnGo", data)
        for js in ["core", "state", "audio", "transport", "propresenter", "prompter-sync",
                   "ui-list", "ui-live", "ui-timeline", "ui-inspector", "ui-dialogs", "main"]:
            self.assertIn(("js/%s.js" % js).encode(), data, "index.html зарежда " + js)
            r, _ = self.req("GET", "/js/%s.js" % js)
            self.assertEqual(r.status, 200, js)
        r, _ = self.req("GET", "/tests/app_tests.js")
        self.assertEqual(r.status, 200)
        r, _ = self.req("GET", "/prompter.html")
        self.assertEqual(r.status, 200)


class VersionTest(Base):
    """Стар ли е сървърът (програмата е обновена) и папката на програмата."""

    def test_01_version_and_program_folder(self):
        r, j = self.jreq("GET", "/api/version")
        self.assertTrue(j["fresh"], "току-що пуснат – от сегашния код")
        self.assertEqual(j["folder"], server.ROOT)
        for k in ("start", "stop"):
            self.assertTrue(os.path.exists(os.path.join(server.ROOT, j[k])), j[k])
        old = server.CODE_AT_START
        server.CODE_AT_START = "друг"
        try:
            r, j = self.jreq("GET", "/api/version")
            self.assertFalse(j["fresh"], "server.py на диска е друг – сървърът е стар")
        finally:
            server.CODE_AT_START = old
        OPENED.clear()
        r, j = self.jreq("POST", "/api/reveal-app", {})
        self.assertEqual(r.status, 200)
        self.assertEqual(OPENED, [(os.path.join(server.ROOT, "Старт сценка.command"), True)], "Finder – с файла за пускане")


class ProjectsTest(Base):
    """Проектите: списък, нов, копие, преименуване, отваряне, ?p=, архив, внасяне, версии."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        hall = {"master": 0.9, "layerVol": {"L-music": 0.7}, "sinkName": "Studio 24c",
                "pp": {"enabled": True, "host": "10.0.0.5", "port": 50001, "stage": True}}
        layers = [{"id": "L-music", "kind": "audio", "name": "Музика", "color": "#7b96b8", "carry": True},
                  {"id": "L-wall", "kind": "screen", "name": "LED Стена", "color": "#74a89b", "carry": True}]
        make_project("Рождество", {"title": "Рождество", "settings": hall, "layers": layers,
                                   "cues": [{"id": "c1", "name": "Начало", "items": []}]},
                     files=[(os.path.join("Аудио", "Музика", "фон.mp3"), b"MUSIC"),
                            (os.path.join("Екран", "звезда.png"), b"PNG"),
                            (os.path.join("Резервни копия", "show-20261201-100000.json"), b"{}")])
        server.set_current("Рождество")

    def test_01_list_and_current(self):
        r, j = self.jreq("GET", "/api/projects")
        self.assertEqual(j["current"], "Рождество")
        p = next(x for x in j["projects"] if x["name"] == "Рождество")
        self.assertEqual(p["cues"], 1)
        self.assertEqual(p["audioFiles"], 1)
        self.assertEqual(p["audioBytes"], 5)
        self.assertIn("Аудио", j["folders"])

    def test_02_new_empty_project_gets_layers_only(self):
        r, j = self.jreq("POST", "/api/projects/new", {"name": "Великден 2027"})
        self.assertEqual(r.status, 200, j)
        d = os.path.join(server.PROJECTS, "Великден 2027")
        show = server.read_json(os.path.join(d, server.SHOW_FILE))
        self.assertEqual(show["cues"], [], "празен")
        self.assertEqual(show["title"], "Великден 2027")
        s = show["settings"]
        for k in ("sinkName", "master", "layerVol", "duck"):
            self.assertNotIn(k, s, k + ": изходът и Общо са на програмата, а настройките на проекта почват отначало")
        self.assertFalse(s.get("pp", {}).get("enabled"), "командите към стената са изключени в новия")
        self.assertNotIn("host", s.get("pp", {}), "адресът на ProPresenter е на програмата")
        self.assertEqual([l["name"] for l in show["layers"]], ["Музика", "LED Стена"], "слоевете (имена, цветове) се пренасят")
        for sub in ["Аудио/Музика", "Аудио/Гласове", "Аудио/Песни", "Аудио/Деца (бекъп)", "Екран", "Документи", "Резервни копия"]:
            self.assertTrue(os.path.isdir(os.path.join(d, sub)), sub)
        r, j = self.jreq("POST", "/api/projects/new", {"name": "Великден 2027"})
        self.assertEqual(r.status, 409, "същото име → отказ")
        r, j = self.jreq("POST", "/api/projects/new", {"name": "  "})
        self.assertEqual(r.status, 400)
        r, j = self.jreq("GET", "/api/projects")
        self.assertEqual(j["current"], "Рождество", "новият не се отваря сам")

    def test_03_copy_project(self):
        r, j = self.jreq("POST", "/api/projects/new", {"name": "Рождество 2027", "copyFrom": "Рождество"})
        self.assertEqual(r.status, 200, j)
        d = os.path.join(server.PROJECTS, "Рождество 2027")
        self.assertEqual(server.read_json(os.path.join(d, server.SHOW_FILE))["cues"][0]["id"], "c1")
        self.assertEqual(server.read_json(os.path.join(d, server.SHOW_FILE))["title"], "Рождество 2027")
        with open(os.path.join(d, "Аудио", "Музика", "фон.mp3"), "rb") as f:
            self.assertEqual(f.read(), b"MUSIC", "звукът е копиран")
        self.assertTrue(os.path.isfile(os.path.join(d, "Екран", "звезда.png")), "картините също")
        self.assertEqual(os.listdir(os.path.join(d, "Резервни копия")), [], "историята не се копира")
        r, j = self.jreq("POST", "/api/projects/new", {"name": "X", "copyFrom": "Няма такъв"})
        self.assertEqual(r.status, 404)

    def test_04_each_window_works_with_its_own_project(self):
        make_project("Друг", files=[(os.path.join("Аудио", "Гласове", "друг.mp3"), b"OTHER")])
        q = "?p=" + quote("Друг")
        r, data = self.req("GET", "/api/show" + q)
        self.assertEqual(r.getheader("X-Project"), quote("Друг"))
        r, j = self.jreq("GET", "/api/media" + q)
        self.assertEqual([m["path"] for m in j], ["Гласове/друг.mp3"])
        r, data = self.req("GET", "/media/" + quote("Гласове/друг.mp3") + q)
        self.assertEqual(data, b"OTHER")
        r, _ = self.req("GET", "/media/" + quote("Гласове/друг.mp3"))
        self.assertEqual(r.status, 404, "отвореният проект няма такъв файл")
        self.req("PUT", "/api/upload/" + quote("Музика/нов.mp3") + q, b"NEW")
        self.assertTrue(os.path.isfile(os.path.join(server.PROJECTS, "Друг", "Аудио", "Музика", "нов.mp3")))
        r, j = self.jreq("PUT", "/api/show" + q, {"title": "Друг", "settings": {}, "cues": [{"id": "d", "items": []}]})
        self.assertEqual(r.status, 200)
        self.assertEqual(server.read_json(os.path.join(server.PROJECTS, "Рождество", server.SHOW_FILE))["cues"][0]["id"], "c1",
                         "отвореният проект не е пипнат")
        r, j = self.jreq("PUT", "/api/show?p=" + quote("Изчезнал"), {"cues": []})
        self.assertEqual(r.status, 404, "проект, който го няма → грешка, не запис другаде")
        self.assertFalse(os.path.exists(os.path.join(server.PROJECTS, "Изчезнал")))

    def test_05_open_switches_and_remembers(self):
        make_project("Отваряне")
        r, j = self.jreq("POST", "/api/projects/open", {"name": "Отваряне"})
        self.assertEqual(r.status, 200)
        self.assertEqual(server.read_json(server.STATE_FILE)["current"], "Отваряне", "помни се след рестарт")
        server._current = None
        self.assertEqual(server.current_project_name(), "Отваряне")
        r, j = self.jreq("POST", "/api/projects/open", {"name": "Няма го"})
        self.assertEqual(r.status, 404)
        self.jreq("POST", "/api/projects/open", {"name": "Рождество"})

    def test_06_rename(self):
        make_project("Старо име")
        self.jreq("POST", "/api/projects/open", {"name": "Старо име"})
        r, j = self.jreq("POST", "/api/projects/rename", {"name": "Старо име", "to": "Ново/име: 2027"})
        self.assertEqual(r.status, 200, j)
        self.assertEqual(j["name"], "Ново име 2027", "без / и :")
        d = os.path.join(server.PROJECTS, "Ново име 2027")
        self.assertEqual(server.read_json(os.path.join(d, server.SHOW_FILE))["title"], "Ново име 2027")
        self.assertEqual(server.current_project_name(), "Ново име 2027", "отвореният следва новото име")
        r, j = self.jreq("POST", "/api/projects/rename", {"name": "Ново име 2027", "to": "Рождество"})
        self.assertEqual(r.status, 409, "заето име")
        self.jreq("POST", "/api/projects/open", {"name": "Рождество"})

    def test_07_reveal(self):
        OPENED.clear()
        self.jreq("POST", "/api/projects/reveal", {"name": "Рождество", "sub": "Екран"})
        self.assertEqual(OPENED[-1][0], os.path.join(server.PROJECTS, "Рождество", "Екран"))
        self.jreq("POST", "/api/projects/reveal", {"name": "Рождество", "sub": "../../"})
        self.assertEqual(OPENED[-1][0], os.path.join(server.PROJECTS, "Рождество"), "само позволените папки")
        self.jreq("POST", "/api/projects/reveal", {})
        self.assertEqual(OPENED[-1][0], server.PROJECTS)
        self.jreq("POST", "/api/reveal")
        self.assertTrue(OPENED[-1][0].endswith(os.path.join("Рождество", "Аудио")))

    def test_08_archive_and_import(self):
        OPENED.clear()
        r, j = self.jreq("POST", "/api/projects/archive", {"name": "Рождество"})
        self.assertEqual(r.status, 200, j)
        self.assertTrue(j["file"].startswith(server.ARCHIVES) and j["file"].endswith(".zip"))
        self.assertEqual(OPENED[-1], (j["file"], True), "показва архива във Finder")
        with zipfile.ZipFile(j["file"]) as z:
            names = z.namelist()
        self.assertIn("Рождество/" + server.SHOW_FILE, names)
        self.assertIn("Рождество/Аудио/Музика/фон.mp3", names)
        self.assertIn("Рождество/Документи/", names, "празните папки също")
        with open(j["file"], "rb") as f:
            data = f.read()
        r, j2 = self.jreq("PUT", "/api/projects/import?name=" + quote("Рождество.zip"), data)
        self.assertEqual(r.status, 200, j2)
        self.assertEqual(j2["name"], "Рождество (2)", "не презаписва съществуващия")
        d = os.path.join(server.PROJECTS, "Рождество (2)")
        with open(os.path.join(d, "Аудио", "Музика", "фон.mp3"), "rb") as f:
            self.assertEqual(f.read(), b"MUSIC")
        self.assertEqual(server.read_json(os.path.join(d, server.SHOW_FILE))["title"], "Рождество (2)")

    def test_09_import_rejects_bad_archives(self):
        r, j = self.jreq("PUT", "/api/projects/import?name=x.zip", b"not a zip")
        self.assertEqual(r.status, 400)
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("Нещо/бележка.txt", "x")
        r, j = self.jreq("PUT", "/api/projects/import?name=x.zip", buf.getvalue())
        self.assertEqual(r.status, 400, "няма сценарий")
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("Зъл/" + server.SHOW_FILE, json.dumps({"cues": []}))
            z.writestr("Зъл/../../../избягал.txt", "x")
        r, j = self.jreq("PUT", "/api/projects/import?name=x.zip", buf.getvalue())
        self.assertEqual(r.status, 400, "опасен път")
        self.assertFalse(os.path.exists(os.path.join(server.DATA, "избягал.txt")))
        self.assertFalse(any(n.startswith(".внасяне") for n in os.listdir(server.PROJECTS)), "без остатъци")

    def test_10_versions_are_kept(self):
        d = os.path.join(server.PROJECTS, "Рождество")
        old = server.KEEP_BACKUPS
        server.KEEP_BACKUPS = 2
        try:
            r, j = self.jreq("POST", "/api/backups/snapshot?p=" + quote("Рождество"), {"label": "преди репетицията"})
            self.assertEqual(r.status, 200)
            self.assertIn("преди репетицията", j["name"])
            for i in range(3):
                with open(os.path.join(d, "Резервни копия", "show-2026010%d-100000.json" % i), "w") as f:
                    f.write("{}")
            server.backup_show(d)
            names = os.listdir(os.path.join(d, "Резервни копия"))
            self.assertIn(j["name"], names, "ръчната версия не се трие")
            self.assertEqual(len([n for n in names if server.BACKUP_AUTO.match(n)]), 2, "автоматичните – само последните")
        finally:
            server.KEEP_BACKUPS = old



class PrefsTest(Base):
    """Настройките на програмата (този компютър и залата) – отделно от проектите."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        make_project("Старо", {"title": "Старо", "cues": [], "settings": {
            "master": 0.8, "sinkName": "Studio 24c", "duck": 0.2, "follow": True,
            "pp": {"enabled": True, "host": "10.0.0.5", "port": 50001, "pres": "P"}}})
        server.set_current("Старо")

    def test_01_moved_from_the_open_project_once(self):
        self.assertFalse(os.path.exists(server.PREFS_FILE))
        r, j = self.jreq("GET", "/api/prefs")
        self.assertEqual(j, {"sinkName": "Studio 24c", "master": 0.8, "lang": "bg", "colors": "", "pp": {"host": "10.0.0.5", "port": 50001}},
                         "само изходът, Общо и адресът; приглушаването и презентацията остават в проекта")
        self.assertTrue(os.path.exists(server.PREFS_FILE))
        self.assertEqual(os.path.basename(server.PREFS_FILE), "Настройки на програмата.json")
        make_project("Друго", {"title": "Друго", "cues": [], "settings": {"sinkName": "Друг изход"}})
        server.set_current("Друго")
        try:
            r, j = self.jreq("GET", "/api/prefs")
            self.assertEqual(j["sinkName"], "Studio 24c", "вече са на програмата – друг проект не ги сменя")
        finally:
            server.set_current("Старо")

    def test_01b_the_page_gets_its_language_before_it_is_drawn(self):
        """/lang.js: езикът от настройките; SCENKA_LANG надделява, но само с познат език."""
        env = os.environ.pop("SCENKA_LANG", None)
        get = lambda: self.req("GET", "/lang.js")[1].decode().strip()      # noqa: E731
        try:
            self.assertEqual(get(), 'window.PULT_LANG = "bg";')
            os.environ["SCENKA_LANG"] = "en"
            self.assertEqual(get(), 'window.PULT_LANG = "en";')
            os.environ["SCENKA_LANG"] = "xx"
            self.assertEqual(get(), 'window.PULT_LANG = "bg";')
        finally:
            os.environ.pop("SCENKA_LANG", None)
            if env is not None:
                os.environ["SCENKA_LANG"] = env

    def test_02_save_keeps_only_known_values(self):
        r, j = self.jreq("PUT", "/api/prefs", {"sinkName": " X ", "master": 9, "duck": 0.1,
                                               "pp": {"host": " 10.0.0.9 ", "port": "50002", "pres": "не"}})
        self.assertEqual(r.status, 200, j)
        want = {"sinkName": "X", "master": 1.5, "lang": "bg", "colors": "", "pp": {"host": "10.0.0.9", "port": 50002}}
        self.assertEqual(server.read_json(server.PREFS_FILE), want, "без чужди ключове; Общо – до 1,5")
        r, j = self.jreq("GET", "/api/prefs")
        self.assertEqual(j, want)
        self.jreq("PUT", "/api/prefs", {"sinkName": "X", "colors": "air"})
        self.assertEqual(self.jreq("GET", "/api/prefs")[1]["colors"], "air", "обърнатите цветове се пазят")
        self.jreq("PUT", "/api/prefs", {"sinkName": "X"})
        self.assertEqual(self.jreq("GET", "/api/prefs")[1]["colors"], "air", "стар прозорец, който не ги знае, не ги връща")
        self.jreq("PUT", "/api/prefs", {"sinkName": "X", "colors": "lilac"})
        self.assertEqual(self.jreq("GET", "/api/prefs")[1]["colors"], "", "непознато – основните")
        r, j = self.jreq("PUT", "/api/prefs", {"master": "силно", "pp": {"host": "", "port": 0}})
        self.assertEqual(j["prefs"], {"sinkName": "", "master": 1, "lang": "bg", "colors": "", "pp": {"host": "127.0.0.1", "port": 43567}}, "грешно → по подразбиране")

    def test_03_show_request_moves_them_first(self):
        os.remove(server.PREFS_FILE)
        r, _ = self.req("GET", "/api/show")
        self.assertEqual(r.status, 200)
        self.assertEqual(server.read_json(server.PREFS_FILE)["sinkName"], "Studio 24c",
                         "още преди пултът да запише проекта без тях")

class HomeFolderTest(unittest.TestCase):
    """Проектите от старото име на програмата се намират винаги; само на нов компютър папката е с английското."""

    def where(self, make=None, locked=False):
        home = tempfile.mkdtemp(prefix="scenka-дом-")
        docs = os.path.join(home, "Documents")
        self.addCleanup(shutil.rmtree, home, True)
        self.addCleanup(lambda: os.path.isdir(docs) and os.chmod(docs, 0o700))
        os.makedirs(os.path.join(docs, make) if make else docs)
        if locked:
            os.chmod(docs, 0)
        env = {k: v for k, v in os.environ.items() if k != "SCENKA_DATA"}
        code = "import sys; sys.path.insert(0, sys.argv[1]); import server; print(server.DATA)"
        out = subprocess.run([sys.executable, "-B", "-c", code, os.path.dirname(HERE)], env=dict(env, HOME=home), capture_output=True, text=True, encoding="utf-8")
        return os.path.basename(out.stdout.strip()) or out.stderr

    def test_the_old_folder_is_used_where_it_is(self):
        self.assertEqual(self.where("Пулт за сценки"), "Пулт за сценки")

    def test_a_new_computer_gets_the_english_name(self):
        self.assertEqual(self.where(), "Stage Play Console")

    def test_no_permission_never_opens_an_empty_console(self):
        self.assertEqual(self.where("Пулт за сценки", locked=True), "Пулт за сценки")


class MigrationTest(unittest.TestCase):
    """Еднократното пренасяне от стария вид (show.json, media/ … в папката на програмата)."""

    def test_legacy_files_become_a_project(self):
        tmp = tempfile.mkdtemp(prefix="scenka-migr-")
        try:
            legacy = os.path.join(tmp, "програма")
            for rel, data in [("show.json", json.dumps({"title": "Рождествена сценка 2026", "cues": [{"id": "x"}]})),
                              ("media/Музика/фон.mp3", "M"), ("backups/show-20261218-210348.json", "{}"),
                              ("екран/2 за ProPresenter/01.png", "P"), ("сценарий/текст.docx", "D")]:
                p = os.path.join(legacy, rel)
                os.makedirs(os.path.dirname(p), exist_ok=True)
                with open(p, "w", encoding="utf-8") as f:
                    f.write(data)
            server.configure(os.path.join(tmp, "data"), legacy_dir=legacy)
            name = server.current_project_name()
            self.assertEqual(name, "Рождествена сценка 2026")
            d = os.path.join(server.PROJECTS, name)
            self.assertEqual(server.read_json(os.path.join(d, server.SHOW_FILE))["cues"], [{"id": "x"}])
            for rel in ["Аудио/Музика/фон.mp3", "Резервни копия/show-20261218-210348.json",
                        "Екран/2 за ProPresenter/01.png", "Документи/текст.docx", "Аудио/Гласове"]:
                self.assertTrue(os.path.exists(os.path.join(d, rel)), rel)
            self.assertTrue(os.path.isfile(os.path.join(legacy, "show.json")), "старите файлове остават")
            self.assertTrue(os.path.isfile(os.path.join(legacy, "media", "Музика", "фон.mp3")))
            server._current = None
            self.assertEqual(server.current_project_name(), name, "втори път не пренася отново")
            self.assertEqual(len(server.list_projects()), 1)
        finally:
            shutil.rmtree(tmp, ignore_errors=True)

    def test_no_legacy_gives_empty_project(self):
        tmp = tempfile.mkdtemp(prefix="scenka-migr-")
        try:
            server.configure(os.path.join(tmp, "data"), legacy_dir=os.path.join(tmp, "няма"))
            name = server.current_project_name()
            self.assertEqual(name, "Нова сценка")
            self.assertEqual(server.read_json(os.path.join(server.PROJECTS, name, server.SHOW_FILE))["cues"], [])
        finally:
            shutil.rmtree(tmp, ignore_errors=True)


class OwnScreenTest(Base):
    """Собственият екран: картините и видеата от „Екран“ на проекта."""
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.dir = os.path.join(server.PROJECTS, server.current_project_name(), "Екран")
        os.makedirs(os.path.join(cls.dir, "Нови", ".кеш"), exist_ok=True)
        for n in ("Б.PNG", "а 100%.mp4", "бележки.txt", ".скрит.png", "Нови/в.jpg", "Нови/.кеш/г.jpg"):
            with open(os.path.join(cls.dir, n), "wb") as f:
                f.write(n.encode() * 10)

    def test_1_only_pictures_and_videos_are_listed_and_served(self):
        r, l = self.jreq("GET", "/api/screen-files")
        self.assertEqual([(x["path"], x["type"]) for x in l], [("а 100%.mp4", "video"), ("Б.PNG", "image"), ("Нови/в.jpg", "image")])
        self.assertTrue(all(x["size"] > 0 and x["mtime"] > 0 for x in l))
        r, d = self.req("GET", "/screen/" + quote("а 100%.mp4") + "?v=1", headers={"Range": "bytes=2-5"})
        self.assertEqual((r.status, r.getheader("Content-Type"), len(d)), (206, "video/mp4", 4))
        for bad in ("бележки.txt", "../сценарий.json", "няма.png"):
            self.assertEqual(self.req("GET", "/screen/" + quote(bad))[0].status, 404, bad)

    def test_2_new_files_never_overwrite(self):
        put = lambda n, d: self.jreq("PUT", "/api/upload-screen/" + quote(n), d)      # noqa: E731
        self.assertEqual(put("звезда.png", b"1" * 50)[1], {"ok": True, "path": "звезда.png", "how": "new"})
        self.assertEqual(put("друго.png", b"1" * 50)[1]["how"], "same")
        self.assertEqual(put("звезда.png", b"2" * 50)[1]["path"], "звезда 2.png")
        r, j = put("песен.mp3", b"1")
        self.assertEqual((r.status, j["error"]), (400, "само картини и видеа"))
        self.assertEqual(self.req("PUT", "/api/upload-screen/" + quote("../вън.png"), b"1")[0].status, 400)
        self.assertEqual(self.req("PUT", "/api/upload/" + quote("Гласове/к.png"), b"1")[0].status, 400, "в „Аудио“ – само звук")

    def test_3_the_sound_of_a_video_in_the_project(self):
        w = wave.open(os.path.join(self.tmp, "з.wav"), "wb"); w.setnchannels(1); w.setsampwidth(2); w.setframerate(44100); w.writeframes(b"\x00\x10" * 44100); w.close()
        subprocess.run(["afconvert", "-f", "mp4f", "-d", "aac", os.path.join(self.tmp, "з.wav"), os.path.join(self.dir, "Нови", "Филм.mp4")], check=True)
        q = lambda f: self.jreq("GET", "/api/video-sound?name=x&file=" + quote(f))[1]["sound"]       # noqa: E731
        self.assertIs(q("Нови/Филм.mp4"), True)
        self.assertIs(q("а 100%.mp4"), False)
        self.assertIsNone(q("../../../няма.mp4"))
        self.assertEqual(self.jreq("POST", "/api/video-sound", {"name": "x", "file": "Нови/Филм.mp4"})[1]["path"], "Видеа/Филм.m4a")
        r, j = self.jreq("POST", "/api/video-sound", {"name": "Филм", "file": "няма.mp4"})
        self.assertEqual(r.status, 422)
        self.assertIn("папката „Екран“", j["error"])


class ScreensTest(Base):
    """„Екрани“: сървърът само чете от ProPresenter – точните адреси и нищо друго."""

    def test_reads_only_the_list_and_survives_a_missing_answer(self):
        seen = []

        class PP(BaseHTTPRequestHandler):
            def do_GET(self):
                seen.append(self.path[1:])
                code, data = {"/v1/status/slide": (204, b""), "/v1/media/playlist/active": (404, b"no"), "/v1/transport/presentation/time": (200, b"14.75\r\n\r\n")}.get(self.path, (200, b'{"a": 1}'))
                self.send_response(code)
                self.end_headers()
                self.wfile.write(data)

            def log_message(self, *a):
                pass

        pp = ThreadingHTTPServer(("127.0.0.1", 0), PP)
        threading.Thread(target=pp.serve_forever, daemon=True).start()
        make_project("Екрани")
        server.set_current("Екрани")
        self.jreq("PUT", "/api/prefs", {"pp": {"host": "127.0.0.1", "port": pp.server_address[1]}})
        server.PP_OFF = False
        try:
            r, j = self.jreq("GET", "/api/screens")
            self.assertEqual((r.status, j["ok"], j["time"], j["slide"], j["item"], j["look"]), (200, True, 14.75, None, None, {"a": 1}))
            self.assertEqual(seen, list(server.PP_SCREENS.values()))
            for bad in ("trigger", "clear", "play", "pause", "focus"):
                self.assertFalse([p for p in seen if bad in p.split("/")], "адресите само четат")
            pp.shutdown()
            pp.server_close()
            r, j = self.jreq("GET", "/api/screens")
            self.assertEqual((r.status, j["ok"]), (502, False))
        finally:
            server.PP_OFF = True
        self.assertEqual(self.jreq("GET", "/api/screens")[0].status, 503)


if __name__ == "__main__":
    unittest.main()
