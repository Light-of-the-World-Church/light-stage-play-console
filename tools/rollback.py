#!/usr/bin/env python3
"""Бързо връщане към версията преди последното обновяване: програмата и сценарият на отворения проект.

    python3 -I tools/rollback.py save "какво предстои"     преди обновяване: пълно копие + запомня накъде се връща
    python3 -I tools/rollback.py status                     какво е запомнено
    python3 -I tools/rollback.py restore [program|all]      връща (all – и сценария); преди това пази сегашното

Нищо не трие: сегашното първо се копира в backups/code/ и в „Резервни копия“ на проекта, после старите файлове се записват отгоре.
Двоен клик: „Върни предишната версия.command“ (пита). После в пулта ⌘R.
SCENKA_DATA – друга папка с проекти (за тестовете).
"""
import datetime
import hashlib
import json
import os
import shutil
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OLD_HOME, NEW_HOME = (os.path.expanduser("~/Documents/" + n) for n in ("Пулт за сценки", "Stage Play Console"))     # виж server.py: home_folder
DATA = os.environ.get("SCENKA_DATA") or (NEW_HOME if os.path.isdir(NEW_HOME) and not os.path.isdir(OLD_HOME) else OLD_HOME)
STATE = os.path.join(ROOT, "backups", "връщане.json")
SCRIPT = "сценарий.json"


def now():
    return datetime.datetime.now().strftime("%Y-%m-%d %H-%M-%S")


def parts():
    """Кое е програмата: папките с код и файловете най-горе (без копия и дневници)."""
    for n in sorted(os.listdir(ROOT)):
        p = os.path.join(ROOT, n)
        if n in ("app", "tests", "tools", "docs") or (os.path.isfile(p) and n.endswith((".py", ".md", ".command"))):
            yield n


def md5(p):
    with open(p, "rb") as f:
        return hashlib.md5(f.read()).hexdigest()


def copy_program(dst):
    os.makedirs(dst)
    for n in parts():
        s, d = os.path.join(ROOT, n), os.path.join(dst, n)
        shutil.copytree(s, d, ignore=shutil.ignore_patterns("__pycache__", ".DS_Store")) if os.path.isdir(s) else shutil.copy2(s, d)


def files(base):
    for r, _, fs in os.walk(base):
        for f in fs:
            yield os.path.relpath(os.path.join(r, f), base)


def project_dir():
    with open(os.path.join(DATA, ".пулт.json"), encoding="utf-8") as f:
        return os.path.join(DATA, "Проекти", json.load(f)["current"])


def copy_script(proj, label):
    d = os.path.join(proj, "Резервни копия")
    os.makedirs(d, exist_ok=True)
    dst = os.path.join(d, "show-%s-%s.json" % (datetime.datetime.now().strftime("%Y%m%d-%H%M%S"), label.replace(" ", "-")))   # вижда се и в „Версии“
    shutil.copy2(os.path.join(proj, SCRIPT), dst)
    return dst


def save(label):
    dst = os.path.join(ROOT, "backups", "code", "%s – преди %s" % (now(), label))
    copy_program(dst)
    bad = [f for f in files(dst) if md5(os.path.join(dst, f)) != md5(os.path.join(ROOT, f))]
    if bad:
        raise SystemExit("Копието не съвпада: " + ", ".join(bad[:5]))
    proj = project_dir()
    st = {"at": now(), "label": label, "code": dst, "project": proj, "script": copy_script(proj, "преди " + label)}
    with open(STATE, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, indent=1)
    return st


def state():
    with open(STATE, encoding="utf-8") as f:
        return json.load(f)


def write_over(src, dst):
    """Записва файла наведнъж (през временен до него) – прекъсване не оставя половин файл."""
    os.makedirs(os.path.dirname(dst), exist_ok=True)
    tmp = dst + ".връщане"
    shutil.copy2(src, tmp)
    os.replace(tmp, dst)


def restore(what="all"):
    st = state()
    if not os.path.isfile(os.path.join(st["code"], "server.py")) or not os.path.isfile(os.path.join(st["code"], "app", "index.html")):
        raise SystemExit("Копието го няма: " + st["code"])
    if what == "all":
        with open(st["script"], encoding="utf-8") as f:
            json.load(f)                                        # повреден сценарий не се връща
    copy_program(os.path.join(ROOT, "backups", "code", now() + " – преди връщане"))
    if what == "all":
        copy_script(st["project"], "преди връщане")
    n = 0
    for f in files(st["code"]):
        s, d = os.path.join(st["code"], f), os.path.join(ROOT, f)
        if not os.path.isfile(d) or md5(s) != md5(d):
            write_over(s, d)
            n += 1
    if what == "all":
        write_over(st["script"], os.path.join(st["project"], SCRIPT))
    return n


if __name__ == "__main__":
    a = sys.argv[1:] or ["status"]
    if a[0] == "save" and len(a) > 1:
        print("Запомнено: " + save(a[1])["code"])
    elif a[0] == "restore":
        print("Върнати файлове: %d" % restore(a[1] if len(a) > 1 else "all"))
    elif a[0] == "status" and os.path.isfile(STATE):
        s = state()
        print("Преди %s (%s)" % (s["label"], s["at"]))
    elif a[0] == "status":
        print("Няма запомнена версия")
        sys.exit(1)
    else:
        print(__doc__)
        sys.exit(2)
