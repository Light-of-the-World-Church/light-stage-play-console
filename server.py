#!/usr/bin/env python3
"""Пулт за пиеси – локален сървър.

- сервира приложението (папка app/)
- пази ПРОЕКТИТЕ. Всеки проект е отделна папка в ~/Documents/Stage Play Console/Проекти/ (тук: ~/Documents/Пулт за сценки, виж home_folder):
      <Проект>/сценарий.json     стъпките и настройките
      <Проект>/Аудио/…           музика, гласове, песни, записи за резерва (добавените файлове се копират тук)
      <Проект>/Екран/            картините и видеата за ProPresenter (оригиналите)
      <Проект>/Документи/        сценарият като текст (docx и др.)
      <Проект>/Резервни копия/   копие при всяко записване + ръчно запазени „версии“
  Проектът е самостоятелен: папката може да се копира, архивира (.zip) и пренесе на друг компютър.
- сервира и приема аудио файловете на проекта (с Range)
- препраща команди към ProPresenter (мрежовото API), за да няма CORS проблеми

Всеки прозорец на пулта казва с кой проект работи (?p=<име>). Без него – отвореният проект.
Записът проверява версията (X-Rev): ако сценарият е променен другаде, връща 409 и не презаписва.
Само стандартната библиотека на Python, без допълнителни инсталации.
"""
import filecmp
import hashlib
import json
import mimetypes
import os
import re
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
import zipfile
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler

ROOT = os.path.dirname(os.path.abspath(__file__))
START_STOP = {"en": ("Start.command", "Stop.command"), "bg": ("Старт сценка.command", "Спри сценка.command")}   # в папката на програмата


def code_hash():
    """Кодът на сървъра на диска (server.py). Сменен ли е, откакто сървърът е пуснат – сървърът е стар."""
    try:
        with open(os.path.abspath(__file__), "rb") as f:
            return hashlib.md5(f.read()).hexdigest()
    except OSError:
        return ""


CODE_AT_START = code_hash()
APP = os.path.join(ROOT, "app")
TESTS = os.path.join(ROOT, "tests")
PORT = int(os.environ.get("SCENKA_PORT", "8765"))
PP_OFF = os.environ.get("SCENKA_PP") == "off"   # тестов сървър: никакви команди към ProPresenter

SHOW_FILE = "сценарий.json"
D_AUDIO, D_BACKUPS, D_SCREEN, D_DOCS = "Аудио", "Резервни копия", "Екран", "Документи"
AUDIO_FOLDERS = ("Музика", "Гласове", "Песни", "Деца (бекъп)")
SUBFOLDERS = (D_AUDIO, D_SCREEN, D_DOCS, D_BACKUPS)
AUDIO_EXT = {".mp3", ".wav", ".m4a", ".aac", ".aif", ".aiff", ".ogg", ".flac", ".caf"}
PICTURE_EXT = {".jpg", ".jpeg", ".png", ".webp", ".gif", ".avif", ".bmp"}         # картините и видеата на собствения екран (папката „Екран“)
FILM_EXT = {".mp4", ".m4v", ".mov", ".webm"}
STORED_EXT = {".mp3", ".m4a", ".aac", ".png", ".jpg", ".jpeg", ".mp4", ".mov", ".m4v", ".zip", ".docx"}
KEEP_BACKUPS = 200            # автоматичните копия; ръчните „версии“ не се трият
BACKUP_AUTO = re.compile(r"^show-\d{8}-\d{6}\.json$")
PREFS_NAME = "Настройки на програмата.json"   # този компютър и залата – за всички проекти
LANGS = ("en", "bg")           # езиците на пулта (app/js/lang.js, app/lang/<език>.js); английският е основният
PREFS_DEFAULT = {"sinkName": "", "master": 1, "lang": "en", "colors": "", "pp": {"host": "127.0.0.1", "port": 43567}}
MASTER_MAX = 1.5
COLORS = ("", "air")          # GO зелено и СТОП червено; „air“ – обърнати, като на видеомиксер
STATUS = {}                   # последно състояние от всеки отворен прозорец (за диагностика)
LOCK = threading.RLock()

mimetypes.add_type("audio/mp4", ".m4a")
mimetypes.add_type("audio/aac", ".aac")
mimetypes.add_type("audio/aiff", ".aif")
mimetypes.add_type("audio/aiff", ".aiff")
mimetypes.add_type("audio/flac", ".flac")
mimetypes.add_type("audio/x-caf", ".caf")
mimetypes.add_type("text/javascript", ".js")
mimetypes.add_type("image/webp", ".webp")
mimetypes.add_type("image/avif", ".avif")
mimetypes.add_type("video/mp4", ".m4v")


def home_folder():
    """~/Documents/Stage Play Console; а където вече има проекти в ~/Documents/Пулт за сценки (името до 29.12.2026) – там.
    Само сигурното „няма такава папка“ води към новата: отказан достъп до „Документи“ не бива да отвори празен пулт."""
    docs = os.path.join(os.path.expanduser("~"), "Documents")
    old = os.path.join(docs, "Пулт за сценки")
    try:
        os.stat(old)
    except FileNotFoundError:
        return os.path.join(docs, "Stage Play Console")
    except OSError:
        pass
    return old


