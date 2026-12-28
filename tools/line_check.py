#!/usr/bin/env python3
"""Изиграва целия сценарий тихо (фалшив часовник, без звук, без ProPresenter) и описва всяка стъпка: стената, звуците и силата им.

    python3 -I tools/line_check.py <сценарий.json>                       печата реда
    python3 -I tools/line_check.py <сценарий.json> --save <еталон.txt>   записва го (само нов файл)
    python3 -I tools/line_check.py <сценарий.json> --ref <еталон.txt>    сравнява; код 1 при разлика

Сценарият и аудиото само се четат. Работи върху временно копие на програмата. Порт: SCENKA_TEST_PORT (8786)."""
import difflib, json, os, re, shutil, subprocess, sys, tempfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MARK = "  /* ---------- пускане ---------- */\n"
JS = """  test('ЦЯЛАТА СЦЕНКА', async () => {
    show = %s; const DD = %s; Object.assign(durations, DD); media.push(...Object.keys(DD).map(path => ({ path, name: path })));
    normalize(); show.settings.pp.enabled = true; sel.cue = 0; renderAll();
    const log = [], its = show.cues.flatMap(c => c.items), m0 = window.__ppMock; let pl = null, stop = false, n = ppCalls.length, wall = '—', w0 = null, s0 = null, c0 = -1, t0 = 0, stuck = 0;
    window.__ppMock = (p, o) => { ppCalls.push(p); if (/trigger/.test(p)) { pl = p.split('/')[4]; stop = false; } if (/presentation.(pause|play)$/.test(p)) stop = /pause$/.test(p); return Promise.resolve(/transport.*current/.test(p) ? { is_playing: !stop, uuid: pl } : {}); };
    const wallName = p => { const it = its.find(i => i.type === 'pp' && i.target && p.includes(i.target)); return it ? it.targetName : p; };
    const wait = async k => { for (; k > 0; k--) { tick(100); await flush(); } };
    try {
      setMode('show'); pick(0); goNext();
      for (let k = 0; k < 20000; k++) {
        await wait(1);
        for (; n < ppCalls.length; n++) { if (/media.playlist.*trigger/.test(ppCalls[n])) wall = wallName(ppCalls[n]); else if (/clear.layer.media/.test(ppCalls[n])) wall = 'черно'; }
        if (live.cue !== c0) { c0 = live.cue; t0 = performance.now(); w0 = s0 = null; log.push('СТЪПКА ' + (c0 + 1) + ' ' + show.cues[c0].name); }
        const rel = (performance.now() - t0) / 1000, sn = [...playing].filter(p => !p.stopping && !p.el.paused).map(p => ((p.item && (p.item.label || p.item.targetName)) || p.file) + (p.item ? ' ×' + itemVol(p.item).toFixed(2) + (p.item.mute ? ' заглушен' : '') : '')).join(' + ') || 'тишина';
        if (wall !== w0 || sn !== s0) { w0 = wall; s0 = sn; log.push('  ' + rel.toFixed(1) + ' | ' + wall + ' | ' + sn); }
        if (rel > Math.max(5, Math.min(300, Math.max(stepLen(show.cues[c0]), ...show.cues[c0].items.filter(i => i.type === 'audio' && !i.loop && !isCarry(layerOf(i))).map(i => (i.start || 0) + Math.min(300, DD[i.file] || 0)))) + 3)) {
          if (c0 >= show.cues.length - 1) break;
          log.push('  GO'); const was = c0; goNext(); if (live.cue === was && ++stuck > 20) { log.push('НЕ МИНАВА НАТАТЪК'); break; }
        }
      }
      stopPressed(); await wait(40); stopPressed(); await wait(10); rewindShow(); await wait(10);
      log.push('В НАЧАЛОТО: ' + (ppCalls.slice(n).some(p => /clear.layer.media/.test(p)) ? 'черно' : 'стената остава') + ', СЛЕДВА ' + (standbyIdx() + 1), 'ЛИПСВА: ' + JSON.stringify(readiness()).slice(0, 400));
    } finally { window.__ppMock = m0; }
    throw new Fail('\\n@@' + log.join('\\n@@') + '\\n@@КРАЙ');
  });
"""


def line(show_file):
    s = json.load(open(show_file, encoding="utf-8")); base = os.path.join(os.path.dirname(os.path.abspath(show_file)), "Аудио"); D = {}
    base = os.environ.get("SCENKA_AUDIO", base)
    for f in sorted({i.get(k) for c in s["cues"] for i in c["items"] for k in ("file", "backup", "snd") if i.get(k)}):
        o = subprocess.run(["afinfo", os.path.join(base, f)], capture_output=True, text=True).stdout
        m = re.search(r"estimated duration: ([\d.]+)", o)
        if m: D[f] = float(m.group(1))
        else: print("не се чете:", f)
    tmp = tempfile.mkdtemp(prefix="scenka-line-")
    try:
        shutil.copytree(ROOT, os.path.join(tmp, "p"), ignore=shutil.ignore_patterns("backups", "__pycache__", "server.log", "стари файлове*"))
        t = os.path.join(tmp, "p", "tests", "app_tests.js"); src = open(t, encoding="utf-8").read(); assert src.count(MARK) == 1
        js = JS.replace("%s", json.dumps(s, ensure_ascii=False), 1); k = js.index("const DD = %s"); js = js[:k] + js[k:].replace("%s", json.dumps(D, ensure_ascii=False), 1)
        open(t, "w", encoding="utf-8").write(src.replace(MARK, js + MARK))
        env = dict(os.environ, SCENKA_TEST_ONLY="ЦЯЛАТА СЦЕНКА", SCENKA_TEST_PORT=os.environ.get("SCENKA_TEST_PORT", "8786"), SCENKA_TEST_VT="120000")
        env.pop("SCENKA_DATA", None)
        o = subprocess.run(["taskpolicy", "-b", "nice", "-n", "19", "tools/run_tests.sh"], cwd=os.path.join(tmp, "p"), capture_output=True, text=True, env=env).stdout
    finally:
        shutil.rmtree(tmp, ignore_errors=True)
    L = [x.split("@@", 1)[1] for x in o.splitlines() if "@@" in x]
    if not L or L[-1] != "КРАЙ": sys.exit("Не се изигра докрай:\n" + o[-1500:])
    return L[:-1]


def main(a):
    if not a or a[0].startswith("-"): sys.exit(__doc__)
    L = line(a[0])
    if "--save" in a:
        with open(a[a.index("--save") + 1], "x", encoding="utf-8") as f: f.write("\n".join(L) + "\n")
        print("Записано:", len([x for x in L if x.startswith("СТЪПКА")]), "стъпки")
    elif "--ref" in a:
        R = open(a[a.index("--ref") + 1], encoding="utf-8").read().splitlines(); d = list(difflib.unified_diff(R, L, "еталон", "сега", lineterm="", n=1))
        print("\n".join(d) if d else "Същото като еталона: %d стъпки" % len([x for x in L if x.startswith("СТЪПКА")])); return 1 if d else 0
    else: print("\n".join(L))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
