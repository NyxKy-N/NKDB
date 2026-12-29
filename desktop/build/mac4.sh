#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)" == Darwin && "$GITHUB_ACTIONS" == true ]]
v=$(node -p "require('../next/src-tauri/tauri.conf.json').version")
base="NKDB-$v-macOS"
stage=$(mktemp -d "$RUNNER_TEMP/nkdb-stage.XXXXXXXX")
out="$stage/$base"
export NKDB_VERSION="$v" MAC_MIN="$MACOSX_DEPLOYMENT_TARGET" NKDB_SIGNED=no
mkdir -p "$out" ../out

node build/reader4.mjs
reader=$(find "$PWD/dist/reader-universal" -name Electron.app -type d -prune)
test -x "$reader/Contents/MacOS/Electron"
codesign --force --deep --sign - --timestamp=none "$reader"

for name in NKDB 'NKDB Exam'; do
  (
    cd ../next
    # Tauri copies resource trees without preserving Electron's framework
    # symlinks. Replace the Windows resource map and insert the reader via ditto.
    config=$(node -e '
      const edition=process.argv[1]==="NKDB"?{}:require("./src-tauri/tauri.exam.conf.json")
      console.log(JSON.stringify({...edition,bundle:{resources:[],macOS:{minimumSystemVersion:process.env.MAC_MIN}}}))
    ' "$name")
    npm run tauri -- build --target universal-apple-darwin --bundles app --config "$config"
  )
  app="$out/$name.app"
  ditto "../next/src-tauri/target/universal-apple-darwin/release/bundle/macos/$name.app" "$app"
  mkdir -p "$app/Contents/Resources/reader"
  ditto "$reader" "$app/Contents/Resources/reader/Electron.app"
  codesign --force --sign - --timestamp=none "$app"
done

verify() {
  local name app helper exe bin
  for name in NKDB 'NKDB Exam'; do
    app="$1/$name.app"
    helper="$app/Contents/Resources/reader/Electron.app"
    exe=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")
    test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$app/Contents/Info.plist")" = "$v"
    test -x "$app/Contents/MacOS/$exe"
    test -x "$helper/Contents/MacOS/Electron"
    test -L "$helper/Contents/Frameworks/Electron Framework.framework/Versions/Current"
    test -z "$(find -L "$app" -type l -print -quit)"
    codesign -dv "$app" 2>&1 | grep 'Signature=adhoc'
    codesign --verify --deep --strict "$app"
    codesign --verify --deep --strict "$helper"
    lipo "$app/Contents/MacOS/$exe" -verify_arch x86_64 arm64
    while IFS= read -r -d '' bin; do
      if file "$bin" | grep 'Mach-O' >/dev/null; then
        lipo "$bin" -verify_arch x86_64 arm64
        ln -sfn "$bin" "$RUNNER_TEMP/nkdb-binary"
        otool -L "$RUNNER_TEMP/nkdb-binary" >/dev/null
      fi
    done < <(find "$helper" -type f \( -perm -111 -o -name '*.dylib' \) -print0)
  done
}
verify "$out"
node build/manuals.cjs "$out"
dmgbuild -s build/dmg.py -D "folder=$out" "NKDB $v" "$out/NKDB-$v.dmg"
mount="$stage/nkdb-mount"
hdiutil attach "$out/NKDB-$v.dmg" -readonly -nobrowse -mountpoint "$mount"
trap 'hdiutil detach "$mount" || true' EXIT
test "$(readlink "$mount/Applications")" = /Applications
verify "$mount"
hdiutil detach "$mount"
trap - EXIT
zip="$PWD/../out/$base-Universal.zip"
ditto -c -k --keepParent --norsrc "$out" "$zip"
ditto -x -k "$zip" "$stage/unpacked"
check="$stage/unpacked/$base"
verify "$check"
python3 build/check-guides.py "$check" "$v"
if [[ -n "${NKDB_MAC_PREVIOUS_ZIP:-}" ]]; then
  python3 build/test-mac-upgrade.py "$NKDB_MAC_PREVIOUS_ZIP" "$zip"
else
  python3 build/check-mac4.py "$check"
fi