def configure(data_dir=None, legacy_dir=None):
    """Къде живеят проектите. По подразбиране – home_folder().
    Тестовете подават временна папка (или SCENKA_DATA), за да не пипат истинските проекти.
    legacy_dir – папката със стария вид (show.json, media/ …), от която се пренася еднократно."""
    global DATA, PROJECTS, ARCHIVES, STATE_FILE, PREFS_FILE, LEGACY, _current
    DATA = data_dir or os.environ.get("SCENKA_DATA") or home_folder()
    PROJECTS = os.path.join(DATA, "Проекти")
    ARCHIVES = os.path.join(DATA, "Архиви")
    STATE_FILE = os.path.join(DATA, ".пулт.json")
    PREFS_FILE = os.path.join(DATA, PREFS_NAME)
    LEGACY = legacy_dir or os.environ.get("SCENKA_LEGACY") or ROOT
    _current = None


configure()


# ---------------------------------------------------------------- помощници
def nfc(s):
    return unicodedata.normalize("NFC", s)


def safe_join(base, rel):
    rel = nfc(urllib.parse.unquote(rel)).lstrip("/")
    path = os.path.realpath(os.path.join(base, rel))
    if path != os.path.realpath(base) and not path.startswith(os.path.realpath(base) + os.sep):
        return None
    return path


def read_json(path):
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def write_json(path, data):
    """Атомичен запис: първо във временен файл, после подмяна."""
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)


def file_rev(path):
    """Версия на файла (отпечатък на съдържанието). Празно, ако файлът го няма."""
    try:
        with open(path, "rb") as f:
            return hashlib.sha1(f.read()).hexdigest()[:16]
    except FileNotFoundError:
        return ""


def open_in_finder(path, reveal=False):
    """Отваря папка във Finder (reveal=True – показва файла в папката му). Тестовете го подменят."""
    subprocess.Popen(["open", "-R", path] if reveal else ["open", path])


# ---------------------------------------------------------------- проекти
VIDEO_EXT = {".mp4", ".m4v", ".mov"}
D_VIDSND = "Видеа"                                   # в „Аудио“ на проекта: звукът на видеата, извлечен за пулта


def find_video(name):
    """Видеото по името му в ProPresenter → (файл, име без разширение) или (None, "")."""
    src_dir = os.environ.get("SCENKA_PP_ASSETS") or os.path.join(os.path.expanduser("~"), "Documents", "ProPresenter", "Media", "Assets")
    name = nfc(str(name or "")).strip()
    for n in sorted(os.listdir(src_dir)) if os.path.isdir(src_dir) else []:
        stem, ext = os.path.splitext(nfc(n))
        if name and ext.lower() in VIDEO_EXT and name in (stem, stem + ext):
            return os.path.join(src_dir, n), stem
    return None, ""


def screen_files(folder):
    """Картините и видеата в „Екран“ на проекта (и в подпапките) – за собствения екран."""
    out = []
    for dirpath, dirs, names in os.walk(folder):
        dirs[:] = [d for d in dirs if not d.startswith(".")]
        for n in names:
            ext = os.path.splitext(n)[1].lower()
            if not n.startswith(".") and ext in PICTURE_EXT | FILM_EXT:
                full = os.path.join(dirpath, n)
                out.append({"path": nfc(os.path.relpath(full, folder).replace(os.sep, "/")), "type": "video" if ext in FILM_EXT else "image",
                            "size": os.path.getsize(full), "mtime": os.path.getmtime(full)})
    return sorted(out, key=lambda x: x["path"].lower())


def video_has_sound(name, src=None):
    """Има ли звук във видеото: True / False; None – не се знае (няма такъв файл). Само чете."""
    src = src or find_video(name)[0]
    if not src:
        return None
    return subprocess.run(["afinfo", src], capture_output=True, timeout=20).returncode == 0


def video_sound(audio, name, src=None):
    """Звукът на видео като отделен файл в „Аудио/Видеа“ (afconvert е част от macOS). Видеото само се чете.
    src – видео от папката „Екран“ на проекта (собственият екран); без него – от ProPresenter, по името."""
    src, stem = (src, os.path.splitext(os.path.basename(nfc(src)))[0]) if src else find_video(name)
    if not src:
        raise ValueError(L("cannot find the video “%s” in the ProPresenter folder") % name)
    dest = os.path.join(audio, D_VIDSND, clean_name(stem) + ".m4a")
    if not os.path.exists(dest):
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        tmp = dest + ".част"
        for rate in (["-b", "256000"], []):          # моно не приема 256 kbit/s
            r = subprocess.run(["afconvert", "-f", "m4af", "-d", "aac", *rate, src, tmp], capture_output=True, timeout=180)
            if r.returncode == 0:
                break
        if r.returncode or not os.path.exists(tmp):
            if os.path.exists(tmp):
                os.remove(tmp)
            raise ValueError(L("this video has no sound"))
        os.replace(tmp, dest)
    return nfc(D_VIDSND + "/" + os.path.basename(dest))


def clean_name(name):
    """Име на проект → безопасно име на папка (без / : и подобни, без точка отпред)."""
    name = nfc(str(name or ""))
    name = re.sub(r'[\x00-\x1f/\\:*?"<>|]+', " ", name)
    name = re.sub(r"\s+", " ", name).strip(" .")
    return name[:80]


def project_dir(name):
    """Папката на проекта или None (невалидно име или няма такъв проект)."""
    name = clean_name(name)
    if not name:
        return None
    path = os.path.join(PROJECTS, name)
    if os.path.dirname(os.path.realpath(path)) != os.path.realpath(PROJECTS):
        return None
    return path if os.path.isfile(os.path.join(path, SHOW_FILE)) else None


