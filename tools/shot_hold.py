#!/usr/bin/env python3
"""Помощник на tools/screens.sh: задържа „load“ на страницата, докато пултът не каже, че снимката е готова.

Страницата (?test&shot=<име>&hold=<порт>) зарежда стил от /hold?<име> – той не идва, докато страницата не поиска /ready?<име>
(след като е заредила сценария и е подредила екрана). Chrome снима веднага след „load“ – значи точно навреме.
Ако /ready не дойде до 30 сек, /hold пак отговаря (снима се каквото има).
Употреба: python3 -I tools/shot_hold.py <порт>
"""
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

READY = {}                                     # коя снимка е готова: ?<име> → Event (по няколко снимки наведнъж)
LOCK = threading.Lock()


def event(path):
    with LOCK:
        return READY.setdefault(path.partition("?")[2], threading.Event())


class H(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path.startswith("/ready"):
            event(self.path).set()
            body, ctype = b"ok", "text/plain"
        else:                                   # /hold
            e = event(self.path)
            e.wait(30)
            e.clear()
            body, ctype = b"/* ok */", "text/css"
        self.send_response(200)
        self.send_header("Content-Type", ctype)
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), H).serve_forever()
