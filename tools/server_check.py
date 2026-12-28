#!/usr/bin/env python3
"""Пускане от иконата (tools/start.sh): върви ли стар сървър?
Стар = няма /api/version (от преди 20.12.2026) или server.py на диска е сменен, откакто сървърът е пуснат.
Изход: 0 – сървърът е от сегашния код (или не върви); 1 – стар и нищо не свири → start.sh го пуска наново;
       2 – стар, но някой прозорец на пулта свири (или не може да се разбере) → не го пипай.
Употреба: python3 -I tools/server_check.py http://127.0.0.1:8765/"""
import json
import sys
import time
import urllib.error
import urllib.request

BUSY = ("running", "fading")
FRESH_SEC = 10            # прозорците казват състоянието си на всеки 2 сек (/api/status)


def decide(version, status, now):
    """version – отговорът на /api/version (None – няма го: стар сървър); status – /api/status (None – не се знае)."""
    if version and version.get("fresh"):
        return 0
    if not isinstance(status, dict):
        return 2
    for st in status.values():
        if isinstance(st, dict) and now - st.get("_seen", 0) < FRESH_SEC and (st.get("transport") in BUSY or st.get("playing")):
            return 2
    return 1


def get(url):
    """JSON от адреса; None при HTTP грешка (напр. 404 – старият сървър няма този адрес)."""
    try:
        with urllib.request.urlopen(url, timeout=2) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError:
        return None


def main(base):
    try:
        version = get(base + "api/version")
    except Exception:
        return 0                                     # не отговаря – start.sh ще пусне нов
    if version and version.get("fresh"):
        return 0
    try:
        status = get(base + "api/status")
    except Exception:
        status = None
    return decide(version, status, time.time())


if __name__ == "__main__":
    sys.exit(main(sys.argv[1] if len(sys.argv) > 1 else "http://127.0.0.1:8765/"))