def list_projects():
    out = []
    if not os.path.isdir(PROJECTS):
        return out
    for n in os.listdir(PROJECTS):
        d = os.path.join(PROJECTS, n)
        f = os.path.join(d, SHOW_FILE)
        if n.startswith(".") or not os.path.isfile(f):
            continue
        info = {"name": nfc(n), "modified": os.path.getmtime(f)}
        try:
            show = read_json(f)
            info["cues"] = len(show.get("cues") or [])
            info["title"] = show.get("title") or ""
        except Exception:
            info["cues"] = None
            info["error"] = L("the script cannot be read")
        files = size = 0
        for dp, _, names in os.walk(os.path.join(d, D_AUDIO)):
            for x in names:
                if os.path.splitext(x)[1].lower() in AUDIO_EXT:
                    files += 1
                    size += os.path.getsize(os.path.join(dp, x))
        info["audioFiles"], info["audioBytes"] = files, size
        out.append(info)
    out.sort(key=lambda p: -p["modified"])
    return out


def unique_name(name):
    base = clean_name(name) or L("New project")
    n, i = base, 2
    while os.path.exists(os.path.join(PROJECTS, n)):
        n, i = "%s (%d)" % (base, i), i + 1
    return n


def skeleton(path):
    """Стандартните папки на проект."""
    for sub in [D_SCREEN, D_DOCS, D_BACKUPS] + [os.path.join(D_AUDIO, a) for a in AUDIO_FOLDERS]:
        os.makedirs(os.path.join(path, sub), exist_ok=True)


def new_show(title, base=None):
    """Празен сценарий с настройките на проекта по подразбиране (командите към стената – изключени).
    От base (друг сценарий) се взимат само слоевете (имена, цветове). Изходът, „Общо“ и адресът на
    ProPresenter са на програмата (PREFS_FILE) – важат за всички проекти и не се копират."""
    s = {}
    if base:
        layers = base.get("layers")
        if isinstance(layers, list) and layers:          # слоевете (имена, цветове, настройки) – без елементите
            return {"title": title, "settings": s, "layers": [dict(l) for l in layers if isinstance(l, dict)], "cues": []}
    return {"title": title, "settings": s, "cues": []}


def create_project(name, copy_from=None, settings_from=None):
    """Нов проект: празен (с настройките на залата от settings_from) или пълно копие на copy_from
    (със звука и картините, без резервните копия). Връща името."""
    with LOCK:
        name = clean_name(name)
        if not name:
            raise ValueError(L("Write a name for the project"))
        if os.path.exists(os.path.join(PROJECTS, name)):
            raise FileExistsError(L("There already is a project “%s”") % name)
        os.makedirs(PROJECTS, exist_ok=True)
        tmp = tempfile.mkdtemp(prefix=".нов-", dir=PROJECTS)
        try:
            if copy_from:
                src = project_dir(copy_from)
                if not src:
                    raise FileNotFoundError(L("There is no project “%s”") % copy_from)
                os.rmdir(tmp)
                shutil.copytree(src, tmp, ignore=shutil.ignore_patterns(D_BACKUPS, ".DS_Store", "*.tmp"))
                show = read_json(os.path.join(tmp, SHOW_FILE))
                show["title"] = name
            else:
                base_dir = project_dir(settings_from) if settings_from else None
                show = new_show(name, read_json(os.path.join(base_dir, SHOW_FILE)) if base_dir else None)
            skeleton(tmp)
            write_json(os.path.join(tmp, SHOW_FILE), show)
            os.rename(tmp, os.path.join(PROJECTS, name))
        except Exception:
            shutil.rmtree(tmp, ignore_errors=True)
            raise
        return name


def rename_project(name, to):
    with LOCK:
        src = project_dir(name)
        to = clean_name(to)
        if not src:
            raise FileNotFoundError(L("There is no project “%s”") % name)
        if not to:
            raise ValueError(L("Write the new name"))
        dest = os.path.join(PROJECTS, to)
        if os.path.exists(dest) and os.path.realpath(dest).lower() != os.path.realpath(src).lower():
            raise FileExistsError(L("There already is a project “%s”") % to)
        os.rename(src, dest)
        f = os.path.join(dest, SHOW_FILE)
        show = read_json(f)
        show["title"] = to
        write_json(f, show)
        if _current and clean_name(_current) == clean_name(name):
            set_current(to)
        return to


def set_current(name):
    global _current
    with LOCK:
        _current = nfc(name)
        try:
            os.makedirs(DATA, exist_ok=True)
            write_json(STATE_FILE, {"current": _current})
        except OSError:
            pass


def current_project_name():
    """Отвореният проект: последно отваряният, иначе последно променяният.
    Ако няма нито един – пренася стария сценарий (ако го има) или прави празен проект."""
    with LOCK:
        if _current and project_dir(_current):
            return _current
        name = None
        try:
            name = read_json(STATE_FILE).get("current")
        except Exception:
            pass
        if not (name and project_dir(name)):
            ps = list_projects()
            name = ps[0]["name"] if ps else (migrate_legacy() or create_project(L("New play")))
        set_current(name)
        return _current


def migrate_legacy():
    """Еднократно пренасяне от стария вид (show.json, media/, backups/, екран/, сценарий/ направо
    в папката на програмата) в проект. Само КОПИРА – старите файлове остават, където са."""
    old_show = os.path.join(LEGACY, "show.json")
    if not os.path.isfile(old_show):
        return None
    try:
        title = read_json(old_show).get("title") or "Сценка"
    except Exception:
        return None
    name = unique_name(title)
    os.makedirs(PROJECTS, exist_ok=True)
    tmp = tempfile.mkdtemp(prefix=".пренасяне-", dir=PROJECTS)
    try:
        for src, dst in (("media", D_AUDIO), ("екран", D_SCREEN), ("сценарий", D_DOCS)):
            s = os.path.join(LEGACY, src)
            if os.path.isdir(s):
                shutil.copytree(s, os.path.join(tmp, dst), dirs_exist_ok=True, ignore=shutil.ignore_patterns(".DS_Store"))
        b = os.path.join(LEGACY, "backups")
        os.makedirs(os.path.join(tmp, D_BACKUPS), exist_ok=True)
        if os.path.isdir(b):
            for n in os.listdir(b):
                if n.endswith(".json"):
                    shutil.copy2(os.path.join(b, n), os.path.join(tmp, D_BACKUPS, n))
        skeleton(tmp)
        shutil.copy2(old_show, os.path.join(tmp, SHOW_FILE))
        os.rename(tmp, os.path.join(PROJECTS, name))
    except Exception:
        shutil.rmtree(tmp, ignore_errors=True)
        raise
    sys.stderr.write("Старият сценарий е пренесен в проект „%s“\n" % name)
    return name


