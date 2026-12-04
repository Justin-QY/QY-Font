//! 字体文件解析：家族/样式名称、字符集覆盖、类型分类依据。
use serde::{Deserialize, Serialize};
use std::fs;

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Coverage {
    #[serde(default)]
    pub verified: bool,
    #[serde(default)]
    pub sample_han_complete: bool,
    pub scripts: Scripts,
    pub basic_latin: u32,
    pub digits: u32,
    pub character_count: u32,
    #[serde(flatten)]
    pub extra: serde_json::Map<String, serde_json::Value>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Scripts {
    pub latin: u32,
    pub han: u32,
    pub kana: u32,
    pub hangul: u32,
    pub cyrillic: u32,
    pub greek: u32,
    pub arabic: u32,
    pub hebrew: u32,
    pub devanagari: u32,
    pub thai: u32,
    pub other: u32,
    #[serde(flatten)]
    pub extra: serde_json::Map<String, serde_json::Value>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default, PartialEq)]
pub struct TraitFlags {
    pub variable: bool,
    pub italic: bool,
    pub narrow: bool,
    pub wide: bool,
}

/// 字体文件里某个字面的核心信息。
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct FaceInfo {
    pub family: String,
    pub style: String,
    pub postscript: String,
    /// 家族、全名等可用于搜索的别名，以 ` / ` 连接。
    pub aliases: String,
    /// 字体文件内记录的版本号。
    pub version: String,
    /// 字体文件内嵌的许可声明（name 表 license 记录）。
    pub license_text: String,
    pub coverage: Coverage,
    pub traits: TraitFlags,
}

fn script_of(cp: u32) -> Option<&'static str> {
    let ranges: [(&'static str, &[(u32, u32)]); 10] = [
        ("han", &[(0x3400, 0x4dbf), (0x4e00, 0x9fff), (0xf900, 0xfaff), (0x20000, 0x323af)]),
        ("kana", &[(0x3040, 0x30ff), (0x31f0, 0x31ff), (0xff66, 0xff9d)]),
        ("hangul", &[(0x1100, 0x11ff), (0x3130, 0x318f), (0xac00, 0xd7af)]),
        ("cyrillic", &[(0x400, 0x52f), (0x2de0, 0x2dff), (0xa640, 0xa69f)]),
        ("greek", &[(0x370, 0x3ff), (0x1f00, 0x1fff)]),
        ("arabic", &[(0x600, 0x6ff), (0x750, 0x77f), (0x8a0, 0x8ff), (0xfb50, 0xfdff)]),
        ("hebrew", &[(0x590, 0x5ff), (0xfb1d, 0xfb4f)]),
        ("devanagari", &[(0x900, 0x97f), (0xa8e0, 0xa8ff)]),
        ("thai", &[(0xe00, 0xe7f)]),
        ("other", &[]),
    ];
    for (name, rs) in ranges {
        if rs.iter().any(|(a, b)| cp >= *a && cp <= *b) {
            return Some(name);
        }
    }
    None
}

fn is_letter(cp: u32) -> bool {
    char::from_u32(cp).map(|c| c.is_alphabetic()).unwrap_or(false)
}

fn add_to_scripts(cov: &mut Coverage, cp: u32) {
    let s = &mut cov.scripts;
    let slot = script_of(cp);
    match slot {
        Some("han") => s.han += 1,
        Some("kana") => s.kana += 1,
        Some("hangul") => s.hangul += 1,
        Some("cyrillic") => s.cyrillic += 1,
        Some("greek") => s.greek += 1,
        Some("arabic") => s.arabic += 1,
        Some("hebrew") => s.hebrew += 1,
        Some("devanagari") => s.devanagari += 1,
        Some("thai") => s.thai += 1,
        _ => {
            let ch = char::from_u32(cp);
            match ch {
                Some(c) if matches!(c, '\u{0}'..='\u{7f}') && c.is_ascii() => {}
                _ => s.other += 1,
            }
        }
    }
}

/// 解析一个字体文件，返回其中每个字面的信息。
/// 解析失败时返回错误字符串。
pub fn inspect_file(path: &std::path::Path) -> Result<Vec<FaceInfo>, String> {
    let data = fs::read(path).map_err(|e| format!("读取失败：{e}"))?;
    inspect_data(&data)
}

