#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
v=$(node -p "require('./package.json').version")
base="NKDB-$v-macOS"
out="$PWD/dist/release/$base"
mkdir -p "$out" dist/NKDB.iconset ../out
for size in 16 32 128 256 512; do
  for scale in 1 2; do
    suffix=''; if [[ $scale == 2 ]]; then suffix='@2x'; fi
    sips -z $((size*scale)) $((size*scale)) build/icon.png --out "dist/NKDB.iconset/icon_${size}x${size}$suffix.png" >/dev/null
  done
done
iconutil -c icns dist/NKDB.iconset -o dist/NKDB.icns
node build/mac.mjs
for edition in standard exam; do
  name=NKDB
  if [[ $edition == exam ]]; then name='NKDB Exam'; fi
  app=$(find "dist/$edition-osx" -type d -name "$name.app" -prune | head -1)
  test -n "$app"
  ditto "$app" "$out/$name.app"
  codesign --force --deep --sign - --timestamp=none "$out/$name.app"
done
verify(){
  for name in NKDB 'NKDB Exam'; do
    a="$1/$name.app"
    test -x "$a/Contents/MacOS/$name"
    test -L "$a/Contents/Frameworks/Electron Framework.framework/Versions/Current"
    test -z "$(find -L "$a" -type l -print -quit)"
    codesign -dv "$a" 2>&1 | grep 'Signature=adhoc'
    codesign --verify --deep --strict --verbose=2 "$a"
    plutil -p "$a/Contents/Info.plist" | grep -E 'CFBundleIdentifier|LSMinimumSystemVersion|CFBundleShortVersionString'
    while IFS= read -r -d '' bin; do
      if file "$bin" | grep 'Mach-O' >/dev/null; then
        lipo "$bin" -verify_arch x86_64 arm64
        # otool interprets a trailing (Renderer) as an archive member.
        ln -sfn "$bin" "$RUNNER_TEMP/nkdb-binary"
        otool -L "$RUNNER_TEMP/nkdb-binary" >/dev/null
      fi
    done < <(find "$a" -type f \( -perm -111 -o -name '*.dylib' \) -print0)
    lipo "$a/Contents/MacOS/$name" -archs
  done
}
verify "$out"
echo 'Testing both installed applications'
node build/mac-smoke.cjs "$out"
if [[ "${SMOKE_ONLY:-}" == true ]]; then exit; fi
MAC_MIN=$(/usr/libexec/PlistBuddy -c "Print :LSMinimumSystemVersion" "$out/NKDB.app/Contents/Info.plist")
export MAC_MIN
node build/manuals.cjs "$out"
dmgbuild -s build/dmg.py -D "folder=$out" "NKDB $v" "$out/NKDB-$v.dmg"
mount="$RUNNER_TEMP/nkdb-mount"
hdiutil attach "$out/NKDB-$v.dmg" -readonly -nobrowse -mountpoint "$mount"
trap 'hdiutil detach "$mount" || true' EXIT
test "$(readlink "$mount/Applications")" = /Applications
verify "$mount"
hdiutil detach "$mount"
trap - EXIT
zip="$PWD/../out/$base-Universal.zip"
ditto -c -k --keepParent --norsrc "$out" "$zip"
ditto -x -k "$zip" "$RUNNER_TEMP/unpacked"
check="$RUNNER_TEMP/unpacked/$base"
verify "$check"
python3 build/check-guides.py "$check" "$v"
node build/mac-smoke.cjs "$check"
