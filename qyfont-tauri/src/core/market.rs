//! 字体市场：目录加载、搜索、下载与用户级安装。
//!
//! 目录文件来自 `assets/market`：
//!  - `fonts-market.json`：内置精选字体（带 SHA-256）
//!  - `lxgw-fonts.json`：霞鹜开源字库（GitHub Releases）
//!  - `google-fonts.json`：Google Fonts 全量目录（固定 GitHub 提交）
//!
//! 下载只使用 Windows 自带的 `curl.exe`，不引入额外网络依赖。下载完成后校验
//! 文件大小与 SHA-256（目录提供摘要时），再交给随包的 `font-install.ps1`
//! 做当前用户级安装。整个模块不使用 `unsafe`，也不在可失败路径上 `unwrap()`。
use crate::core::util::text;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sha2::{Digest, Sha256};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Read;
#[cfg(windows)]
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::Command;

/// 单个字体文件的大小上限，与 Electron 版保持一致。
pub const MAX_BYTES: u64 = 100 * 1024 * 1024;
/// 单次下载的超时时间（秒）。
pub const DOWNLOAD_TIMEOUT_SECS: u64 = 600;

const ALLOWED_HOSTS: [&str; 4] = [
    "raw.githubusercontent.com",
    "github.com",
    "objects.githubusercontent.com",
    "cdn.jsdelivr.net",
];

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

struct CatalogSpec {
    id: &'static str,
    label: &'static str,
    file: &'static str,
}

const CATALOG_SPECS: [CatalogSpec; 3] = [
    CatalogSpec {
        id: "curated",
        label: "精选字体",
        file: "fonts-market.json",
    },
    CatalogSpec {
        id: "lxgw",
        label: "霞鹜开源字库",
        file: "lxgw-fonts.json",
    },
    CatalogSpec {
        id: "google",
        label: "Google Fonts",
        file: "google-fonts.json",
    },
];

/// 市场里的一个字体条目，字段与三个目录 JSON 对齐。
///
/// `installed` / `downloaded` 等运行状态不在这里保存，由主程序根据本地字体库
/// 和 [`cache_path`] 自行判断。
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct MarketItem {
    pub id: String,
    pub name: String,
    pub family: String,
    pub aliases: Vec<String>,
    pub publisher: String,
    pub description: String,
    pub category: String,
    pub tags: Vec<String>,
    pub license: String,
    pub license_url: String,
    pub homepage: String,
    pub file: String,
    /// 字体的直接下载地址。
    pub url: String,
    pub size: u64,
    /// 十六进制 SHA-256；目录未提供时为空。
    pub sha256: String,
    pub script: String,
    pub sample: String,
    pub source_id: String,
    pub source: String,
    pub release: String,
}

/// 一个市场来源的汇总信息。
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(default, rename_all = "camelCase")]
pub struct MarketSource {
    pub id: String,
    pub label: String,
    pub source: String,
    pub source_url: String,
    pub updated_at: String,
    /// 目录固定的提交 / 树 SHA（如果有）。
    pub revision: String,
    /// 合并去重后属于该来源的字体数量。
    pub count: usize,
    pub file: String,
    pub error: String,
}

/// 合并后的字体市场目录。
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct MarketCatalog {
    pub items: Vec<MarketItem>,
    pub sources: Vec<MarketSource>,
}

/// 安装脚本处理完成的一个字面。
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct InstalledFace {
    pub family: String,
    pub style: String,
    pub registry_name: String,
    pub destination: String,
}