pub fn inspect_data(data: &[u8]) -> Result<Vec<FaceInfo>, String> {
    let collection = ttf_parser::fonts_in_collection(data);
    let count = collection.unwrap_or(1).max(1);
    let mut out = Vec::new();
    for idx in 0..count {
        let face = match ttf_parser::Face::parse(data, idx) {
            Ok(f) => f,
            Err(e) => {
                if out.is_empty() {
                    return Err(format!("无法解析字体：{e:?}"));
                }
                continue;
            }
        };
        let mut family = String::new();
        let mut style = String::new();
        let mut postscript = String::new();
        let mut version = String::new();
        let mut license_text = String::new();
        let mut names_seen: Vec<String> = Vec::new();
        {
            for name in face.names() {
                let read = |n: &ttf_parser::name::Name| -> String {
                    n.to_string().unwrap_or_default()
                };
                match name.name_id {
                    ttf_parser::name_id::FAMILY | ttf_parser::name_id::TYPOGRAPHIC_FAMILY => {
                        let value = read(&name);
                        if family.is_empty() && !value.is_empty() {
                            family = value.clone();
                        }
                        if !value.is_empty() && !names_seen.contains(&value) {
                            names_seen.push(value);
                        }
                    }
                    ttf_parser::name_id::SUBFAMILY | ttf_parser::name_id::TYPOGRAPHIC_SUBFAMILY => {
                        if style.is_empty() {
                            let v = read(&name);
                            if !v.is_empty() {
                                style = v;
                            }
                        }
                    }
                    ttf_parser::name_id::POST_SCRIPT_NAME => {
                        if postscript.is_empty() {
                            postscript = read(&name);
                        }
                    }
                    ttf_parser::name_id::FULL_NAME
                    | ttf_parser::name_id::COMPATIBLE_FULL => {
                        let value = read(&name);
                        if !value.is_empty() && !names_seen.contains(&value) {
                            names_seen.push(value);
                        }
                    }
                    ttf_parser::name_id::VERSION => {
                        if version.is_empty() {
                            version = read(&name);
                        }
                    }
                    ttf_parser::name_id::LICENSE => {
                        if license_text.is_empty() {
                            license_text = read(&name);
                        }
                    }
                    _ => {}
                }
            }
        }
        let aliases: String = names_seen
            .iter()
            .map(|name| name.trim())
            .filter(|name| !name.is_empty())
            .collect::<Vec<_>>()
            .join(" / ")
            .chars()
            .take(1200)
            .collect();
        if family.is_empty() {
            family = format!(
                "未知字体 {}.{}",
                idx,
                data.len()
            );
        }
        if style.is_empty() {
            style = "Regular".into();
        }

        let mut cov = Coverage::default();
        let mut seen: Vec<u32> = Vec::new();
        if let Some(cm) = face.tables().cmap {
            for sub in cm.subtables {
                if !sub.is_unicode() {
                    continue;
                }
                sub.codepoints(|cp| seen.push(cp));
            }
        }
        seen.sort_unstable();
        seen.dedup();
        cov.verified = !seen.is_empty();
        cov.character_count = seen.len() as u32;
        let sample = ['滚', '滚', '长', '江', '东', '逝', '水'];
        cov.sample_han_complete = sample
            .iter()
            .all(|c| seen.binary_search(&(*c as u32)).is_ok());
        for cp in &seen {
            let cp = *cp;
            if (0x41..=0x5a).contains(&cp) || (0x61..=0x7a).contains(&cp) {
                cov.basic_latin += 1;
            }
            if (0x30..=0x39).contains(&cp) {
                cov.digits += 1;
            }
            if is_letter(cp) {
                if matches!(cp, 0x41..=0x5a | 0x61..=0x7a | 0xc0..=0x24f) {
                    cov.scripts.latin += 1;
                } else {
                    add_to_scripts(&mut cov, cp);
                }
            } else if !(cp < 0x80) {
                // 标点、符号、数字等不计入文字脚本
            }
        }

        let mut flags = TraitFlags::default();
        flags.variable = face.tables().fvar.is_some();
        flags.italic = face.is_italic() || face.is_oblique();
        use ttf_parser::os2::Width;
        match face.width() {
            Width::UltraCondensed
            | Width::ExtraCondensed
            | Width::Condensed
            | Width::SemiCondensed => flags.narrow = true,
            Width::SemiExpanded
            | Width::Expanded
            | Width::ExtraExpanded
            | Width::UltraExpanded => flags.wide = true,
            Width::Normal => {}
        }

        out.push(FaceInfo {
            family,
            style,
            postscript,
            aliases,
            version,
            license_text,
            coverage: cov,
            traits: flags,
        });
    }
    if out.is_empty() {
        return Err("字体中没有可用字面".into());
    }
    Ok(out)
}