def backup_show(pdir, label=""):
    """Копие на сценария в „Резервни копия“. С етикет = ръчна версия (не се трие).
    Автоматичните се пазят последните KEEP_BACKUPS."""
    f = os.path.join(pdir, SHOW_FILE)
    if not os.path.exists(f):
        return None
    bdir = os.path.join(pdir, D_BACKUPS)
    os.makedirs(bdir, exist_ok=True)
    label = clean_name(label)
    name = "show-%s%s.json" % (time.strftime("%Y%m%d-%H%M%S"), "-" + label if label else "")
    shutil.copy2(f, os.path.join(bdir, name))
    auto = sorted(n for n in os.listdir(bdir) if BACKUP_AUTO.match(n))
    for n in auto[:-KEEP_BACKUPS]:
        os.remove(os.path.join(bdir, n))
    return name


def archive_project(name):
    """Целият проект (със звука и картините) в един .zip в „Архиви“. Връща пътя до файла."""
    src = project_dir(name)
    if not src:
        raise FileNotFoundError(L("There is no project “%s”") % name)
    top = nfc(os.path.basename(src))
    os.makedirs(ARCHIVES, exist_ok=True)
    base = os.path.join(ARCHIVES, "%s – %s" % (top, time.strftime("%Y-%m-%d %H-%M")))
    path, i = base + ".zip", 2
    while os.path.exists(path):
        path, i = "%s (%d).zip" % (base, i), i + 1
    tmp = path + ".tmp"
    with zipfile.ZipFile(tmp, "w", strict_timestamps=False) as z:
        for dp, dirs, names in os.walk(src):
            rel_dir = os.path.relpath(dp, src)
            arc_dir = top if rel_dir == "." else top + "/" + nfc(rel_dir.replace(os.sep, "/"))
            if not names and not dirs:
                z.writestr(arc_dir + "/", "")                  # празна папка
            for n in names:
                if n == ".DS_Store" or n.endswith(".tmp"):
                    continue
                ext = os.path.splitext(n)[1].lower()
                z.write(os.path.join(dp, n), arc_dir + "/" + nfc(n),
                        compress_type=zipfile.ZIP_STORED if ext in STORED_EXT else zipfile.ZIP_DEFLATED)
    os.replace(tmp, path)
    return path


def import_archive(zip_path, fallback_name=None):
    """Внася проект от .zip (направен с „Архив“ или просто компресирана папка на проект)."""
    fallback_name = fallback_name or L("Imported project")
    with LOCK, zipfile.ZipFile(zip_path) as z:
        infos = [i for i in z.infolist() if not nfc(i.filename).startswith("__MACOSX")]
        names = [nfc(i.filename) for i in infos]
        if SHOW_FILE in names:
            prefix, top = "", fallback_name
        else:
            tops = {n.split("/")[0] for n in names if n}
            top = tops.pop() if len(tops) == 1 else ""
            if not top or top + "/" + SHOW_FILE not in names:
                raise ValueError(L("This is not a project archive (there is no %s inside)") % SHOW_FILE)
            prefix = top + "/"
        name = unique_name(top)
        os.makedirs(PROJECTS, exist_ok=True)
        tmp = tempfile.mkdtemp(prefix=".внасяне-", dir=PROJECTS)
        try:
            real_tmp = os.path.realpath(tmp)
            for info, n in zip(infos, names):
                if not n.startswith(prefix) or n == prefix:
                    continue
                dest = os.path.realpath(os.path.join(tmp, n[len(prefix):]))
                if not dest.startswith(real_tmp + os.sep):
                    raise ValueError(L("The archive holds an unsafe path: ") + n)
                if info.is_dir():
                    os.makedirs(dest, exist_ok=True)
                    continue
                os.makedirs(os.path.dirname(dest), exist_ok=True)
                with z.open(info) as s, open(dest, "wb") as d:
                    shutil.copyfileobj(s, d)
            show = read_json(os.path.join(tmp, SHOW_FILE))
            if not isinstance(show, dict) or not isinstance(show.get("cues"), list):
                raise ValueError(L("The script in the archive is damaged"))
            show["title"] = name
            write_json(os.path.join(tmp, SHOW_FILE), show)
            skeleton(tmp)
            os.rename(tmp, os.path.join(PROJECTS, name))
        except Exception:
            shutil.rmtree(tmp, ignore_errors=True)
            raise
        return name


def clean_prefs(src):
    """Настройките на програмата: само познатите ключове, с проверени стойности (иначе – по подразбиране)."""
    out = json.loads(json.dumps(PREFS_DEFAULT))
    src = src if isinstance(src, dict) else {}
    if isinstance(src.get("sinkName"), str):
        out["sinkName"] = src["sinkName"].strip()
    if src.get("lang") in LANGS:
        out["lang"] = src["lang"]
    if src.get("colors") in COLORS:
        out["colors"] = src["colors"]
    m = src.get("master")
    if isinstance(m, (int, float)) and not isinstance(m, bool):
        out["master"] = max(0, min(MASTER_MAX, m))
    pp = src.get("pp") if isinstance(src.get("pp"), dict) else {}
    if isinstance(pp.get("host"), str) and pp["host"].strip():
        out["pp"]["host"] = pp["host"].strip()
    try:
        port = int(pp.get("port"))
        if 1 <= port <= 65535:
            out["pp"]["port"] = port
    except (TypeError, ValueError):
        pass
    return out