/// 一次字体安装的结果。
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct InstallResult {
    pub id: String,
    pub name: String,
    pub family: String,
    pub file: String,
    /// 已校验的本地缓存文件路径，可直接用于预览。
    pub path: String,
    pub bytes: u64,
    pub sha256: String,
    pub faces: Vec<InstalledFace>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct RawCatalog {
    source_url: String,
    updated_at: String,
    tree_sha: String,
    commit: String,
    fonts: Vec<MarketItem>,
}

struct LoadedCatalog {
    source_url: String,
    updated_at: String,
    revision: String,
    items: Vec<MarketItem>,
}

#[derive(Deserialize, Default)]
#[serde(default, rename_all = "camelCase")]
struct ScriptOutput {
    destination: String,
    registry_name: String,
}

/// 读取 `market_dir` 下存在的目录文件，合并去重并汇总来源。
///
/// 单个目录文件缺失或损坏不会阻止其他目录加载：错误会写入对应
/// [`MarketSource::error`]。只有整个市场目录不存在时才返回 `Err`。
pub fn load(market_dir: &Path) -> Result<MarketCatalog, String> {
    load_with_cache(market_dir, None)
}

/// 与 [`load`] 相同，但 Google Fonts 目录优先使用用户目录下刷新过的
/// `catalog-google.json`，缺失或损坏时回落到随包目录。
pub fn load_with_cache(
    market_dir: &Path,
    google_cache: Option<&Path>,
) -> Result<MarketCatalog, String> {
    if !market_dir.exists() {
        return Err(format!("字体市场目录不存在：{}", market_dir.display()));
    }
    if !market_dir.is_dir() {
        return Err(format!(
            "字体市场路径不是目录：{}",
            market_dir.display()
        ));
    }

    let mut sources = Vec::with_capacity(CATALOG_SPECS.len());
    let mut loaded_sources = Vec::new();
    let mut present = 0usize;

    for spec in CATALOG_SPECS.iter() {
        let bundled = market_dir.join(spec.file);
        let mut path = bundled.clone();
        let mut used_cache = false;
        if spec.id == "google" {
            if let Some(cache) = google_cache {
                if cache.is_file() {
                    path = cache.to_path_buf();
                    used_cache = true;
                }
            }
        }
        let mut source = MarketSource {
            id: spec.id.to_string(),
            label: spec.label.to_string(),
            source: spec.label.to_string(),
            file: spec.file.to_string(),
            ..Default::default()
        };

        if !path.is_file() {
            source.error = "目录文件缺失".into();
            sources.push(source);
            continue;
        }

        present += 1;
        let mut loaded = load_one(&path, spec);
        if loaded.is_err() && used_cache {
            loaded = load_one(&bundled, spec);
        }
        match loaded {
            Ok(loaded) => {
                source.source_url = loaded.source_url;
                source.updated_at = loaded.updated_at;
                source.revision = loaded.revision;
                loaded_sources.push(loaded.items);
            }
            Err(err) => source.error = err,
        }
        sources.push(source);
    }

    if present == 0 {
        return Err(format!(
            "字体市场目录里没有任何目录文件：{}",
            market_dir.display()
        ));
    }

    // 精选、霞鹜优先；同一 id 或同一字体名（含别名）只保留先出现的条目。
    let mut items = Vec::new();
    let mut seen_ids: HashSet<String> = HashSet::new();
    let mut seen_names: HashSet<String> = HashSet::new();
    for entries in loaded_sources {
        for item in entries {
            let mut names = Vec::with_capacity(2 + item.aliases.len());
            names.push(normalize_name(&item.family));
            names.push(normalize_name(&item.name));
            for alias in &item.aliases {
                names.push(normalize_name(alias));
            }
            names.retain(|name| !name.is_empty());

            if seen_ids.contains(&item.id)
                || names.iter().any(|name| seen_names.contains(name))
            {
                continue;
            }

            seen_ids.insert(item.id.clone());
            for name in names {
                seen_names.insert(name);
            }
            items.push(item);
        }
    }

    for source in &mut sources {
        source.count = items
            .iter()
            .filter(|item| item.source_id == source.id)
            .count();
    }

    Ok(MarketCatalog { items, sources })
}

fn load_one(path: &Path, spec: &CatalogSpec) -> Result<LoadedCatalog, String> {
    let raw = fs::read_to_string(path)
        .map_err(|err| format!("无法读取目录文件 {}：{err}", path.display()))?;
    let catalog: RawCatalog =
        serde_json::from_str(&raw).map_err(|err| format!("目录 JSON 格式错误：{err}"))?;

    let mut items = Vec::with_capacity(catalog.fonts.len());
    for mut item in catalog.fonts {
        prepare_item(&mut item, spec);
        if validate_item(&item) {
            items.push(item);
        }
    }

    if items.is_empty() {
        return Err("字体目录里没有可用字体。".into());
    }

    Ok(LoadedCatalog {
        source_url: catalog.source_url,
        updated_at: catalog.updated_at,
        revision: if catalog.tree_sha.is_empty() {
            catalog.commit
        } else {
            catalog.tree_sha
        },
        items,
    })
}

fn prepare_item(item: &mut MarketItem, spec: &CatalogSpec) {
    item.id = item.id.trim().to_ascii_lowercase();
    item.name = item.name.trim().to_string();
    item.family = item.family.trim().to_string();
    if item.name.is_empty() {
        item.name = item.family.clone();
    }
    if item.family.is_empty() {
        item.family = item.name.clone();
    }

    item.publisher = item.publisher.trim().to_string();
    item.description = item.description.trim().to_string();
    item.category = item.category.trim().to_string();
    item.license = item.license.trim().to_string();
    item.license_url = item.license_url.trim().to_string();
    item.homepage = item.homepage.trim().to_string();
    item.file = item.file.trim().to_string();
    item.url = item.url.trim().to_string();
    item.sha256 = item.sha256.trim().to_ascii_lowercase();
    item.release = item.release.trim().to_string();

    if item.category.is_empty() {
        item.category = "其他".into();
    }
    if item.license.is_empty() {
        item.license = "开源许可".into();
    }

    if item.source_id.trim().is_empty() {
        item.source_id = spec.id.to_string();
    } else {
        item.source_id = item.source_id.trim().to_ascii_lowercase();
    }
    if item.source.trim().is_empty() {
        item.source = spec.label.to_string();
    }

    let script = item.script.trim().to_ascii_lowercase();
    item.script = if matches!(script.as_str(), "zh" | "ja" | "ko" | "latin") {
        script
    } else if item.category.contains("中文")
        || item.category.contains("书法")
        || item.category.contains("手写")
    {
        "zh".into()
    } else {
        "latin".into()
    };

    if item.sample.trim().is_empty() {
        item.sample = sample_for(&item.script).to_string();
    } else {
        item.sample = item.sample.trim().to_string();
    }

    item.aliases = item
        .aliases
        .iter()
        .map(|alias| alias.trim().to_string())
        .filter(|alias| !alias.is_empty())
        .take(12)
        .collect();
    item.tags = item
        .tags
        .iter()
        .map(|tag| tag.trim().to_string())
        .filter(|tag| !tag.is_empty())
        .take(16)
        .collect();
}

fn validate_item(item: &MarketItem) -> bool {
    if item.id.len() < 2 || item.id.len() > 80 {
        return false;
    }
    if !item
        .id
        .chars()
        .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
    {
        return false;
    }
    if item.name.is_empty() || item.family.is_empty() {
        return false;
    }
    if safe_file_name(&item.file).is_err() {
        return false;
    }
    if !is_allowed_url(&item.url) {
        return false;
    }
    if item.size > MAX_BYTES {
        return false;
    }
    if !item.sha256.is_empty() && !is_sha256(&item.sha256) {
        return false;
    }
    true
}

/// 刷新 Google Fonts 目录的结果。
#[derive(Clone, Debug, Default)]
pub struct RefreshReport {
    pub count: usize,
    pub tree_sha: String,
    pub updated_at: String,
}

/// 从 Fontsource API + GitHub 文件树刷新 Google Fonts 目录，写入 `cache_file`。
pub fn refresh_google(
    cache_file: &Path,
    progress: impl Fn(&str),
) -> Result<RefreshReport, String> {
    progress("正在获取 Fontsource 字体元数据…");
    let fontsource = curl_json("https://api.fontsource.org/v1/fonts", 8 * 1024 * 1024)?;
    progress("正在获取 Google Fonts 文件目录…");
    let tree = curl_json(
        "https://api.github.com/repos/google/fonts/git/trees/main?recursive=1",
        24 * 1024 * 1024,
    )?;
    progress("正在整理字体目录…");
    let (catalog, report) = build_google_catalog(&tree, &fontsource)?;
    if let Some(parent) = cache_file.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建市场缓存目录：{err}"))?;
    }
    let temp = cache_file.with_extension("json.part");
    fs::write(
        &temp,
        serde_json::to_vec(&catalog).map_err(|err| err.to_string())?,
    )
    .map_err(|err| format!("无法写入字体目录：{err}"))?;
    if cache_file.exists() {
        let _ = fs::remove_file(cache_file);
    }
    fs::rename(&temp, cache_file).map_err(|err| format!("无法保存字体目录：{err}"))?;
    Ok(report)
}