/// 极简类型推断（结构与旧的 taxonomy 规则保持一致的常见分支）。
pub fn classify_name(name: &str, cov: &Coverage, flags: &TraitFlags) -> (String, String, String) {
    let n = name.to_lowercase();
    let has = |p: &[&str]| p.iter().any(|x| n.contains(x));
    let han = cov.scripts.han > 0;
    let (shape, subtype, why);
    if has(&["emoji", "symbol", "dingbat", "wingdings", "webdings", "awesome", "icon", "braille", "图标", "符号", "盲文"]) {
        (shape, subtype, why) = ("符号 / 图标".into(), String::new(), "字体名称中的符号类型标记".into());
    } else if has(&["monospace", "mono", "consolas", "courier", "等宽", "cascadia"]) || (!han && flags.narrow) {
        (shape, subtype, why) = ("等宽".into(), String::new(), "等宽标记或字体名称".into());
    } else if has(&["pixel", "bitmap", "点阵", "像素", "press start"]) {
        (shape, subtype, why) = ("像素 / 点阵".into(), String::new(), "字体名称中的点阵标记".into());
    } else if has(&["blackletter", "fraktur", "old english", "哥特", "黑字"]) {
        (shape, subtype, why) = ("哥特 / 黑字".into(), String::new(), "字体名称中的哥特标记".into());
    } else if has(&["仿宋", "fang song", "fangsong"]) {
        (shape, subtype, why) = ("衬线".into(), "仿宋".into(), "字体名称中的类型标记".into());
    } else if has(&["楷", "kai ti", "kaisho"]) {
        (shape, subtype, why) = ("书法".into(), "楷体".into(), "字体名称中的类型标记".into());
    } else if has(&["行书", "行書", "行楷", "行草"]) {
        (shape, subtype, why) = ("书法".into(), "行书".into(), "字体名称中的类型标记".into());
    } else if has(&["手写", "手寫", "handwriting", "cursive", "script"]) {
        let sub = if has(&["钢笔", "鋼筆"]) { "钢笔".to_string() } else { String::new() };
        (shape, subtype, why) = ("手写".into(), sub, "字体名称中的手写标记".into());
    } else if has(&["毛笔", "毛筆", "书法", "書法", "brush", "calligraph"]) {
        (shape, subtype, why) = ("书法".into(), String::new(), "字体名称中的书法标记".into());
    } else if has(&["圆体", "圓體", "丸", "rounded"]) {
        (shape, subtype, why) = ("无衬线".into(), "圆体".into(), "字体名称中的圆体标记".into());
    } else if has(&["黑", "等线", "sans", "gothic", "helvetica", "arial", "calibri", "aptos", "inter", "bebas"]) {
        let sub = if has(&["黑", "等线", "gothic"]) { "黑体".to_string() } else { String::new() };
        (shape, subtype, why) = ("无衬线".into(), sub, "字体名称中的类型标记".into());
    } else if has(&["宋", "明体", "明體", "明朝", "mincho", "serif", "times", "baskerville", "garamond", "georgia", "cambria"]) {
        let sub = if has(&["宋", "明体", "明體", "明朝", "mincho"]) { "宋体 / 明朝".to_string() } else { String::new() };
        (shape, subtype, why) = ("衬线".into(), sub, "字体名称中的类型标记".into());
    } else if has(&["display", "decorat", "stencil", "outline", "glare", "poster", "装饰", "展示", "海报", "卡通"]) {
        (shape, subtype, why) = ("展示 / 装饰".into(), String::new(), "名称中的装饰类标记".into());
    } else {
        (shape, subtype, why) = ("未分类".into(), String::new(), "暂无足够结构信息，可手动分类".into());
    }
    (shape, subtype, why)
}
