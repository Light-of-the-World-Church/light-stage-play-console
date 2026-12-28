#!/bin/bash
# Снимки на всички екрани на пулта – за одити и за проверка на дизайна след промени.
# Без звук, без ProPresenter, без запис: тестов сървър (порт 8798, SCENKA_PP=off) с КОПИЕ на сценария
# на отворения проект; папките Аудио и Екран се ползват само за четене (връзка, не копие).
# Употреба:  tools/screens.sh [папка]        (по подразбиране backups/снимки/<дата-час>/)
#            tools/screens.sh "" show edit   (само тези снимки)
#            SCENKA_LANG=en tools/screens.sh …  (на английски; иначе – езикът от настройките)
# Имената на снимките са в SHOTS в app/js/main.js (адрес ?test&shot=<име>).
cd "$(dirname "$0")/.." || exit 2
OUT="${1:-backups/снимки/$(date +%Y%m%d-%H%M)}"; shift
NAMES=("$@")
[ ${#NAMES[@]} -eq 0 ] && NAMES=(start show show-run edit edit-item edit-music edit-picture edit-line layer settings help projects files ready tour-intro tour-news)
CHROME="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
[ -x "$CHROME" ] || { echo "Няма Google Chrome"; exit 1; }
DATA="$HOME/Documents/Stage Play Console"; [ -d "$HOME/Documents/Пулт за сценки" ] && DATA="$HOME/Documents/Пулт за сценки"; DATA="${SCENKA_DATA:-$DATA}"
CUR=$(python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1], encoding="utf-8"))["current"])' "$DATA/.пулт.json") || exit 1
SRC="$DATA/Проекти/$CUR"
TMP=$(mktemp -d -t scenka-shots)
trap 'kill $SRV $HP 2>/dev/null; wait $SRV $HP 2>/dev/null; rm -rf "$TMP"' EXIT
mkdir -p "$TMP/data/Проекти/$CUR" "$OUT"
cp "$SRC/сценарий.json" "$TMP/data/Проекти/$CUR/"
[ -f "$DATA/Настройки на програмата.json" ] && cp "$DATA/Настройки на програмата.json" "$TMP/data/"
for d in Аудио Екран; do [ -d "$SRC/$d" ] && ln -s "$SRC/$d" "$TMP/data/Проекти/$CUR/$d"; done
python3 -I -c 'import json,sys; json.dump({"current": sys.argv[2]}, open(sys.argv[1], "w", encoding="utf-8"), ensure_ascii=False)' "$TMP/data/.пулт.json" "$CUR"
PORT=${SHOT_PORT:-8798}
SCENKA_PORT=$PORT SCENKA_DATA="$TMP/data" SCENKA_LEGACY="$TMP/няма" SCENKA_PP=off python3 server.py > "$TMP/server.log" 2>&1 &
SRV=$!
HOLD=${SHOT_HOLD:-8797}
python3 -I tools/shot_hold.py $HOLD >/dev/null 2>&1 &
HP=$!
for i in $(seq 1 40); do curl -s -m 1 "http://127.0.0.1:$PORT/api/show" >/dev/null && break; sleep 0.25; done
# по три наведнъж, всяка снимка в свой Chrome; Chrome снима след „load“; shot_hold.py го задържа, докато пултът не каже „готово“ (до 30 сек). Пазач – 60 сек.
shot() {
  local f; f=$(printf "%s/%02d-%s.png" "$OUT" "$1" "$2")
  "$CHROME" --headless=new --mute-audio --autoplay-policy=no-user-gesture-required --disable-gpu --no-first-run --no-default-browser-check --hide-scrollbars \
    --user-data-dir="$TMP/chrome-$1" --window-size=${SIZE:-1440,900} --timeout=${WAIT:-40000} \
    --screenshot="$f" "http://127.0.0.1:$PORT/?test&shot=$2&hold=$HOLD" >/dev/null 2>&1 &
  local CP=$!; ( sleep 60; kill $CP 2>/dev/null ) >/dev/null 2>&1 & local G=$!
  wait $CP; kill $G 2>/dev/null; wait $G 2>/dev/null
  [ -s "$f" ] && echo "$f" || echo "НЕ СТАНА: $2"
}
n=0; JOBS=()
for name in "${NAMES[@]}"; do
  n=$((n+1)); shot $n "$name" & JOBS+=($!)
  [ ${#JOBS[@]} -ge ${PAR:-3} ] && { wait "${JOBS[@]}"; JOBS=(); }
done
[ ${#JOBS[@]} -gt 0 ] && wait "${JOBS[@]}"
exit 0