fn build_google_catalog(
    tree: &Value,
    fontsource: &Value,
) -> Result<(Value, RefreshReport), String> {
    if tree.get("truncated").and_then(Value::as_bool).unwrap_or(false) {
        return Err("Google Fonts 目录过大，GitHub 返回了截断数据，请稍后重试。".into());
    }
    let tree_sha = tree
        .get("sha")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    if tree_sha.len() != 40 || !tree_sha.chars().all(|c| c.is_ascii_hexdigit()) {
        return Err("Google Fonts 目录缺少有效的提交 SHA。".into());
    }
    let tree_nodes = tree
        .get("tree")
        .and_then(Value::as_array)
        .ok_or("Google Fonts 文件目录格式无效。")?;
    let fontsource = fontsource
        .as_array()
        .ok_or("Fontsource 字体元数据格式无效。")?;

    let mut meta_by_slug: std::collections::HashMap<String, Value> =
        std::collections::HashMap::new();
    for item in fontsource {
        if item.get("type").and_then(Value::as_str) != Some("google") {
            continue;
        }
        let id = item.get("id").and_then(Value::as_str).unwrap_or("");
        if item.get("family").and_then(Value::as_str).unwrap_or("").is_empty() {
            continue;
        }
        let key = normalize_name(id);
        if !key.is_empty() {
            meta_by_slug.insert(key, item.clone());
        }
    }

    struct FamilyDir {
        top: String,
        files: Vec<(String, String, u64)>, // (rel, path, size)
    }
    let path_re = regex::Regex::new(
        r"(?i)^(ofl|apache|ufl)/([^/]+)/(.+\.(?:ttf|otf))$",
    )
    .map_err(|err| err.to_string())?;
    let dir_re = regex::Regex::new(r"(?i)^[a-z0-9][a-z0-9._-]*$")
        .map_err(|err| err.to_string())?;
    let mut dirs: std::collections::BTreeMap<String, FamilyDir> = std::collections::BTreeMap::new();
    for node in tree_nodes {
        if node.get("type").and_then(Value::as_str) != Some("blob") {
            continue;
        }
        let path = node.get("path").and_then(Value::as_str).unwrap_or("");
        let Some(caps) = path_re.captures(path) else {
            continue;
        };
        let top = caps.get(1).map(|m| m.as_str()).unwrap_or("");
        let dir = caps.get(2).map(|m| m.as_str()).unwrap_or("");
        let rel = caps.get(3).map(|m| m.as_str()).unwrap_or("");
        if !dir_re.is_match(dir) {
            continue;
        }
        let size = node.get("size").and_then(Value::as_u64).unwrap_or(0);
        dirs.entry(dir.to_string())
            .or_insert_with(|| FamilyDir {
                top: top.to_string(),
                files: Vec::new(),
            })
            .files
            .push((rel.to_string(), path.to_string(), size));
    }

    let mut fonts: Vec<Value> = Vec::new();
    let mut seen_families: HashSet<String> = HashSet::new();
    let mut seen_ids: HashSet<String> = HashSet::new();
    for (dir, family) in dirs {
        let Some(meta) = meta_by_slug.get(&normalize_name(&dir)) else {
            continue;
        };
        let family_name = meta
            .get("family")
            .and_then(Value::as_str)
            .unwrap_or("")
            .trim()
            .to_string();
        let family_key = normalize_name(&family_name);
        if family_key.is_empty() || !seen_families.insert(family_key) {
            continue;
        }
        let Some((rel, chosen_path, size)) = choose_file(&family.files) else {
            continue;
        };
        if size == 0 || size > MAX_BYTES {
            continue;
        }
        let id = format!("google-{}", dir.to_ascii_lowercase());
        if !valid_market_id(&id) || !seen_ids.insert(id.clone()) {
            continue;
        }
        if !rel.to_ascii_lowercase().ends_with(".ttf")
            && !rel.to_ascii_lowercase().ends_with(".otf")
        {
            continue;
        }

        let subsets = meta
            .get("subsets")
            .and_then(Value::as_array)
            .map(|arr| {
                arr.iter()
                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        let script = script_for(&subsets);
        let base_category = meta
            .get("category")
            .and_then(Value::as_str)
            .unwrap_or("");
        let category = category_for(base_category, &script);
        let (license, license_url) = license_for(
            meta.get("license").and_then(Value::as_str).unwrap_or(""),
        );
        let file_name = rel.rsplit('/').next().unwrap_or(&rel).to_string();
        let mut tags = vec![json!(category)];
        for subset in subsets.iter().take(6) {
            tags.push(json!(subset));
        }
        if meta.get("variable").and_then(Value::as_bool).unwrap_or(false) {
            tags.push(json!("variable"));
        }
        let description = description_for(
            meta.get("family").and_then(Value::as_str).unwrap_or(&family_name),
            &category,
            &subsets,
        );
        let url = format!(
            "https://raw.githubusercontent.com/google/fonts/{}/{}",
            tree_sha,
            encode_path(&chosen_path)
        );
        let homepage = format!(
            "https://github.com/google/fonts/tree/{}/{}/{}",
            tree_sha, family.top, dir
        );
        fonts.push(json!({
            "id": id,
            "name": family_name,
            "family": family_name,
            "aliases": [family_name],
            "publisher": "Google Fonts",
            "description": description,
            "category": category,
            "tags": tags,
            "license": license,
            "licenseUrl": license_url,
            "homepage": homepage,
            "file": file_name,
            "url": url,
            "size": size,
            "script": script,
            "sample": sample_for(&script),
            "sourceId": "google",
            "source": "Google Fonts"
        }));
    }

    fonts.sort_by(|a, b| {
        let left = a.get("name").and_then(Value::as_str).unwrap_or("");
        let right = b.get("name").and_then(Value::as_str).unwrap_or("");
        left.to_lowercase().cmp(&right.to_lowercase())
    });

    let updated_at = crate::core::util::now_iso();
    let catalog = json!({
        "source": "Google Fonts",
        "sourceUrl": "https://github.com/google/fonts",
        "updatedAt": updated_at,
        "treeSha": tree_sha,
        "fonts": fonts
    });
    let report = RefreshReport {
        count: fonts_len(&catalog),
        tree_sha,
        updated_at,
    };
    Ok((catalog, report))
}

fn fonts_len(catalog: &Value) -> usize {
    catalog
        .get("fonts")
        .and_then(Value::as_array)
        .map(|arr| arr.len())
        .unwrap_or(0)
}

fn choose_file(files: &[(String, String, u64)]) -> Option<(String, String, u64)> {
    files
        .iter()
        .max_by(|a, b| {
            file_score(&a.0)
                .cmp(&file_score(&b.0))
                .then_with(|| b.0.cmp(&a.0))
                .then_with(|| a.2.cmp(&b.2))
        })
        .cloned()
}

fn file_score(rel: &str) -> i32 {
    let name = rel.rsplit('/').next().unwrap_or(rel);
    let mut score = 0i32;
    if name.contains('[') && name.contains(']') {
        score += 80;
    }
    let lower = name.to_ascii_lowercase();
    if ["regular", "book", "normal", "roman"]
        .iter()
        .any(|word| lower.contains(word))
    {
        score += 60;
    }
    if lower.contains("italic") || lower.contains("oblique") {
        score -= 120;
    }
    if [
        "bold", "black", "heavy", "light", "thin", "medium", "semibold", "extrabold",
        "extralight", "condensed", "expanded", "wide", "narrow",
    ]
    .iter()
    .any(|word| lower.contains(word))
    {
        score -= 15;
    }
    if rel.to_ascii_lowercase().contains("/static/") {
        score -= 25;
    }
    if lower.ends_with(".ttf") {
        score += 5;
    }
    score
}

fn valid_market_id(id: &str) -> bool {
    (2..=80).contains(&id.len())
        && id
            .chars()
            .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '-')
}

fn script_for(subsets: &[String]) -> String {
    let set: HashSet<String> = subsets.iter().map(|s| s.to_lowercase()).collect();
    if set.contains("chinese-simplified")
        || set.contains("chinese-traditional")
        || set.contains("chinese-hongkong")
    {
        "zh".into()
    } else if set.contains("japanese") {
        "ja".into()
    } else if set.contains("korean") {
        "ko".into()
    } else {
        "latin".into()
    }
}

fn category_for(base: &str, script: &str) -> String {
    let base = base.to_lowercase();
    let asian = script == "zh" || script == "ja" || script == "ko";
    match base.as_str() {
        "icons" => "图标".into(),
        "sans-serif" => {
            if script == "zh" {
                "中文黑体".into()
            } else if asian {
                "日韩字体".into()
            } else {
                "西文无衬线".into()
            }
        }
        "serif" => {
            if script == "zh" {
                "中文宋体".into()
            } else if asian {
                "日韩字体".into()
            } else {
                "西文衬线".into()
            }
        }
        "display" => {
            if script == "zh" {
                "中文标题".into()
            } else if asian {
                "日韩字体".into()
            } else {
                "西文展示".into()
            }
        }
        "handwriting" => {
            if script == "zh" {
                "中文手写".into()
            } else if asian {
                "日韩字体".into()
            } else {
                "西文手写".into()
            }
        }
        "monospace" => {
            if script == "zh" {
                "中文等宽".into()
            } else if asian {
                "日韩字体".into()
            } else {
                "西文与等宽".into()
            }
        }
        _ => "其他".into(),
    }
}

fn license_for(raw: &str) -> (String, String) {
    let raw = raw.to_lowercase();
    if raw.contains("ofl") {
        (
            "OFL 1.1".into(),
            "https://openfontlicense.org/".into(),
        )
    } else if raw.contains("apache") {
        (
            "Apache 2.0".into(),
            "https://www.apache.org/licenses/LICENSE-2.0".into(),
        )
    } else if raw.contains("ufl") {
        ("UFL 1.0".into(), "https://ubuntu.com/legal/font-licence".into())
    } else {
        (text(raw.trim(), 40), String::new())
    }
}

fn description_for(family: &str, category: &str, subsets: &[String]) -> String {
    let coverage = if subset_text(subsets, 4).is_empty() {
        "多语言字符".to_string()
    } else {
        subset_text(subsets, 4)
    };
    let kind = if category.contains("图标") {
        "图标字体"
    } else if category.contains("等宽") {
        "等宽字体"
    } else if category.contains("手写") {
        "手写字体"
    } else if category.contains("宋") {
        "宋体"
    } else if category.contains("黑") {
        "黑体"
    } else if category.contains("标题") {
        "标题字体"
    } else if category.contains("无衬线") {
        "无衬线字体"
    } else if category.contains("衬线") {
        "衬线字体"
    } else if category.contains("展示") {
        "展示字体"
    } else {
        "字体"
    };
    text(
        &format!("{family} 是 Google Fonts 的开源{kind}，覆盖{coverage}，可免费商用。"),
        180,
    )
}

fn subset_text(subsets: &[String], max: usize) -> String {
    const LABELS: [(&str, &str); 29] = [
        ("latin", "拉丁"),
        ("latin-ext", "拉丁扩展"),
        ("vietnamese", "越南语"),
        ("cyrillic", "西里尔"),
        ("cyrillic-ext", "西里尔扩展"),
        ("greek", "希腊语"),
        ("greek-ext", "希腊语扩展"),
        ("math", "数学符号"),
        ("symbols", "符号"),
        ("symbols2", "符号"),
        ("japanese", "日文"),
        ("korean", "韩文"),
        ("chinese-simplified", "简体中文"),
        ("chinese-traditional", "繁体中文"),
        ("chinese-hongkong", "繁体中文"),
        ("devanagari", "天城文"),
        ("hebrew", "希伯来文"),
        ("arabic", "阿拉伯文"),
        ("thai", "泰文"),
        ("khmer", "高棉文"),
        ("telugu", "泰卢固文"),
        ("tamil", "泰米尔文"),
        ("bengali", "孟加拉文"),
        ("gujarati", "古吉拉特文"),
        ("gurmukhi", "旁遮普文"),
        ("kannada", "卡纳达文"),
        ("malayalam", "马拉雅拉姆文"),
        ("myanmar", "缅甸文"),
        ("sinhala", "僧伽罗文"),
    ];
    const PRIORITY: [&str; 7] = [
        "chinese-simplified",
        "chinese-traditional",
        "chinese-hongkong",
        "japanese",
        "korean",
        "latin",
        "latin-ext",
    ];
    let mut values: Vec<String> = subsets.iter().map(|s| s.to_lowercase()).collect();
    values.sort_by_key(|value| {
        PRIORITY
            .iter()
            .position(|item| item == value)
            .unwrap_or(PRIORITY.len())
    });
    values
        .into_iter()
        .map(|value| {
            LABELS
                .iter()
                .find(|(key, _)| *key == value)
                .map(|(_, label)| label.to_string())
                .unwrap_or_else(|| text(&value, 20))
        })
        .filter(|value| !value.is_empty())
        .take(max)
        .collect::<Vec<_>>()
        .join("、")
}

fn encode_path(path: &str) -> String {
    let mut out = String::with_capacity(path.len());
    for segment in path.split('/') {
        if !out.is_empty() {
            out.push('/');
        }
        for byte in segment.bytes() {
            if byte.is_ascii_alphanumeric()
                || matches!(byte, b'-' | b'_' | b'.' | b'~' | b'!' | b'*' | b'\'' | b'(' | b')')
            {
                out.push(byte as char);
            } else {
                out.push_str(&format!("%{byte:02X}"));
            }
        }
    }
    out
}

fn curl_json(url: &str, limit: u64) -> Result<Value, String> {
    if !is_allowed_catalog_url(url) {
        return Err("字体目录接口地址不在允许的来源内。".into());
    }
    let mut command = hidden_command("curl.exe");
    command
        .arg("-L")
        .arg("--fail")
        .arg("--silent")
        .arg("--show-error")
        .arg("--compressed")
        .arg("--proto")
        .arg("=https")
        .arg("--proto-redir")
        .arg("=https")
        .arg("--connect-timeout")
        .arg("30")
        .arg("--max-time")
        .arg("120")
        .arg("-A")
        .arg("QYFont/2.0 (+local font market)")
        .arg("-H")
        .arg("Accept: application/json")
        .arg("--")
        .arg(url);
    let output = command.output().map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            "未找到 Windows 自带的 curl.exe，无法刷新字体目录。".to_string()
        } else {
            format!("无法启动 curl.exe：{err}")
        }
    })?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let code = output.status.code().unwrap_or(-1);
        if code == 22 && (stderr.contains("403") || stderr.contains("429")) {
            return Err("字体目录接口访问次数受限，请稍后再试；内置目录仍然可用。".into());
        }
        return Err(format!(
            "目录更新失败（HTTP/curl {}）：{}",
            code,
            text(stderr.trim(), 200)
        ));
    }
    if output.stdout.len() as u64 > limit {
        return Err("目录数据超过大小限制。".into());
    }
    serde_json::from_slice(&output.stdout).map_err(|err| format!("目录 JSON 解析失败：{err}"))
}


