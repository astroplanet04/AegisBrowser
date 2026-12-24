<div align="center">

# AegisBrowser

A lean, private Windows browser written in Rust.

![Version](https://img.shields.io/github/v/release/astroplanet04/AegisBrowser)
![Platform](https://img.shields.io/badge/platform-Windows%20x64-0078D6)
![Rust](https://img.shields.io/badge/built%20with-Rust-DEA584)
![License](https://img.shields.io/badge/license-Proprietary-lightgrey)

[Download](https://github.com/astroplanet04/AegisBrowser/releases/latest) · [Architecture](ARCHITECTURE.md) · [License](LICENSE)

</div>

---

## Why Aegis

Aegis is a native Windows shell written in Rust, built on Microsoft Edge WebView2. Pages are rendered by the Chromium engine inside WebView2; Aegis does not ship an engine of its own. What Aegis adds is the browser around it: vertical tabs, split view, a side panel, content blocking, on-device translation, a reading mode for dyslexia, and an interface that stays out of the way.

The user interface is currently in Italian.

## Built to use little memory

Measured with five real websites open, on one Windows 11 PC. The figures cover the whole app, including all WebView2 processes.

| Version | Private memory | Committed memory |
| --- | --- | --- |
| 0.16.0 | about 190–290 MB | about 705–735 MB |
| 0.17.0 | about 135–145 MB | about 460 MB |

The Aegis Rust process alone uses about 7 MB. Results vary with the sites you open, your extensions and your hardware.

- **GPU process disabled and one renderer per site** (Light mode, on by default). It can be turned off in Settings, and a restart is needed. With it on, video and 3D/WebGL content use more CPU.
- **Background tabs are suspended after 10 seconds.**
- **Suspended tabs are unloaded after 5 minutes** and reloaded when reopened. Pinned tabs, tabs playing audio or video, tabs with unsent text, split view, and tabs open while downloads are running are left alone.
- **The side panel is freed when closed.**
- **Block lists are stored as compact 64-bit fingerprints.**

## Features

**Tabs and layout**
- Vertical tabs, tab groups and split view
- Side panel with notes, Discord, WhatsApp, Telegram and YouTube Music
- Bookmarks bar with folders and hover preview

**Privacy**
- Ad and tracker blocking with a built-in list plus EasyList and EasyPrivacy (GPLv3 or CC BY-SA 3.0). The lists are downloaded on first run and updated weekly. Only domain rules are used.
- Per-site switch, private windows, and site permission management

**Tools**
- On-device English to Italian page translation, using Mozilla's model and the Bergamot engine
- Dyslexia-friendly reading mode, and read aloud
- Chrome Web Store extensions (Manifest V3, experimental compatibility)
- Import bookmarks from Chrome, Edge, Brave, Vivaldi, Opera, Firefox or an HTML file
- Import tab sessions
- End-to-end encrypted sync of bookmarks and new-tab shortcuts through your own PHP server (see `server/sync/README.md`)

**Look**
- OLED black theme, accent colour, custom wallpaper, clock

## Install

1. Download `AegisBrowser-Setup.exe` from the [latest release](https://github.com/astroplanet04/AegisBrowser/releases/latest).
2. Run it on Windows x64. You need the Microsoft Edge WebView2 Runtime.

The installer is not signed, so Windows SmartScreen may ask you to confirm before running it.

**Updates:** when a newer release exists, Aegis shows a notice at startup with a Download button. It never installs updates on its own.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| `Ctrl+T` | New tab |
| `Ctrl+W` | Close tab |
| `Ctrl+L` | Focus address bar |
| `Ctrl+D` | Bookmark page |
| `Ctrl+H` | History |
| `Ctrl+J` | Downloads |
| `Ctrl+N` | New window |
| `Ctrl+Shift+N` | New private window |
| `Ctrl+Shift+T` | Reopen closed tab |
| `Ctrl+Shift+A` | Search tabs |
| `Ctrl+Tab` | Next tab |

## Build from source

The source is visible for reference only; see the [License](#license).

You need Rust with the `x86_64-pc-windows-gnu` toolchain, `windres` and Inno Setup 6.

```powershell
.\installer\build-setup.ps1
```

The version is set only in `crates/aegis-desktop/Cargo.toml`. To publish a release, create a tag `vX.Y.Z` and attach `AegisBrowser-Setup.exe`.

Checks:

```powershell
cargo test --workspace --locked
cargo clippy --workspace --all-targets --locked -- -D warnings
.\installer\check-shell.ps1 -Release
```

## Project layout

| Path | Contents |
| --- | --- |
| `crates/aegis-desktop` | The browser |
| `crates/aegis-extension-host` | WebView2 bindings |
| `installer` | Build and check scripts |
| `server/sync` | PHP sync server |
| `vendor/wry` | Wry with a local patch |

## License

Proprietary software. All rights reserved. You may download the official releases and use them for free. Copying, redistribution and reuse of the code or installer are not permitted without written permission. Third-party components keep their own licenses. See [LICENSE](LICENSE).
