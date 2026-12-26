#!/bin/sh
set -eu
cd "$(dirname "$0")"
app="../../dist/Maruta Pets.app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
rm -f "$app/Contents/Resources/open-session.cjs"
cp Assets/dog-*.png Assets/silver-*.png Assets/silver-jump.gif "$app/Contents/Resources/"
swiftc -O BotActivity.swift OrcaActivity.swift SessionReceipts.swift PetsNavigation.swift MarutaPets.swift -o "$app/Contents/MacOS/MarutaPets"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Maruta Pets</string>
<key>CFBundleExecutable</key><string>MarutaPets</string>
<key>CFBundleIdentifier</key><string>local.maruta.pets</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/>
</dict></plist>
PLIST
codesign --force --sign - "$app"
