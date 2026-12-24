//! Le due funzioni che il menu sopra le pagine si aspetta.
use tao::window::Window;
use wry::{WebContext, WebView, WebViewBuilder};

pub fn builder(ctx: &mut WebContext, _shared: bool) -> WebViewBuilder<'_> {
    WebViewBuilder::new_with_web_context(ctx)
}

pub fn attach(view: WebViewBuilder<'_>, win: &Window) -> wry::Result<WebView> {
    crate::platform::attach(view, win)
}
