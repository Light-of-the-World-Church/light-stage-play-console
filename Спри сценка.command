#!/bin/bash
# Спира сървъра на програмата (след представлението).
# Само сървъра на пулта и само на неговия порт (SCENKA_PORT – за проба до пулт, който се ползва).
PORT="${SCENKA_PORT:-8765}"; FOUND=""; OTHER=""
for P in $(lsof -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null); do
  case "$(ps -o command= -p "$P")" in *server.py*) FOUND="$FOUND $P" ;; *) OTHER="$P" ;; esac
done
if [ -n "$FOUND" ]; then kill $FOUND && echo "Сървърът е спрян."; elif [ -n "$OTHER" ]; then echo "На този порт работи друга програма. Не е пипана."; else echo "Сървърът не работеше."; fi
sleep 2