def with_lang(src):
    """Настройки отпреди езиците (без „lang“): тогава пултът беше само на български и такъв остава на този компютър."""
    return dict(src, lang="bg") if isinstance(src, dict) and src.get("lang") not in LANGS else src


def current_lang():
    """Езикът, без да се създава нищо на диска (извиква се и преди да има проекти и настройки)."""
    env = os.environ.get("SCENKA_LANG")
    if env in LANGS:
        return env
    try:
        return clean_prefs(with_lang(read_json(PREFS_FILE)))["lang"]
    except Exception:
        return PREFS_DEFAULT["lang"]


def words(lang):
    """Речникът app/lang/<език>.js: английски текст → превод. Чете се при нужда (само при съобщение за човека)."""
    try:
        with open(os.path.join(APP, "lang", lang + ".js"), encoding="utf-8") as f:
            text = f.read()
        return json.loads(text[text.index(").%s = {" % lang) + len(").%s = " % lang):text.rindex("}") + 1])
    except (OSError, ValueError):
        return {}


def L(text):
    """Съобщение за човека на езика на пулта."""
    lang = current_lang()
    return text if lang == "en" else words(lang).get(text, text)


def read_prefs():
    """Настройките на програмата (този компютър и залата). Ако файлът още го няма (до 20.12.2026 бяха
    в проекта) – взимат се веднъж от отворения проект и се записват."""
    with LOCK:
        if os.path.exists(PREFS_FILE):
            try:
                return clean_prefs(with_lang(read_json(PREFS_FILE)))
            except Exception:
                return clean_prefs({})            # повреден файл – по подразбиране; следващият запис го оправя
        base = {}
        try:
            name = current_project_name()
            d = project_dir(name) if name else None
            if d:
                base = read_json(os.path.join(d, SHOW_FILE)).get("settings") or {}
        except Exception:
            pass
        # сценарий със стари настройки на залата в него = инсталация отпреди езиците
        prefs = clean_prefs(with_lang(base) if "sinkName" in base else base)
        try:
            os.makedirs(DATA, exist_ok=True)
            write_json(PREFS_FILE, prefs)
        except OSError:
            pass
        return prefs


def write_prefs(src):
    if isinstance(src, dict) and src.get("lang") not in LANGS:
        src = dict(src, lang=read_prefs()["lang"])       # прозорец отпреди езиците: не сменя езика
    if isinstance(src, dict) and "colors" not in src:
        src = dict(src, colors=read_prefs()["colors"])   # прозорец отпреди цветовете: не ги връща
    prefs = clean_prefs(src)
    with LOCK:
        os.makedirs(DATA, exist_ok=True)
        write_json(PREFS_FILE, prefs)
    return prefs


def pp_settings():
    pp = read_prefs()["pp"]
    return pp["host"], pp["port"]


PP_SCREENS = {"screens": "v1/status/screens", "on": "v1/status/audience_screens", "look": "v1/look/current", "layers": "v1/status/layers",
              "stage": "v1/stage/layout_map", "slide": "v1/status/slide", "item": "v1/media/playlist/active",
              "video": "v1/transport/presentation/current", "time": "v1/transport/presentation/time"}


def mac_audio():
    """Аудио изходите, които macOS вижда, и кой е основният (системният) изход."""
    try:
        out = subprocess.run(["system_profiler", "SPAudioDataType", "-json"], capture_output=True, timeout=8).stdout
        items = [it for grp in json.loads(out).get("SPAudioDataType", []) for it in grp.get("_items", [])]
    except Exception as e:
        return {"ok": False, "error": str(e), "outputs": [], "defaultOutput": ""}
    outs = [it["_name"] for it in items if it.get("coreaudio_device_output")]
    default = next((it["_name"] for it in items if it.get("coreaudio_default_audio_output_device") == "spaudio_yes"), "")
    return {"ok": True, "outputs": outs, "defaultOutput": default}


