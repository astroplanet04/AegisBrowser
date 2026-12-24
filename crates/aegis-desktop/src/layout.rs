//! Margini e riquadri delle viste, comuni a tutti i sistemi.
use tao::{
    dpi::{LogicalPosition, LogicalSize},
    window::Window,
};
use wry::Rect;

pub const BAR: f64 = 88.;

/// Margini che la barra riserva attorno alle pagine (schede verticali, barra dei
/// preferiti, pannello laterale) e coppia affiancata nello schermo diviso.
#[derive(Default, Clone, Copy, serde::Deserialize)]
pub struct Layout {
    #[serde(default)]
    pub left: f64,
    #[serde(default)]
    pub right: f64,
    #[serde(default)]
    pub top: f64,
    #[serde(default)]
    pub split: Option<[u64; 2]>,
    /// Un dialogo della barra è aperto: le pagine vanno tolte da sopra.
    #[serde(default)]
    pub cover: bool,
}
impl Layout {
    pub fn checked(mut self) -> Self {
        let limit = |v: f64, max: f64| if v.is_finite() { v.clamp(0., max) } else { 0. };
        self.left = limit(self.left, 320.);
        self.right = limit(self.right, 480.);
        self.top = limit(self.top, 48.);
        self
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
pub enum Slot {
    Whole,
    Left,
    Right,
}

fn rect(x: f64, y: f64, width: f64, height: f64) -> Rect {
    Rect {
        position: LogicalPosition::new(x, y).into(),
        size: LogicalSize::new(width.max(1.), height.max(1.)).into(),
    }
}
fn area(win: &Window) -> LogicalSize<f64> {
    win.inner_size().to_logical(win.scale_factor())
}
/// La barra occupa tutta la finestra: le pagine le stanno sopra.
pub fn full(win: &Window) -> Rect {
    let size = area(win);
    rect(0., 0., size.width, size.height)
}
pub fn page_rect(win: &Window, layout: &Layout, slot: Slot) -> Rect {
    let size = area(win);
    let top = BAR + layout.top;
    let width = size.width - layout.left - layout.right;
    let half = ((width - 4.) / 2.).floor();
    let (x, width) = match slot {
        Slot::Whole => (layout.left, width),
        Slot::Left => (layout.left, half),
        Slot::Right => (layout.left + half + 4., width - half - 4.),
    };
    rect(x, top, width, size.height - top)
}
/// Riquadro del pannello laterale, sotto la sua intestazione.
pub fn side_rect(win: &Window, layout: &Layout) -> Rect {
    let size = area(win);
    let top = BAR + layout.top + 40.;
    rect(
        size.width - layout.right + 1.,
        top,
        layout.right - 1.,
        size.height - top,
    )
}