/// 按关键词、来源、语言和分类筛选字体。
///
/// `source`、`script`、`category` 传空字符串或 `"all"` 表示不筛选。
/// 关键词会忽略大小写与空白，匹配名称、别名、厂商、描述、分类、来源和标签。
pub fn search<'a>(
    items: &'a [MarketItem],
    query: &str,
    source: &str,
    script: &str,
    category: &str,
) -> Vec<&'a MarketItem> {
    let query: String = query
        .trim()
        .to_lowercase()
        .split_whitespace()
        .collect::<String>();
    let source = source.trim();
    let script = script.trim();
    let category = category.trim();

    items
        .iter()
        .filter(|item| {
            if !is_all(source) && item.source_id != source {
                return false;
            }
            if !is_all(script) && item.script != script {
                return false;
            }
            if !is_all(category) && item.category != category {
                return false;
            }
            query.is_empty() || search_text(item).contains(&query)
        })
        .collect()
}

/// 字体下载缓存文件路径。与 Electron 版一致：`<缓存目录>/<字体 id>/<文件名>`。
/// `cache_dir` 应是可写的缓存目录，而不是 Windows 字体目录。
pub fn cache_path(item: &MarketItem, cache_dir: &Path) -> Result<PathBuf, String> {
    let id = safe_file_name(&item.id)?;
    Ok(cache_dir.join(id).join(safe_file_name(&item.file)?))
}

