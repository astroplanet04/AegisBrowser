Wry 0.53.5, from the pinned crates.io source, under the included MIT and Apache 2.0 licenses.
The Windows builder exposes with_profile_name and passes it to WebView2 controller
options in src/webview2/mod.rs. A requested profile must never fall back to the
default profile, which can run user extensions. Other platforms are unchanged.

The new-window handler also attaches the main thread dispatcher. Upstream only
attaches it with custom protocols, so `NewWindowResponse::Create` hung on web pages.
