#!/bin/bash
# Builds "Contacts Archiv.app" with its own Node in it, into dist-mac, which must not be there yet.
# Needs a Mac with the command line tools of Xcode. For Macs with an Apple chip, whichever builds it;
# `mac/build.sh x64`: for Intel, to try it out on one (.github/workflows/mac.yml).
set -euo pipefail
CHIP=${1:-arm64}
cd "$(dirname "$0")/.."
NODE=24.24.0
APP="dist-mac/Contacts Archiv.app"
WORK=$(mktemp -d)
mkdir dist-mac
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Helpers" "$APP/Contents/Resources" "$WORK/icon.iconset"

npm run build:archive
cp dist-archive/contacts-archiv.mjs "$APP/Contents/Resources/"
cp mac/Info.plist "$APP/Contents/"

swiftc -O -swift-version 5 -target "${CHIP/x64/x86_64}-apple-macos14.0" mac/*.swift -o "$APP/Contents/MacOS/Contacts Archiv"

name="node-v$NODE-darwin-$CHIP"
curl -fsSL --retry 3 "https://nodejs.org/dist/v$NODE/$name.tar.gz" -o "$WORK/$name.tar.gz"
curl -fsSL --retry 3 "https://nodejs.org/dist/v$NODE/SHASUMS256.txt" -o "$WORK/sums"
(cd "$WORK" && grep " $name.tar.gz$" sums | shasum -a 256 -c -)
tar -xzf "$WORK/$name.tar.gz" -C "$WORK"
cp "$WORK/$name/bin/node" "$APP/Contents/Helpers/node"
cp "$WORK/$name/LICENSE" "$APP/Contents/Resources/node-license.txt"

for px in 16 32 128 256 512; do
  sips -z $px $px public/icons/512.png --out "$WORK/icon.iconset/icon_${px}x${px}.png" >/dev/null
  if [ $px != 512 ]; then sips -z $((px * 2)) $((px * 2)) public/icons/512.png --out "$WORK/icon.iconset/icon_${px}x${px}@2x.png" >/dev/null; fi
done
iconutil -c icns "$WORK/icon.iconset" -o "$APP/Contents/Resources/icon.icns"

# without an account at Apple: signed, but by nobody it knows
codesign --force --sign - "$APP"
codesign --verify --strict "$APP"
ditto -c -k --keepParent "$APP" dist-mac/Contacts-Archiv.zip
