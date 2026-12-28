#!/bin/bash
# Double-click: starts the console (the same as its icon on the desktop).
cd "$(dirname "$0")"
tools/start.sh && echo "Done. This window can be closed."
sleep 2
osascript -e 'tell application "Terminal" to close (every window whose name contains "Start.command")' >/dev/null 2>&1 &
exit 0
