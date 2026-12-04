//! 数据模型：与现有 catalog.json（format=qyfont, version=1）完全兼容。
use crate::core::font::Coverage;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

pub const LICENSES: [&str; 7] = ["free", "licensed", "system", "personal", "paid", "restricted", "unknown"];

pub fn license_label(key: &str) -> &'static str {
    match key {
        "free" => "免费商用",
        "licensed" => "已获商用授权",
        "system" => "软件条件许可",
        "personal" => "个人 / 非商用",
        "paid" => "商用需授权",
        "restricted" => "受限版本",
        _ => "待核实",
    }
}

pub fn license_color(key: &str) -> (u8, u8, u8) {
    match key {
        "free" => (87, 148, 232),
        "licensed" => (120, 165, 222),
        "system" => (120, 130, 150),
        "personal" => (187, 147, 81),
        "paid" => (179, 122, 106),
        "restricted" => (163, 88, 88),
        _ => (156, 159, 163),
    }
}

fn default_license() -> String {
    "unknown".into()
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct FontFile {
    pub path: String,
    #[serde(default)]
    pub original_name: String,
    #[serde(default)]
    pub face: u32,
    #[serde(default)]
    pub style: String,
    #[serde(default)]
    pub postscript: String,
    #[serde(default)]
    pub registered: bool,
    #[serde(default)]
    pub bytes: u64,
    #[serde(default)]
    pub managed: bool,
    #[serde(default)]
    pub hash: String,
    #[serde(default)]
    pub version: String,
    #[serde(default)]
    pub available: Option<bool>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct FontEntry {
    pub id: String,
    pub family: String,
    #[serde(default)]
    pub aliases: String,
    #[serde(default)]
    pub files: Vec<FontFile>,
    #[serde(default = "default_license")]
    pub license: String,
    #[serde(default)]
    pub original_category: String,
    #[serde(default)]
    pub basis: String,
    #[serde(default)]
    pub license_source: String,
    #[serde(default)]
    pub license_note: String,
    #[serde(default)]
    pub license_text: String,
    #[serde(default)]
    pub favorite: bool,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub collections: Vec<String>,
    #[serde(default)]
    pub shape: String,
    #[serde(default)]
    pub subtype: String,
    #[serde(default)]
    pub note: String,
    #[serde(default)]
    pub origin: String,
    #[serde(default)]
    pub manual_license: bool,
    #[serde(default)]
    pub manual_shape: bool,
    #[serde(default)]
    pub manual_subtype: bool,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub updated_at: String,
    #[serde(default)]
    pub removed_at: Option<String>,
    #[serde(default)]
    pub coverage: Option<Coverage>,
    #[serde(default)]
    pub traits: Vec<String>,
    #[serde(default)]
    pub classification_basis: String,
    #[serde(default)]
    pub file_status: String,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Collection {
    pub id: String,
    pub name: String,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default)]
    pub preview_text: String,
    #[serde(default)]
    pub font_size: f32,
    #[serde(default)]
    pub view: String,
    #[serde(default)]
    pub preview_mode: String,
    #[serde(default)]
    pub auto_scan_on_launch: Option<bool>,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Catalog {
    pub format: String,
    pub version: u32,
    #[serde(default)]
    pub fonts: Vec<FontEntry>,
    #[serde(default)]
    pub collections: Vec<Collection>,
    #[serde(default)]
    pub settings: Settings,
    #[serde(flatten)]
    pub extra: Map<String, Value>,
}

impl Default for Catalog {
    fn default() -> Self {
        Catalog {
            format: "qyfont".into(),
            version: 1,
            fonts: Vec::new(),
            collections: Vec::new(),
            settings: Settings {
                preview_text: "滚滚长江东逝水 2026forever love".into(),
                font_size: 36.0,
                view: "grid".into(),
                preview_mode: "light".into(),
                auto_scan_on_launch: None,
                extra: Default::default(),
            },
            extra: Default::default(),
        }
    }
}

pub fn now_iso() -> String {
    chrono::Local::now().format("%Y-%m-%dT%H:%M:%S%.3f").to_string()
}
