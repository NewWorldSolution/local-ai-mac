#!/bin/bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
out="$PWD/build/Local AI Mac.app"
if [ -e "$out" ]; then
    echo "An earlier build exists. Move it out of build/ and try again."
    exit 1
fi
sdk="$(xcrun --sdk macosx --show-sdk-path)"
mkdir -p "$out/Contents/MacOS" "$out/Contents/Resources"
cd src
xcrun --sdk macosx clang -arch arm64 -arch x86_64 -fobjc-arc -isysroot "$sdk" \
    -mmacosx-version-min=14.0 -O2 -Wall -framework Cocoa -framework WebKit \
    -framework UniformTypeIdentifiers -framework CoreText -framework CoreGraphics \
    LocalAI.m SourceLibrary.m ConversationExport.m -o "$out/Contents/MacOS/LocalAI"
cp -X ../LICENSE "$out/Contents/Resources/"
cp -X Info.plist "$out/Contents/"
cp -X index.html desk.js sources.js workspace.js formatting.js agents.js help.js \
    style.css workspace.css agents.css help.css mark.svg worker.py reader.py Desk.icns "$out/Contents/Resources/"
/usr/bin/plutil -lint "$out/Contents/Info.plist"
/usr/bin/codesign --force --sign - "$out"
/usr/bin/codesign --verify --deep --strict "$out"
printf 'Built %s\n' "$out"