/// 下载并校验字体，然后调用 `script` 指向的 `font-install.ps1` 做用户级安装。
///
/// `fonts_dir` 是字体下载缓存目录（例如数据目录下的 `market`），安装脚本会再把
/// 文件复制到 `%LOCALAPPDATA%\Microsoft\Windows\Fonts` 并写入 HKCU。
pub fn install(
    item: &MarketItem,
    fonts_dir: &Path,
    script: &Path,
    mut on_progress: impl FnMut(&str, u64, u64),
) -> Result<InstallResult, String> {
    let file_name = safe_file_name(&item.file)?.to_string();

    if !script.is_file() {
        return Err(format!("找不到字体安装脚本：{}", script.display()));
    }
    if item.url.trim().is_empty() {
        return Err("字体下载地址为空。".into());
    }
    if !is_allowed_url(item.url.trim()) {
        return Err("字体下载地址不在允许的市场来源内。".into());
    }
    if item.size > MAX_BYTES {
        return Err("字体文件超过 100MB，已停止下载。".into());
    }

    let expected_sha = if item.sha256.trim().is_empty() {
        String::new()
    } else {
        let sha = item.sha256.trim().to_ascii_lowercase();
        if !is_sha256(&sha) {
            return Err("字体 SHA-256 摘要格式不正确。".into());
        }
        sha
    };

    fs::create_dir_all(fonts_dir).map_err(|err| format!("无法创建字体缓存目录：{err}"))?;
    let destination = cache_path(item, fonts_dir)?;
    if let Some(parent) = destination.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("无法创建字体缓存目录：{err}"))?;
    }
    if !cache_valid(&destination, item) {
        let _ = fs::remove_file(&destination);
        on_progress("download", 0, item.size);
        download(item, &destination)?;
    } else {
        on_progress("cached", item.size, item.size);
    }

    let bytes = fs::metadata(&destination)
        .map_err(|err| format!("无法读取已下载字体：{err}"))?
        .len();
    if bytes == 0 {
        return Err("下载的字体文件是空的。".into());
    }
    if bytes > MAX_BYTES {
        return Err("字体文件超过 100MB，已停止安装。".into());
    }
    if item.size > 0 && bytes != item.size {
        return Err(format!(
            "字体大小校验失败（期望 {} 字节，实际 {} 字节）。",
            item.size, bytes
        ));
    }

    let actual_sha = hash_file(&destination)?;
    if !expected_sha.is_empty() && actual_sha != expected_sha {
        let _ = fs::remove_file(&destination);
        return Err("字体 SHA-256 校验失败，已停止安装。".into());
    }

    let faces = crate::core::font::inspect_file(&destination)
        .map_err(|err| format!("下载的文件不是可识别的字体：{err}"))?;
    if faces.is_empty() {
        return Err("字体文件里没有可安装的字面。".into());
    }

    let registry_type = registry_type(&file_name);
    let mut installed = Vec::with_capacity(faces.len());
    for face in faces {
        let family = if face.family.trim().is_empty() {
            fallback_family(item)
        } else {
            text(face.family.trim(), 200)
        };
        if family.is_empty() {
            continue;
        }
        let style = if face.style.trim().is_empty() {
            "Regular".to_string()
        } else {
            text(face.style.trim(), 120)
        };
        let registry_name = if is_regular_style(&style) {
            format!("{family} ({registry_type})")
        } else {
            format!("{family} {style} ({registry_type})")
        };
        let registry_name = text(&registry_name, 260);

        let output = run_install_script(script, &destination, &file_name, &registry_name)?;
        let registry_name = if output.registry_name.trim().is_empty() {
            registry_name
        } else {
            text(output.registry_name.trim(), 260)
        };
        let installed_path = if output.destination.trim().is_empty() {
            default_installed_path(&file_name)
        } else {
            output.destination.trim().to_string()
        };

        installed.push(InstalledFace {
            family,
            style,
            registry_name,
            destination: installed_path,
        });
    }

    if installed.is_empty() {
        return Err("字体文件里没有可安装的字面。".into());
    }
    on_progress("installed", 1, 1);

    Ok(InstallResult {
        id: item.id.clone(),
        name: item.name.clone(),
        family: item.family.clone(),
        file: file_name,
        path: destination.to_string_lossy().into_owned(),
        bytes,
        sha256: actual_sha,
        faces: installed,
    })
}

