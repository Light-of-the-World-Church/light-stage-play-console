#!/bin/bash
# Пуска всички тестове: сървъра (Python), сценария на отворения проект и пулта (в Chrome без прозорец).
# Нищо не се записва в истинските проекти (тестовият сървър е с временна папка с проекти),
# нищо не звучи, ProPresenter не получава команди, Finder не се отваря.
# Употреба:  tools/run_tests.sh          (от папката на проекта)
#            SCENKA_TEST_ONLY="Екран|Видео" – само тези проверки на пулта; SCENKA_TEST_ONLY=@екран – само собственият екран (част 3)
cd "$(dirname "$0")/.." || exit 2
FAIL=0
TMP=$(mktemp -d -t scenka-tests)
trap 'kill $SRV $PY_KILL $HOLD_SRV 2>/dev/null; wait 2>/dev/null; rm -rf "$TMP"' EXIT

# Трите части вървят едновременно (всяка пише във файл), а се показват подред.
PY=0
if [ -z "$SCENKA_TEST_ONLY" ]; then python3 -m unittest discover -s tests -p 'test_*.py' > "$TMP/py.txt" 2>&1 & PY=$!; PY_KILL=$PY; fi
python_part() {
  echo "== 1. Сървър и данни (Python) =="
  if [ $PY = 0 ]; then echo "(само част от тестовете на пулта: $SCENKA_TEST_ONLY)"; else wait $PY || FAIL=1; cat "$TMP/py.txt"; fi
  echo
  echo "== 2. Пулт (Chrome без прозорец, без звук) =="
}
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
if [ ! -x "$CHROME" ]; then python_part; echo "Няма Google Chrome – пропускам тестовете на пулта"; exit 1; fi
ONLY=$(python3 -I -c 'import os,urllib.parse as u; o=os.environ.get("SCENKA_TEST_ONLY",""); print("&only="+u.quote(o,safe="") if o else "")')
PORT=${SCENKA_TEST_PORT:-8799}      # друг порт – само за няколко проверки едновременно (всяка в свое копие)
mkdir -p "$TMP/data/Проекти/Тест/Аудио"
cp -R tests/екран "$TMP/data/Проекти/Тест/Екран"      # картини и видео за собствения екран
printf '{"title": "Тест", "settings": {}, "cues": []}' > "$TMP/data/Проекти/Тест/сценарий.json"
printf '{"current": "Тест"}' > "$TMP/data/.пулт.json"
SCENKA_PORT=$PORT SCENKA_DATA="$TMP/data" SCENKA_LEGACY="$TMP/няма" SCENKA_PP=off SCENKA_LANG=bg \
  python3 server.py > "$TMP/server.log" 2>&1 &
SRV=$!
for i in $(seq 1 40); do curl -s -m 1 "http://127.0.0.1:$PORT/api/show" >/dev/null && break; sleep 0.25; done
# Браузърът понякога увисва още при отваряне (много браузъри наведнъж). Затова има срок и втори опит,
# но само когато изобщо няма резултат: неуспешен тест никога не се повтаря.
run_chrome() {
  local LNG=$1 TRY
  for TRY in 1 2; do
    perl -e 'alarm shift; exec @ARGV' "${SCENKA_TEST_LIMIT:-100}" "$CHROME" --headless=new --mute-audio --disable-gpu --no-first-run --no-default-browser-check \
      --user-data-dir="$TMP/chrome-$LNG-$TRY" --window-size=1600,1000 --virtual-time-budget=${SCENKA_TEST_VT:-60000} \
      --dump-dom "http://127.0.0.1:$PORT/?test=run&lang=$LNG$ONLY" > "$TMP/dom-$LNG.html" 2> "$TMP/chrome-$LNG.log"
    grep -q 'id="testResult"' "$TMP/dom-$LNG.html" && return
    echo "($LNG: браузърът не даде резултат, опит $TRY от 2)" >> "$TMP/tries-$LNG.txt"
  done
}
# Собственият екран: истинският прозорец с истински картини и видео, в истинско време (около 20 сек). Краят – от tools/shot_hold.py.
WALL=""; [ -z "$ONLY" ] || [ "$SCENKA_TEST_ONLY" = "@екран" ] && WALL=1
if [ -n "$WALL" ]; then
  python3 -I tools/shot_hold.py $((PORT + 100)) > /dev/null 2>&1 & HOLD_SRV=$!
  perl -e 'alarm shift; exec @ARGV' 60 "$CHROME" --headless=new --mute-audio --disable-gpu --no-first-run --no-default-browser-check --autoplay-policy=no-user-gesture-required \
    --user-data-dir="$TMP/chrome-wall" --window-size=1300,1200 --timeout=50000 --dump-dom "http://127.0.0.1:$PORT/tests/wall_test.html?hold=$((PORT + 100))" > "$TMP/dom-wall.html" 2> "$TMP/chrome-wall.log" & CH_wall=$!
fi
for LNG in bg en; do         # пултът на български (всички проверки) и на английски (език, дължини, ширини)
[ -n "$ONLY" ] && [ $LNG = en ] && [ -z "$SCENKA_TEST_EN" ] && continue
[ "$SCENKA_TEST_ONLY" = "@екран" ] && continue
run_chrome $LNG & eval "CH_$LNG=$!"
done
python_part
for LNG in bg en wall; do
[ $LNG = wall ] && [ -n "$WALL" ] && { echo; echo "== 3. Собственият екран (истински картини и видео, без звук) =="; }
P=CH_$LNG; [ -n "${!P}" ] || continue
wait "${!P}"; [ $LNG = wall ] || echo "-- $LNG"; cat "$TMP/tries-$LNG.txt" 2>/dev/null
python3 - "$TMP/dom-$LNG.html" <<'EOF' || FAIL=1
import html, re, sys
dom = open(sys.argv[1], encoding="utf-8", errors="replace").read()
m = re.search(r'<pre id="testResult"[^>]*>(.*?)</pre>', dom, re.S)
if not m:
    print("Тестовете на пулта не завършиха (няма резултат). Провери с http://127.0.0.1:8765/?test=run")
    sys.exit(1)
text = html.unescape(m.group(1))
print(text)
sys.exit(0 if "RESULT: PASS" in text else 1)
EOF
done
echo
if [ $FAIL = 0 ]; then echo "✓ $([ -n "$ONLY" ] && echo "ИЗБРАНИТЕ" || echo "ВСИЧКИ") ТЕСТОВЕ МИНАХА"; else echo "✗ ИМА НЕУСПЕШНИ ТЕСТОВЕ"; fi
exit $FAIL
