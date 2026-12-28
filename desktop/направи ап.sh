#!/bin/bash
# Сглобява „Пулт за пиеси“ (Stage Play Console) като отделен ап от готов Electron.app.
# Употреба: "направи ап.sh" <път до Electron.app> <нов .app> <папка на програмата>
set -e
HERE="$(cd "$(dirname "$0")" && pwd)"; SRC="$1"; DEST="$2"; ROOT="$3"; NAME="$(basename "$DEST" .app)"     # апът се казва като файла си
[ -d "$SRC" ] && [ -n "$DEST" ] && [ -f "$ROOT/tools/start.sh" ] || { echo "липсва Electron.app, име на апа или папка на програмата"; exit 2; }
[ -e "$DEST" ] && { echo "вече има: $DEST"; exit 3; }
ditto "$SRC" "$DEST"
C="$DEST/Contents"; P="$C/Info.plist"; PB=/usr/libexec/PlistBuddy
rm "$C/Resources/default_app.asar" "$C/Resources/electron.icns"
mkdir "$C/Resources/app"; cp "$HERE/code/main.js" "$HERE/code/package.json" "$C/Resources/app/"
python3 -I -c 'import json,sys; json.dump({"root":sys.argv[1]},open(sys.argv[2],"w",encoding="utf-8"),ensure_ascii=False)' "$ROOT" "$C/Resources/app/config.json"
cp "$HERE/code/icon.icns" "$C/Resources/icon.icns"
set_() { $PB -c "Set :$1 $2" "$P" 2>/dev/null || $PB -c "Add :$1 string $2" "$P"; }
set_ CFBundleName "$NAME"; set_ CFBundleDisplayName "$NAME"; set_ CFBundleIdentifier local.pult-za-scenki
set_ CFBundleIconFile icon.icns; set_ LSApplicationCategoryType public.app-category.music
set_ CFBundleShortVersionString 1.0.0; set_ CFBundleVersion 1.0.0
set_ NSMicrophoneUsageDescription "Само за имената на звуковите изходи. Нищо не се записва."
set_ NSDocumentsFolderUsageDescription "Програмата и проектите на пулта са в папка „Документи“."
for K in ElectronAsarIntegrity NSCameraUsageDescription NSBluetoothAlwaysUsageDescription NSBluetoothPeripheralUsageDescription NSAudioCaptureUsageDescription; do $PB -c "Delete :$K" "$P" 2>/dev/null || true; done
codesign --force --deep --sign - "$DEST" 2>&1 | tail -1
codesign --verify --deep --strict "$DEST" && echo "Готово: $DEST"
