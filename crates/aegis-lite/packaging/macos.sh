#!/usr/bin/env bash
# Crea AegisBrowser.app e il .dmg universale (Intel e Apple Silicon).
set -euo pipefail
version=$(sed -n 's/^version = "\(.*\)"/\1/p' crates/aegis-lite/Cargo.toml)
app=target/dmg/AegisBrowser.app
rm -rf target/dmg && mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" dist
lipo -create -output "$app/Contents/MacOS/aegis" \
  target/aarch64-apple-darwin/release/aegis target/x86_64-apple-darwin/release/aegis
set_icon=target/aegis.iconset
rm -rf "$set_icon" && mkdir -p "$set_icon"
for size in 16 32 128 256; do
  sips -z $size $size crates/aegis-lite/packaging/aegis.png --out "$set_icon/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) crates/aegis-lite/packaging/aegis.png --out "$set_icon/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns "$set_icon" -o "$app/Contents/Resources/aegis.icns"
cp LICENSE "$app/Contents/Resources/LICENSE"
cat > "$app/Contents/Info.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>AegisBrowser</string>
<key>CFBundleIdentifier</key><string>io.github.astroplanet04.aegisbrowser</string>
<key>CFBundleExecutable</key><string>aegis</string>
<key>CFBundleIconFile</key><string>aegis</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>$version</string>
<key>CFBundleVersion</key><string>$version</string>
<key>LSMinimumSystemVersion</key><string>12.0</string>
<key>NSHighResolutionCapable</key><true/>
<key>CFBundleURLTypes</key><array><dict>
<key>CFBundleURLName</key><string>Web</string>
<key>CFBundleURLSchemes</key><array><string>http</string><string>https</string></array>
</dict></array>
</dict></plist>
PLIST
# Firma locale (ad hoc): non evita l'avviso di Gatekeeper, serve ad Apple Silicon.
codesign --force --deep --sign - "$app"
ln -s /Applications target/dmg/Applications
hdiutil create -volname AegisBrowser -srcfolder target/dmg -ov -format UDZO dist/AegisBrowser-macos.dmg