fn download(item: &MarketItem, destination: &Path) -> Result<(), String> {
    let primary = item.url.trim();
    let temp = temp_path(destination);
    let _ = fs::remove_file(&temp);

    let fetched = curl_download(primary, &temp).or_else(|primary_err| match mirror_url(primary) {
        Some(mirror) => {
            let _ = fs::remove_file(&temp);
            curl_download(&mirror, &temp)
                .map_err(|mirror_err| format!("{primary_err}；镜像下载失败：{mirror_err}"))
        }
        None => Err(primary_err),
    });
    if let Err(err) = fetched {
        let _ = fs::remove_file(&temp);
        return Err(err);
    }

    let verified = (|| -> Result<(), String> {
        let len = fs::metadata(&temp)
            .map_err(|err| format!("无法读取下载的字体：{err}"))?
            .len();
        if len == 0 {
            return Err("下载的字体文件是空的。".into());
        }
        if len > MAX_BYTES {
            return Err("字体文件超过 100MB，已停止下载。".into());
        }
        if item.size > 0 && len != item.size {
            return Err(format!(
                "字体大小校验失败（期望 {} 字节，实际 {} 字节）。",
                item.size, len
            ));
        }
        if !item.sha256.trim().is_empty() {
            let expected = item.sha256.trim().to_ascii_lowercase();
            if !is_sha256(&expected) {
                return Err("字体 SHA-256 摘要格式不正确。".into());
            }
            let actual = hash_file(&temp)?;
            if actual != expected {
                return Err("字体 SHA-256 校验失败，已停止安装。".into());
            }
        }

        if destination.exists() {
            fs::remove_file(destination).map_err(|err| format!("无法替换旧字体文件：{err}"))?;
        }
        fs::rename(&temp, destination).map_err(|err| format!("无法保存下载的字体：{err}"))?;
        Ok(())
    })();

    if verified.is_err() {
        let _ = fs::remove_file(&temp);
    }
    verified
}

