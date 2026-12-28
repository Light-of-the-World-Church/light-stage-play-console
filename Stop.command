#!/bin/bash
# Stops the program's server (after the show).
PIDS=$(lsof -tiTCP:8765 -sTCP:LISTEN 2>/dev/null)
if [ -n "$PIDS" ]; then kill $PIDS && echo "The server is stopped."; else echo "The server was not running."; fi
sleep 2
