#!/bin/bash
# Stops the program's server (after the show).
# Only the console's own server, and only on its port (SCENKA_PORT, for trials next to a console in use).
PORT="${SCENKA_PORT:-8765}"; FOUND=""; OTHER=""
for P in $(lsof -tiTCP:"$PORT" -sTCP:LISTEN 2>/dev/null); do
  case "$(ps -o command= -p "$P")" in *server.py*) FOUND="$FOUND $P" ;; *) OTHER="$P" ;; esac
done
if [ -n "$FOUND" ]; then kill $FOUND && echo "The server is stopped."; elif [ -n "$OTHER" ]; then echo "Another program is using this port. It was left alone."; else echo "The server was not running."; fi
sleep 2