fn curl_download(url: &str, temp: &Path) -> Result<(), String> {
    if !is_allowed_url(url) {
        return Err("字体下载地址不在允许的市场来源内。".into());
    }

    let mut command = hidden_command("curl.exe");
    command
        .arg("-L")
        .arg("--fail")
        .arg("--silent")
        .arg("--show-error")
        .arg("--proto")
        .arg("=https")
        .arg("--proto-redir")
        .arg("=https")
        .arg("--connect-timeout")
        .arg("30")
        .arg("--max-time")
        .arg(DOWNLOAD_TIMEOUT_SECS.to_string())
        .arg("--retry")
        .arg("2")
        .arg("--retry-delay")
        .arg("1")
        .arg("-o")
        .arg(temp)
        .arg("--")
        .arg(url);

    let output = command.output().map_err(|err| {
        if err.kind() == std::io::ErrorKind::NotFound {
            "未找到 Windows 自带的 curl.exe，无法下载字体。".to_string()
        } else {
            format!("无法启动 curl.exe：{err}")
        }
    })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let detail = if stderr.trim().is_empty() {
            stdout.trim()
        } else {
            stderr.trim()
        };
        let detail = text(detail, 300);
        if detail.is_empty() {
            return Err(format!(
                "字体下载失败（curl 退出码 {}）。",
                output.status.code().unwrap_or(-1)
            ));
        }
        return Err(format!("字体下载失败：{detail}"));
    }

    Ok(())
}

fn run_install_script(
    script: &Path,
    source: &Path,
    file_name: &str,
    registry_name: &str,
) -> Result<ScriptOutput, String> {
    let mut command = hidden_command("powershell.exe");
    command
        .arg("-NoProfile")
        .arg("-NonInteractive")
        .arg("-ExecutionPolicy")
        .arg("Bypass")
        .arg("-File")
        .arg(script)
        .arg("-Source")
        .arg(source)
        .arg("-FileName")
        .arg(file_name)
        .arg("-RegistryName")
        .arg(registry_name);

    let output = command
        .output()
        .map_err(|err| format!("无法启动字体安装脚本：{err}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        let stdout = String::from_utf8_lossy(&output.stdout);
        let detail = if stderr.trim().is_empty() {
            stdout.trim()
        } else {
            stderr.trim()
        };
        let detail = text(detail, 500);
        if detail.is_empty() {
            return Err(format!(
                "安装字体失败（PowerShell 退出码 {}）。",
                output.status.code().unwrap_or(-1)
            ));
        }
        return Err(format!("安装字体失败：{detail}"));
    }

    let stdout = String::from_utf8_lossy(&output.stdout);
    let line = stdout.trim().trim_start_matches('\u{feff}');
    if line.is_empty() {
        return Ok(ScriptOutput::default());
    }
    Ok(serde_json::from_str::<ScriptOutput>(line).unwrap_or_default())
}

fn hidden_command(program: &str) -> Command {
    let mut command = Command::new(program);
    #[cfg(windows)]
    {
        command.creation_flags(CREATE_NO_WINDOW);
    }
    command
}

fn is_allowed_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let end = rest
        .find(|c: char| c == '/' || c == '?' || c == '#')
        .unwrap_or(rest.len());
    let authority = &rest[..end];
    if authority.is_empty() || authority.contains('@') {
        return false;
    }
    let host = authority.split(':').next().unwrap_or("");
    !host.is_empty()
        && ALLOWED_HOSTS
            .iter()
            .any(|allowed| host.eq_ignore_ascii_case(allowed))
}

fn is_allowed_catalog_url(url: &str) -> bool {
    let Some(rest) = url.strip_prefix("https://") else {
        return false;
    };
    let end = rest
        .find(|c: char| c == '/' || c == '?' || c == '#')
        .unwrap_or(rest.len());
    let authority = &rest[..end];
    if authority.is_empty() || authority.contains('@') {
        return false;
    }
    let host = authority.split(':').next().unwrap_or("");
    host.eq_ignore_ascii_case("api.fontsource.org")
        || host.eq_ignore_ascii_case("api.github.com")
        || ALLOWED_HOSTS
            .iter()
            .any(|allowed| host.eq_ignore_ascii_case(allowed))
}

