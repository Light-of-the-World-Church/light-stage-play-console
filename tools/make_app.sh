#!/bin/bash
# Прави (или прави наново) иконата „Пулт за пиеси“ (Stage Play Console) на десктопа.
# Иконата пуска tools/start.sh от ТАЗИ папка – ако папката на програмата се премести, пусни скрипта пак.
# Без Xcode: ползва само osacompile, Python и Chrome (за картинката tools/icon/icon.svg).
set -e
cd "$(dirname "$0")/.."
ROOT="$PWD"
APP_NAME="$(python3 -B -I -c 'import sys; sys.path.insert(0, sys.argv[1]); import server; print({"bg": "Пулт за пиеси"}.get(server.current_lang(), "Stage Play Console"))' "$ROOT")"      # на езика на програмата
DEST="${1:-$HOME/Desktop}/$APP_NAME.app"
TMP=$(mktemp -d -t scenka-app)
trap 'rm -rf "$TMP"' EXIT

# 1. картинката в няколко размера (Chrome без прозорец) → .icns (tools/icon/make_icns.py, без sips)
PNGS=()
for N in 1024 512 256 128 64 32; do
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --no-first-run \
    --user-data-dir="$TMP/chrome" --hide-scrollbars --default-background-color=00000000 --window-size=$N,$N \
    --screenshot="$TMP/icon-$N.png" "file://$ROOT/tools/icon/icon.html#$N" >/dev/null 2>&1
  PNGS+=("$TMP/icon-$N.png")
done
python3 -I "$ROOT/tools/icon/make_icns.py" "$TMP/applet.icns" "${PNGS[@]}"

# 2. малка програма (AppleScript), която пуска tools/start.sh
cat > "$TMP/launcher.applescript" <<EOF
-- $APP_NAME: пуска сървъра на пулта и отваря прозореца му в Chrome
do shell script "/bin/bash " & quoted form of "$ROOT/tools/start.sh" & " >/dev/null 2>&1"
EOF
osacompile -o "$TMP/$APP_NAME.app" "$TMP/launcher.applescript"
cp "$TMP/applet.icns" "$TMP/$APP_NAME.app/Contents/Resources/applet.icns"
/usr/libexec/PlistBuddy -c "Set :CFBundleName $APP_NAME" "$TMP/$APP_NAME.app/Contents/Info.plist" 2>/dev/null || true
# подпис наново (иначе macOS вижда „променена“ програма след смяната на иконата)
codesign --force --deep --sign - "$TMP/$APP_NAME.app" >/dev/null 2>&1

# 3. на мястото (старата икона, ако има, се подменя)
if [ -e "$DEST" ]; then mv "$DEST" "$TMP/old.app"; fi
mv "$TMP/$APP_NAME.app" "$DEST"
touch "$DEST"
echo "Готово: $DEST"
