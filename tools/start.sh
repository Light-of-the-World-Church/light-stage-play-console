#!/bin/bash
# Пуска пулта: сървъра (ако не работи) и отделен прозорец на Chrome само за пулта.
# Ползва се от иконата „Пулт за сценки“ на десктопа и от „Старт сценка.command“.
# Проектите са в ~/Documents/Пулт за сценки/Проекти (виж server.py).
cd "$(dirname "$0")/.." || exit 2
PORT=${SCENKA_PORT:-8765}           # SCENKA_PORT – само за проба на друг порт
URL="http://127.0.0.1:$PORT/"
LOG="$PWD/server.log"
# say <English> <български> – на езика на пулта (настройките на програмата; server.py: current_lang)
say() { if [ "$(PYTHONDONTWRITEBYTECODE=1 /usr/bin/env python3 -c 'import server; print(server.current_lang())' 2>/dev/null)" = bg ]; then echo "$2"; else echo "$1"; fi; }
alert() { osascript -e 'on run a' -e 'display alert (item 1 of a) message (item 2 of a) as warning' -e 'end run' "$1" "$2" >/dev/null 2>&1; }

# Програмата е обновена, а сървърът върви стария код? – пусни го наново, ако в момента нищо не свири
if curl -s -m 1 "${URL}api/projects" >/dev/null; then
  /usr/bin/env python3 -I tools/server_check.py "$URL"; ST=$?
  if [ "$ST" = 1 ]; then
    echo "$(date '+%F %T') сървърът е стар – пуска се наново" >> "$LOG"
    PIDS=$(lsof -tiTCP:$PORT -sTCP:LISTEN 2>/dev/null)
    [ -n "$PIDS" ] && kill $PIDS
    for i in $(seq 1 40); do curl -s -m 1 "${URL}api/projects" >/dev/null || break; sleep 0.25; done
  elif [ "$ST" = 2 ]; then
    alert "$(say "The console’s server is old" "Сървърът на пулта е стар")" "$(say "The program has been updated, but the console is playing right now, so the server was not restarted. Close the console and open it again from its icon after the show." "Програмата е обновена, но пултът свири в момента, затова сървърът не е пуснат наново. Затвори пулта и го отвори пак от иконата след представлението.")" &
  fi
fi

if ! curl -s -m 1 "${URL}api/projects" >/dev/null; then
  nohup /usr/bin/env python3 server.py >> "$LOG" 2>&1 &
  for i in $(seq 1 60); do curl -s -m 1 "${URL}api/projects" >/dev/null && break; sleep 0.25; done
fi
if ! curl -s -m 1 "${URL}api/projects" >/dev/null; then
  alert "$(say "The console did not start" "Пултът не тръгна")" "$(say "The server is not answering. Details are in the file server.log in the program’s folder." "Сървърът не отговаря. Подробности има във файла server.log в папката на програмата.")"
  exit 1
fi

# Отделен профил на Chrome само за пулта: без разширения, таймерите не заспиват във фонов режим,
# звукът може да тръгне веднага. Там веднъж се разрешава „микрофон“, за да вижда пултът имената
# на аудио изходите и сам да избира Studio 24c.
[ -n "$SCENKA_NO_BROWSER" ] && { echo "сървърът е готов (без прозорец)"; exit 0; }   # за проверка
PROFILE="$HOME/Library/Application Support/Scenka-Chrome"
open -na "Google Chrome" --args --user-data-dir="$PROFILE" --app="$URL" --no-first-run --no-default-browser-check \
  --autoplay-policy=no-user-gesture-required --disable-background-timer-throttling \
  --disable-renderer-backgrounding --disable-backgrounding-occluded-windows
exit 0
