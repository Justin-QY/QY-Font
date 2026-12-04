//! 首次启动的内置字体资料种子，移植自 Electron 版的 `seed()`。
//!
//! 只有资料库为空时才会写入；已有 `catalog.json` 的用户不会受影响。
//! 数据来自 `assets/seed/families.json` 与 `faces.json`，编译期嵌入。
use crate::core::library::Library;
use crate::core::model::{FontEntry, FontFile};
use crate::core::util::{id_for, now_iso, text};
use serde::Deserialize;
use std::collections::HashMap;

const FAMILIES: &str = include_str!("../../assets/seed/families.json");
const FACES: &str = include_str!("../../assets/seed/faces.json");

#[derive(Deserialize, Default)]
struct SeedFamily {
    family: String,
    #[serde(default)]
    aliases: String,
    #[serde(default)]
    paths: Vec<String>,
    #[serde(default)]
    category: String,
    #[serde(default)]
    basis: String,
    #[serde(default)]
    source: String,
    #[serde(default)]
    restriction: String,
    #[serde(default)]
    registered: bool,
}

#[derive(Deserialize, Default)]
struct SeedFace {
    family: String,
    file: String,
    #[serde(default)]
    face: u32,
    #[serde(default)]
    style: String,
    #[serde(default)]
    postscript: String,
    #[serde(default)]
    bytes: u64,
    #[serde(default)]
    license: String,
    #[serde(default)]
    version: String,
    #[serde(default)]
    registration: Vec<String>,
}

fn license_for(category: &str) -> &'static str {
    if category.starts_with("免费商用") {
        "free"
    } else if category.starts_with("可商用") || category.starts_with("软件条件许可") {
        "system"
    } else if category.starts_with("个人") {
        "personal"
    } else if category.starts_with("商用需授权") {
        "paid"
    } else if category.starts_with("受限") {
        "restricted"
    } else {
        "unknown"
    }
}

fn shape_for(name: &str) -> &'static str {
    let lower = name.to_lowercase();
    let has = |words: &[&str]| words.iter().any(|word| lower.contains(word));
    if has(&["黑", "sans", "gothic", "helvetica", "arial", "等线", "等綫"]) {
        "黑体 / 无衬线"
    } else if has(&["宋", "明", "serif", "times", "baskerville", "garamond"]) {
        "宋体 / 衬线"
    } else if has(&["楷", "行", "草", "书", "筆", "笔", "script", "hand", "calligraph"]) {
        "手写 / 书法"
    } else if has(&["mono", "consolas", "courier", "等宽"]) {
        "等宽"
    } else if has(&["emoji", "symbol", "ding", "图标", "符号"]) {
        "符号 / 图标"
    } else {
        "未分类"
    }
}

/// 资料库为空时写入内置种子，返回新增数量。
pub fn seed_if_empty(lib: &mut Library) -> Result<usize, String> {
    if !lib.data.fonts.is_empty() {
        return Ok(0);
    }
    let families: Vec<SeedFamily> =
        serde_json::from_str(FAMILIES).map_err(|e| format!("内置字体资料格式错误：{e}"))?;
    let faces: Vec<SeedFace> =
        serde_json::from_str(FACES).map_err(|e| format!("内置字体字面格式错误：{e}"))?;
    let mut by_family: HashMap<String, Vec<SeedFace>> = HashMap::new();
    for face in faces {
        by_family.entry(face.family.clone()).or_default().push(face);
    }

    let mut added = 0usize;
    for family in families {
        let name = text(&family.family, 200);
        if name.trim().is_empty() {
            continue;
        }
        let id = id_for(&format!("family:{name}"));
        let records = by_family.remove(&family.family).unwrap_or_default();
        let mut files: Vec<FontFile> = records
            .iter()
            .filter(|face| !face.file.trim().is_empty())
            .map(|face| FontFile {
                path: face.file.clone(),
                original_name: std::path::Path::new(&face.file)
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default(),
                face: face.face,
                style: text(&face.style, 120),
                postscript: text(&face.postscript, 200),
                registered: !face.registration.is_empty(),
                bytes: face.bytes,
                managed: false,
                hash: String::new(),
                version: text(&face.version, 100),
                available: Some(true),
                extra: Default::default(),
            })
            .collect();
        if files.is_empty() {
            files = family
                .paths
                .iter()
                .map(|path| FontFile {
                    path: path.clone(),
                    original_name: std::path::Path::new(path)
                        .file_name()
                        .map(|n| n.to_string_lossy().to_string())
                        .unwrap_or_default(),
                    face: 0,
                    style: "Regular".into(),
                    postscript: String::new(),
                    registered: family.registered,
                    bytes: 0,
                    managed: false,
                    hash: String::new(),
                    version: String::new(),
                    available: Some(true),
                    extra: Default::default(),
                })
                .collect();
        }
        if files.is_empty() {
            continue;
        }
        files.sort_by(|a, b| {
            b.registered
                .cmp(&a.registered)
                .then_with(|| is_regular(&b.style).cmp(&is_regular(&a.style)))
        });
        let mut seen = std::collections::HashSet::new();
        files.retain(|file| {
            seen.insert(format!("{}\u{0}{}", file.path.to_ascii_lowercase(), file.face))
        });
        if let Some(existing) = lib.data.fonts.iter_mut().find(|f| f.id == id) {
            for file in files {
                if !existing
                    .files
                    .iter()
                    .any(|x| x.path.eq_ignore_ascii_case(&file.path) && x.face == file.face)
                {
                    existing.files.push(file);
                }
            }
            continue;
        }
        let license_text = records
            .iter()
            .map(|face| face.license.as_str())
            .filter(|value| !value.is_empty())
            .collect::<Vec<_>>()
            .join("\n\n");
        lib.data.fonts.push(FontEntry {
            id,
            family: name.clone(),
            aliases: text(&family.aliases, 1200),
            files,
            license: license_for(&family.category).into(),
            original_category: text(&family.category, 200),
            basis: text(&family.basis, 3000),
            license_source: text(&family.source, 4000),
            license_note: text(&family.restriction, 4000),
            license_text: text(&license_text, 15000),
            favorite: false,
            tags: Vec::new(),
            collections: Vec::new(),
            shape: shape_for(&name).into(),
            subtype: String::new(),
            note: String::new(),
            origin: "system".into(),
            manual_license: false,
            manual_shape: false,
            manual_subtype: false,
            created_at: now_iso(),
            updated_at: String::new(),
            removed_at: None,
            coverage: None,
            traits: Vec::new(),
            classification_basis: text(&family.basis, 1000),
            file_status: String::new(),
            extra: Default::default(),
        });
        added += 1;
    }
    if added > 0 {
        let data = lib.data.clone();
        lib.commit(data)?;
    }
    Ok(added)
}

fn is_regular(style: &str) -> bool {
    matches!(
        style.to_ascii_lowercase().as_str(),
        "regular" | "book" | "normal" | "常规" | "标准" | "正常"
    )
}
