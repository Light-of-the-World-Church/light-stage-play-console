#!/bin/bash
# Спира сървъра на програмата (след представлението).
PIDS=$(lsof -tiTCP:8765 -sTCP:LISTEN 2>/dev/null)
if [ -n "$PIDS" ]; then kill $PIDS && echo "Сървърът е спрян."; else echo "Сървърът не работеше."; fi
sleep 2
