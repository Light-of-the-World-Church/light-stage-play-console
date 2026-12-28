#!/bin/bash
# Двоен клик: пуска пулта (същото като иконата „Пулт за сценки“ на десктопа).
cd "$(dirname "$0")"
tools/start.sh && echo "Готово. Този прозорец може да се затвори."
sleep 2
osascript -e 'tell application "Terminal" to close (every window whose name contains "Старт сценка")' >/dev/null 2>&1 &
exit 0
