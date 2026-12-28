#!/usr/bin/env python3
"""Мутационна проверка: доказва, че тестовете наистина пазят дадено поведение.

За всяка мутация: чупи кода по един точно описан начин → пуска tools/run_tests.sh → връща оригинала
(проверява с md5, че файлът е същият байт по байт). Мутацията трябва да е „ХВАНАТА“ (тестовете падат).
„НЕ Е ХВАНАТА“ значи: поведението не е защитено – добави тест.

Употреба (от папката на програмата):
    python3 -I tools/mutate.py tests/мутации/<набор>.json          # всички мутации от набора
    python3 -I tools/mutate.py tests/мутации/<набор>.json 3 7      # само №3 и №7

SCENKA_TEST_ONLY="Екран|Видео" – само тези тестове (бързо; нехванатата после – с всички).
SCENKA_TEST_PORT=8781 – няколко набора едновременно, всеки в свое копие на програмата.

Наборът е JSON списък: [{"file": "app/js/x.js", "old": "точен текст", "new": "счупен текст", "why": "какво пази"}].
„old“ трябва да се среща ТОЧНО веднъж във файла. Наборите се пазят в tests/мутации/ – растат заедно с програмата.
"""
import hashlib
import json
import os
import subprocess
import sys
import time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def md5(b):
    return hashlib.md5(b).hexdigest()


def run_tests():
    # stderr също: unittest пише „FAILED“ там (без него падналите Python тестове не се виждаха)
    out = subprocess.run(["tools/run_tests.sh"], cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=600).stdout
    res = [l for l in out.splitlines() if l.startswith("RESULT")]
    py_fail = "FAILED" in out or "Error" in out.split("== 2.")[0] if "== 2." in out else False
    fails = [l.strip()[2:] for l in out.splitlines() if l.startswith("✗ ") and "ИМА" not in l]
    # два реда: пултът на български и на английски; стига единият да падне
    return (next((r for r in res if "PASS" not in r), res[0]) if res else "НЯМА РЕЗУЛТАТ"), fails, py_fail


def main():
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    muts = json.load(open(os.path.join(ROOT, sys.argv[1]) if not os.path.isabs(sys.argv[1]) else sys.argv[1], encoding="utf-8"))
    only = {int(x) for x in sys.argv[2:]}
    caught = missed = 0
    t0 = time.time()
    for k, m in enumerate(muts, 1):
        if only and k not in only:
            continue
        p = os.path.join(ROOT, m["file"])
        orig = open(p, "rb").read()
        s = orig.decode("utf-8")
        n = s.count(m["old"])
        if n != 1:
            print("%2d  ⚠ ПРОПУСНАТА (текстът се среща %d пъти) – %s" % (k, n, m["why"]))
            missed += 1
            continue
        try:
            open(p, "w", encoding="utf-8").write(s.replace(m["old"], m["new"]))
            res, fails, py_fail = run_tests()
        finally:
            open(p, "wb").write(orig)
        assert md5(open(p, "rb").read()) == md5(orig), "ФАЙЛЪТ НЕ Е ВЪРНАТ: " + p
        ok = "PASS" not in res or py_fail
        caught += ok
        missed += not ok
        print("%2d  %s  %-44s %s  %s" % (k, "ХВАНАТА    " if ok else "НЕ Е ХВАНАТА", m["why"][:44], res.replace("RESULT: ", ""),
                                      "; ".join(f[:50] for f in fails[:2])))
    print("\nХванати: %d · нехванати: %d · %.0f сек" % (caught, missed, time.time() - t0))
    sys.exit(1 if missed else 0)


if __name__ == "__main__":
    main()
