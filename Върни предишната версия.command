#!/bin/bash
# Двоен клик: връща пулта към версията преди последното обновяване (пита; нищо не трие). После в пулта ⌘R.
cd "$(dirname "$0")" || exit 2
W=$(python3 -I tools/rollback.py status) || { osascript -e 'display alert "Няма запомнена версия" message "Още не е правено обновяване с връщане."' >/dev/null; exit 1; }
B=$(osascript -e 'on run a' -e 'button returned of (display dialog "Да върна ли пулта към версията „" & item 1 of a & "“?" & return & return & "Първо натисни СТОП. Сегашното се пази и може да се върне." buttons {"Отказ", "Само програмата", "Програмата и сценария"} default button 3 with title "Пулт за сценки")' -e 'end run' "$W") || exit 0
case "$B" in
  "Програмата и сценария") R=$(python3 -I tools/rollback.py restore all 2>&1) ;;
  "Само програмата") R=$(python3 -I tools/rollback.py restore program 2>&1) ;;
  *) exit 0 ;;
esac
if [ $? = 0 ]; then M="Готово. В пулта натисни ⌘R."; else M="Не стана: $R"; fi
osascript -e 'on run a' -e 'display dialog (item 1 of a) buttons {"Добре"} default button 1 with title "Пулт за сценки"' -e 'end run' "$M" >/dev/null
