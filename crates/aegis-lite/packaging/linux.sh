#!/usr/bin/env bash
# Crea il pacchetto .deb dal binario già compilato. Si lancia dalla radice.
set -euo pipefail
version=$(sed -n 's/^version = "\(.*\)"/\1/p' crates/aegis-lite/Cargo.toml)
arch=$(dpkg --print-architecture)
root=target/deb
rm -rf "$root" && mkdir -p "$root/DEBIAN" dist
install -Dm755 target/release/aegis "$root/usr/bin/aegis"
install -Dm644 crates/aegis-lite/packaging/aegis.png "$root/usr/share/icons/hicolor/512x512/apps/aegis.png"
install -Dm644 LICENSE "$root/usr/share/doc/aegis-browser/copyright"
install -Dm644 /dev/stdin "$root/usr/share/applications/aegis.desktop" <<'DESKTOP'
[Desktop Entry]
Type=Application
Name=AegisBrowser
Comment=Browser privato e leggero
Exec=aegis %u
Icon=aegis
Terminal=false
Categories=Network;WebBrowser;
MimeType=x-scheme-handler/http;x-scheme-handler/https;text/html;
DESKTOP
cat > "$root/DEBIAN/control" <<CONTROL
Package: aegis-browser
Version: $version
Architecture: $arch
Maintainer: astroplanet04 <112544482+astroplanet04@users.noreply.github.com>
Depends: libwebkit2gtk-4.1-0, libgtk-3-0
Section: web
Priority: optional
Description: AegisBrowser
 Browser privato e leggero sul motore WebKit di sistema.
CONTROL
dpkg-deb --build --root-owner-group "$root" "dist/AegisBrowser-linux-$arch.deb"