class Handler(BaseHTTPRequestHandler):
    server_version = "Scenka/2.0"

    def log_message(self, fmt, *args):
        msg = fmt % args
        if "/api/media" in msg or "/api/status" in msg or "/pp/version" in msg or "/api/screens" in msg:
            return
        sys.stderr.write("%s %s\n" % (time.strftime("%H:%M:%S"), msg))

    # ---------- helpers ----------
    def send_json(self, obj, code=200, headers=None):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        for k, v in (headers or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def fail(self, msg, code=400):
        return self.send_json({"ok": False, "error": msg}, code)

    def read_body(self):
        n = int(self.headers.get("Content-Length") or 0)
        return self.rfile.read(n) if n else b""

    def body_json(self):
        try:
            data = json.loads(self.read_body().decode("utf-8") or "{}")
            return data if isinstance(data, dict) else {}
        except Exception:
            return {}

    def query(self):
        return urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)

    def project(self):
        """(име, папка) на проекта на заявката: ?p=<име>, иначе отвореният. Папката е None, ако го няма."""
        name = (self.query().get("p") or [""])[0]
        if not name:
            name = current_project_name()
        return nfc(clean_name(name)), project_dir(name)

    def no_project(self, name):
        return self.fail(L("There is no project “%s” (renamed or moved?). Open it from “Projects”.") % name, 404)

    def send_file(self, path, cache=False):
        if not path or not os.path.isfile(path):
            self.send_error(404)
            return
        size = os.path.getsize(path)
        ctype = mimetypes.guess_type(path)[0] or "application/octet-stream"
        start, end = 0, size - 1
        rng = self.headers.get("Range")
        m = re.match(r"bytes=(\d*)-(\d*)", rng or "")
        if m and size:
            if m.group(1):
                start = int(m.group(1))
                if m.group(2):
                    end = min(int(m.group(2)), size - 1)
            elif m.group(2):
                start = max(0, size - int(m.group(2)))
            if start > end:
                self.send_response(416)
                self.send_header("Content-Range", "bytes */%d" % size)
                self.end_headers()
                return
            self.send_response(206)
            self.send_header("Content-Range", "bytes %d-%d/%d" % (start, end, size))
        else:
            self.send_response(200)
        length = end - start + 1 if size else 0
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(length))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "max-age=3600" if cache else "no-cache")
        self.end_headers()
        if self.command == "HEAD":
            return
        try:
            with open(path, "rb") as f:
                f.seek(start)
                left = length
                while left > 0:
                    chunk = f.read(min(65536, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass

    # ---------- routes ----------
    def do_HEAD(self):
        self.do_GET()

    def do_GET(self):
        p = urllib.parse.urlparse(self.path).path
        if p.startswith("/pp/"):
            return self.proxy_pp()
        if p == "/api/prefs":
            return self.send_json(read_prefs())
        if p == "/lang.js":                          # езикът – преди страницата да се нарисува
            body = ("window.PULT_LANG = %s;\n" % json.dumps(os.environ["SCENKA_LANG"] if os.environ.get("SCENKA_LANG") in LANGS else read_prefs()["lang"])).encode()
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript; charset=utf-8")
            self.send_header("Content-Length", str(len(body)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(body)
            return
        if p == "/api/version":                      # стар ли е сървърът (програмата е обновена след пускането му)?
            return self.send_json({"code": CODE_AT_START, "fresh": code_hash() == CODE_AT_START,
                                   "folder": ROOT, "start": START_STOP[current_lang()][0], "stop": START_STOP[current_lang()][1]})
        if p == "/api/show":
            read_prefs()                                   # пренасяне от проекта (веднъж), преди пултът да го запише без тях
            name, d = self.project()
            if not d:
                return self.no_project(name)
            f = os.path.join(d, SHOW_FILE)
            with open(f, encoding="utf-8") as fh:
                data = json.load(fh)
            return self.send_json(data, headers={"X-Project": urllib.parse.quote(name), "X-Rev": file_rev(f)})
        if p == "/api/video-sound":                  # ?name=… – има ли звук във видеото
            q = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)
            try:
                src = self.screen_video((q.get("file") or [""])[0])
                return self.send_json({"sound": video_has_sound((q.get("name") or [""])[0], src)})
            except (OSError, subprocess.SubprocessError):
                return self.send_json({"sound": None})
        if p == "/api/media":
            name, d = self.project()
            if not d:
                return self.no_project(name)
            audio = os.path.join(d, D_AUDIO)
            files = []
            for dirpath, _, names in os.walk(audio):
                for n in sorted(names):
                    if os.path.splitext(n)[1].lower() in AUDIO_EXT:
                        full = os.path.join(dirpath, n)
                        rel = nfc(os.path.relpath(full, audio).replace(os.sep, "/"))
                        files.append({"path": rel, "size": os.path.getsize(full), "mtime": os.path.getmtime(full)})
            files.sort(key=lambda x: x["path"].lower())
            return self.send_json(files)
        if p == "/api/screen-files":                 # картините и видеата в „Екран“ – за собствения екран
            name, d = self.project()
            return self.send_json(screen_files(os.path.join(d, D_SCREEN))) if d else self.no_project(name)
        if p == "/api/disk":                         # свободното място на диска с проектите
            return self.send_json({"free": shutil.disk_usage(PROJECTS if os.path.isdir(PROJECTS) else os.path.expanduser("~")).free})
        if p == "/api/projects":
            return self.send_json({"root": PROJECTS, "current": current_project_name(), "projects": list_projects(),
                                   "folders": list(SUBFOLDERS)})
        if p == "/api/status":
            return self.send_json(STATUS)
        if p == "/api/screens":                      # какво има на екраните (само четене)
            return self.pp_screens()
        if p == "/api/audio":
            return self.send_json(mac_audio())
        if p == "/api/backups":
            name, d = self.project()
            if not d:
                return self.no_project(name)
            b = os.path.join(d, D_BACKUPS)
            names = sorted(os.listdir(b), reverse=True) if os.path.isdir(b) else []
            return self.send_json([n for n in names if n.endswith(".json")])
        if p.startswith("/api/backup/"):
            name, d = self.project()
            return self.send_file(safe_join(os.path.join(d, D_BACKUPS), p[len("/api/backup/"):]) if d else None)
        if p.startswith("/media/"):
            name, d = self.project()
            return self.send_file(safe_join(os.path.join(d, D_AUDIO), p[len("/media/"):]) if d else None)
        if p.startswith("/screen/"):
            name, d = self.project()
            f = safe_join(os.path.join(d, D_SCREEN), p[len("/screen/"):]) if d else None
            return self.send_file(f if f and os.path.splitext(f)[1].lower() in PICTURE_EXT | FILM_EXT else None, cache=True)      # адресът носи времето на файла (?v=)
        if p.startswith("/tests/"):
            return self.send_file(safe_join(TESTS, p[len("/tests/"):]))
        if p in ("/", ""):
            p = "/index.html"
        return self.send_file(safe_join(APP, p))

    def do_PUT(self):
        p = urllib.parse.urlparse(self.path).path
        if p.startswith("/pp/"):
            return self.proxy_pp()
        if p == "/api/show":
            return self.save_show()
        if p == "/api/prefs":
            try:
                return self.send_json({"ok": True, "prefs": write_prefs(self.body_json())})
            except (ValueError, OSError) as e:
                return self.fail(str(e))
        if p == "/api/status":
            try:
                st = json.loads(self.read_body().decode("utf-8"))
                st["_seen"] = time.time()
                STATUS[st.get("id", "?")] = st
                for k in [k for k, v in STATUS.items() if v.get("_seen", 0) < time.time() - 30]:
                    STATUS.pop(k, None)
            except Exception:
                pass
            self.send_response(204)
            self.end_headers()
            return
        for url, sub, exts, only in (("/api/upload/", D_AUDIO, AUDIO_EXT, L("audio files only")),
                                     ("/api/upload-screen/", D_SCREEN, PICTURE_EXT | FILM_EXT, L("pictures and videos only"))):
            if not p.startswith(url):
                continue
            name, d = self.project()
            if not d:
                return self.no_project(name)
            base = os.path.join(d, sub)
            dest = safe_join(base, p[len(url):])
            if not dest or os.path.splitext(dest)[1].lower() not in exts:
                return self.fail(only)
            try:
                dest, how = self.receive_file(dest, os.path.realpath(base), exts)
            except OSError as e:
                return self.fail(L("the file was not saved completely – ") + (e.strerror or str(e)))
            return self.send_json({"ok": True, "path": nfc(os.path.relpath(dest, os.path.realpath(base)).replace(os.sep, "/")), "how": how})
        if p == "/api/projects/import":
            fname = (self.query().get("name") or [L("Imported project") + ".zip"])[0]
            os.makedirs(DATA, exist_ok=True)
            fd, tmp = tempfile.mkstemp(prefix=".внасяне-", suffix=".zip", dir=DATA)
            os.close(fd)
            try:
                self.receive_to(tmp)
                name = import_archive(tmp, os.path.splitext(os.path.basename(fname))[0])
            except (ValueError, zipfile.BadZipFile) as e:
                return self.fail(str(e) if isinstance(e, ValueError) else L("The file is not a .zip archive"))
            finally:
                os.remove(tmp)
            return self.send_json({"ok": True, "name": name})
        self.send_error(404)

    def screen_video(self, rel):
        """Видео от „Екран“ на отворения проект → пълният път (None – няма такова)."""
        d = self.project()[1] if rel else None
        f = safe_join(os.path.join(d, D_SCREEN), rel) if d else None
        return f if f and os.path.isfile(f) and os.path.splitext(f)[1].lower() in FILM_EXT else None

    def receive_file(self, dest, base, exts):
        """Нов файл в „Аудио“ или „Екран“: първо във временен, после на място. Нищо не се презаписва и нищо не се удвоява напразно.
        → (път, how): new – записан; same – същият вече е в проекта; renamed – името е заето от друг файл."""
        folder = os.path.dirname(dest)
        os.makedirs(folder, exist_ok=True)
        fd, tmp = tempfile.mkstemp(prefix=".качване-", dir=folder)
        os.close(fd)
        try:
            if self.receive_to(tmp):
                raise OSError(L("upload interrupted"))
            size = os.path.getsize(tmp)
            for dirpath, _, names in sorted(os.walk(base), key=lambda x: x[0] != folder):      # първо в същата папка
                for n in sorted(names):
                    full = os.path.join(dirpath, n)
                    if os.path.splitext(n)[1].lower() in exts and os.path.getsize(full) == size and filecmp.cmp(tmp, full, shallow=False):
                        return full, "same"
            how, (stem, ext), k = "new", os.path.splitext(dest), 2
            while os.path.exists(dest):
                dest, how, k = "%s %d%s" % (stem, k, ext), "renamed", k + 1
            os.chmod(tmp, 0o644)
            os.rename(tmp, dest)
            return dest, how
        finally:
            if os.path.exists(tmp):
                os.remove(tmp)

    def receive_to(self, dest):
        """Тялото на заявката → файл. Връща колко байта не са дошли."""
        n = int(self.headers.get("Content-Length") or 0)
        with open(dest, "wb") as f:
            while n > 0:
                chunk = self.rfile.read(min(65536, n))
                if not chunk:
                    break
                f.write(chunk)
                n -= len(chunk)
        return n

    def save_show(self):
        name, d = self.project()
        if not d:
            self.read_body()
            return self.no_project(name)
        try:
            data = json.loads(self.read_body().decode("utf-8"))
            assert isinstance(data, dict) and isinstance(data.get("cues"), list)
        except Exception:
            return self.fail(L("invalid script"))
        f = os.path.join(d, SHOW_FILE)
        with LOCK:
            have = file_rev(f)
            want = self.headers.get("X-Rev")
            if want is not None and have and want != have and self.headers.get("X-Force") != "1":
                return self.send_json({"ok": False, "conflict": True, "rev": have,
                                       "error": L("the script was changed elsewhere (another window or by hand)")}, 409)
            backup_show(d)
            write_json(f, data)
            return self.send_json({"ok": True, "saved": time.strftime("%H:%M:%S"), "rev": file_rev(f), "project": name})

    def do_POST(self):
        p = urllib.parse.urlparse(self.path).path
        if p.startswith("/pp/"):
            return self.proxy_pp()
        if p == "/api/reveal-app":                   # папката на програмата (с „Старт сценка“ и „Спри сценка“)
            open_in_finder(os.path.join(ROOT, START_STOP[current_lang()][0]), reveal=True)
            return self.send_json({"ok": True})
        if p == "/api/reveal":                       # папката „Аудио“ на проекта
            name, d = self.project()
            if not d:
                return self.no_project(name)
            open_in_finder(os.path.join(d, D_AUDIO))
            return self.send_json({"ok": True})
        if p == "/api/video-sound":                  # звукът на видео от ProPresenter → файл за пулта
            name, d = self.project()
            if not d:
                return self.no_project(name)
            try:
                b = self.body_json()
                src = self.screen_video(b.get("file"))
                if b.get("file") and not src:
                    raise ValueError(L("cannot find the video “%s” in the “Екран” folder") % b["file"])
                return self.send_json({"ok": True, "path": video_sound(os.path.join(d, D_AUDIO), b.get("name"), src)})
            except (ValueError, OSError, subprocess.SubprocessError) as e:
                return self.fail(str(e) if isinstance(e, ValueError) else L("the sound could not be extracted"), 422)
        if p == "/api/backups/snapshot":
            name, d = self.project()
            if not d:
                return self.no_project(name)
            label = self.body_json().get("label") or L("version")
            return self.send_json({"ok": True, "name": backup_show(d, label)})
        if p.startswith("/api/projects/"):
            return self.project_action(p[len("/api/projects/"):], self.body_json())
        self.send_error(404)

    def project_action(self, action, b):
        try:
            if action == "open":
                if not project_dir(b.get("name")):
                    return self.no_project(b.get("name"))
                set_current(clean_name(b["name"]))
                return self.send_json({"ok": True, "name": _current})
            if action == "new":
                name = create_project(b.get("name"), copy_from=b.get("copyFrom"),
                                      settings_from=b.get("settingsFrom") or current_project_name())
                return self.send_json({"ok": True, "name": name})
            if action == "rename":
                return self.send_json({"ok": True, "name": rename_project(b.get("name"), b.get("to"))})
            if action == "reveal":
                if not b.get("name"):
                    os.makedirs(PROJECTS, exist_ok=True)
                    open_in_finder(PROJECTS)
                    return self.send_json({"ok": True})
                d = project_dir(b.get("name"))
                if not d:
                    return self.no_project(b.get("name"))
                sub = b.get("sub")
                path = os.path.join(d, sub) if sub in SUBFOLDERS else d
                os.makedirs(path, exist_ok=True)
                open_in_finder(path)
                return self.send_json({"ok": True})
            if action == "archive":
                path = archive_project(b.get("name"))
                open_in_finder(path, reveal=True)
                return self.send_json({"ok": True, "file": path, "size": os.path.getsize(path)})
        except FileExistsError as e:
            return self.fail(str(e), 409)
        except FileNotFoundError as e:
            return self.fail(str(e), 404)
        except (ValueError, OSError) as e:
            return self.fail(str(e))
        self.send_error(404)

    def do_DELETE(self):
        if self.path.startswith("/pp/"):
            return self.proxy_pp()
        self.send_error(404)

    # ---------- ProPresenter ----------
    def pp_screens(self):
        """Какво има сега на екраните (панелът „Екрани“). Само чете: PP_SCREENS е целият списък с адреси."""
        if PP_OFF:
            return self.send_json({"ok": False, "error": L("ProPresenter is off (test server)")}, 503)
        host, port = pp_settings()
        out = {"ok": True}
        for k, path in PP_SCREENS.items():
            try:
                with urllib.request.urlopen("http://%s:%d/%s" % (host, port, path), timeout=2) as r:
                    data = r.read().strip()
                out[k] = json.loads(data) if data else None
            except (urllib.error.HTTPError, ValueError):
                out[k] = None                              # едно липсва – другите се виждат
            except OSError as e:
                return self.send_json({"ok": False, "error": L("ProPresenter is not answering: %s") % e}, 502)
        return self.send_json(out)

    def proxy_pp(self):
        if PP_OFF:
            return self.send_json({"ok": False, "error": L("ProPresenter is off (test server)")}, 503)
        host, port = pp_settings()
        target = "http://%s:%d/%s" % (host, port, self.path[len("/pp/"):])
        body = self.read_body() if self.command in ("PUT", "POST") else None
        req = urllib.request.Request(target, data=body, method=self.command)
        if body is not None:
            req.add_header("Content-Type", self.headers.get("Content-Type") or "application/json")
        try:
            with urllib.request.urlopen(req, timeout=3) as r:
                data = r.read()
                code = r.status
                ctype = r.headers.get("Content-Type") or "application/json"
        except urllib.error.HTTPError as e:
            data, code, ctype = e.read(), e.code, "text/plain"
        except Exception as e:
            return self.send_json({"ok": False, "error": L("ProPresenter is not answering (%s:%d): %s") % (host, port, e)}, 502)
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)


class Server(ThreadingHTTPServer):
    # Пултът зарежда двайсетина файла наведнъж. С обичайните 5 чакащи връзки два прозореца, отворени заедно, губеха
    # по някой файл („Не мога да заредя сценария: sendPrompter is not defined“).
    request_queue_size = 128


def make_server(port=PORT):
    os.makedirs(PROJECTS, exist_ok=True)
    return Server(("127.0.0.1", port), Handler)


def main():
    srv = make_server()
    name = current_project_name()       # пренася стария сценарий, ако трябва
    print(L("The console runs at http://localhost:%d  (Ctrl+C to stop)") % PORT, flush=True)
    print(L("Projects: %s · open: “%s”") % (PROJECTS, name), flush=True)
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
