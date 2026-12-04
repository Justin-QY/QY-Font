//! QY Font 核心模块。
//!
//! 提供字体库存储、扫描、预览、市场、文件夹监听与 Adobe 桥接等能力。

pub const DEFAULT_PREVIEW: &str = "滚滚长江东逝水 2026forever love";
pub const APP_TITLE: &str = "QY Font · 我的本地字体库";

pub mod adobe;
pub mod font;
pub mod library;
pub mod license;
pub mod market;
pub mod model;
pub mod preview;
pub mod scan;
pub mod seed;
pub mod util;
pub mod watch;
#[cfg(windows)]
pub mod win;