fn mirror_url(raw_url: &str) -> Option<String> {
    let rest = raw_url.strip_prefix("https://raw.githubusercontent.com/")?;
    let parts: Vec<&str> = rest.split('/').collect();
    if parts.len() < 4 || parts[..3].iter().any(|part| part.is_empty()) {
        return None;
    }
    Some(format!(
        "https://cdn.jsdelivr.net/gh/{}/{}@{}/{}",
        parts[0],
        parts[1],
        parts[2],
        parts[3..].join("/")
    ))
}

fn safe_file_name(file: &str) -> Result<&str, String> {
    let name = file.trim();
    if name.is_empty() {
        return Err("字体文件名是空的。".into());
    }
    if name == "." || name == ".." {
        return Err("字体文件名不合法。".into());
    }
    if name.contains('/') || name.contains('\\') || name.contains(':') {
        return Err("字体文件名包含非法路径字符。".into());
    }
    if name.ends_with('.') || name.ends_with(' ') {
        return Err("字体文件名不合法。".into());
    }
    if name
        .chars()
        .any(|c| c.is_control() || matches!(c, '<' | '>' | '"' | '|' | '?' | '*'))
    {
        return Err("字体文件名包含非法字符。".into());
    }
    let extension = Path::new(name)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase());
    match extension.as_deref() {
        Some("ttf" | "otf" | "ttc" | "otc") => Ok(name),
        _ => Err("不支持的字体扩展名。".into()),
    }
}

fn cache_valid(path: &Path, item: &MarketItem) -> bool {
    let Ok(meta) = fs::metadata(path) else {
        return false;
    };
    if !meta.is_file() || meta.len() == 0 || meta.len() > MAX_BYTES {
        return false;
    }
    if item.size > 0 && meta.len() != item.size {
        return false;
    }
    if !item.sha256.trim().is_empty() {
        let expected = item.sha256.trim().to_ascii_lowercase();
        if !is_sha256(&expected) {
            return false;
        }
        return hash_file(path)
            .map(|actual| actual == expected)
            .unwrap_or(false);
    }
    true
}

fn hash_file(path: &Path) -> Result<String, String> {
    let mut file = File::open(path).map_err(|err| format!("无法读取字体文件：{err}"))?;
    let mut hasher = Sha256::new();
    let mut buffer = [0u8; 64 * 1024];
    loop {
        let read = file
            .read(&mut buffer)
            .map_err(|err| format!("读取字体文件失败：{err}"))?;
        if read == 0 {
            break;
        }
        hasher.update(&buffer[..read]);
    }
    let digest = hasher.finalize();
    let mut out = String::with_capacity(64);
    for byte in digest.iter() {
        out.push_str(&format!("{byte:02x}"));
    }
    Ok(out)
}

fn is_sha256(value: &str) -> bool {
    value.len() == 64 && value.chars().all(|c| c.is_ascii_hexdigit())
}

fn temp_path(destination: &Path) -> PathBuf {
    let mut name = destination
        .file_name()
        .and_then(|name| name.to_str())
        .unwrap_or("font")
        .to_string();
    name.push_str(".part");
    destination.with_file_name(name)
}

fn registry_type(file_name: &str) -> &'static str {
    match Path::new(file_name)
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .as_deref()
    {
        Some("otf" | "otc") => "OpenType",
        _ => "TrueType",
    }
}

fn is_regular_style(style: &str) -> bool {
    matches!(
        style.trim().to_lowercase().as_str(),
        "regular" | "book" | "normal" | "常规" | "标准" | "正常"
    )
}

fn fallback_family(item: &MarketItem) -> String {
    if !item.family.trim().is_empty() {
        text(item.family.trim(), 200)
    } else {
        text(item.name.trim(), 200)
    }
}

fn default_installed_path(file_name: &str) -> String {
    std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .map(|base| {
            base.join("Microsoft")
                .join("Windows")
                .join("Fonts")
                .join(file_name)
        })
        .map(|path| path.to_string_lossy().into_owned())
        .unwrap_or_default()
}

fn sample_for(script: &str) -> &'static str {
    match script {
        "zh" => "滚滚长江东逝水",
        "ja" => "いろはにほへと",
        "ko" => "다람쥐 헌 쳇바퀴",
        _ => "The quick brown fox",
    }
}

fn is_all(value: &str) -> bool {
    value.is_empty() || value.eq_ignore_ascii_case("all")
}

fn search_text(item: &MarketItem) -> String {
    let mut out = String::new();
    let fields = [
        item.id.as_str(),
        item.name.as_str(),
        item.family.as_str(),
        item.publisher.as_str(),
        item.description.as_str(),
        item.category.as_str(),
        item.source.as_str(),
    ];
    for field in fields {
        push_search_text(&mut out, field);
    }
    for alias in &item.aliases {
        push_search_text(&mut out, alias);
    }
    for tag in &item.tags {
        push_search_text(&mut out, tag);
    }
    out
}

fn push_search_text(out: &mut String, value: &str) {
    for c in value.to_lowercase().chars() {
        if !c.is_whitespace() {
            out.push(c);
        }
    }
}

fn normalize_name(value: &str) -> String {
    value
        .to_lowercase()
        .chars()
        .filter(|c| c.is_ascii_alphanumeric() || ('\u{3400}'..='\u{9fff}').contains(c))
        .collect()
}
