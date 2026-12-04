//! 扫描本机字体：Windows 字体目录 + 注册表登记的外部字体路径。
use crate::core::font::{inspect_data, FaceInfo};
use crate::core::license::{self, LicenseInfo};
use crate::core::model::FontFile;
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

#[derive(Clone)]
pub struct ScannedFamily {
    pub family: String,
    pub files: Vec<FontFile>,
    pub infos: Vec<FaceInfo>,
    pub aliases: String,
    pub license: LicenseInfo,
}

#[derive(Default, Clone, Debug)]
pub struct ScanReport {
    pub files: usize,
    pub families: usize,
    pub added: usize,
    pub updated: usize,
    pub failed: usize,
}

pub fn system_font_dirs() -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    if let Ok(windir) = std::env::var("WINDIR") {
        dirs.push(Path::new(&windir).join("Fonts"));
    } else {
        dirs.push(PathBuf::from(r"C:\Windows\Fonts"));
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        dirs.push(Path::new(&local).join(r"Microsoft\Windows\Fonts"));
    }
    dirs.into_iter().filter(|d| d.is_dir()).collect()
}

#[cfg(windows)]
fn registry_font_paths() -> Vec<PathBuf> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
    use winreg::RegKey;

    let mut out = Vec::new();
    let roots = [
        (HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts"),
        (HKEY_CURRENT_USER, r"SOFTWARE\Microsoft\Windows NT\CurrentVersion\Fonts"),
    ];
    for (root, key) in roots {
        let Ok(k) = RegKey::predef(root).open_subkey(key) else {
            continue;
        };
        for (_name, value) in k.enum_values().flatten() {
            let s = value.to_string();
            let path = PathBuf::from(s.trim_matches('"'));
            if path.is_absolute() {
                out.push(path);
            } else {
                for dir in system_font_dirs() {
                    let candidate = dir.join(&path);
                    if candidate.exists() {
                        out.push(candidate);
                        break;
                    }
                }
            }
        }
    }
    out
}

#[cfg(not(windows))]
fn registry_font_paths() -> Vec<PathBuf> {
    Vec::new()
}

pub fn collect_candidates() -> Vec<PathBuf> {
    let mut files = Vec::new();
    let mut seen = std::collections::HashSet::new();
    for dir in system_font_dirs() {
        for entry in walkdir::WalkDir::new(&dir)
            .max_depth(12)
            .follow_links(false)
            .into_iter()
            .filter_map(|e| e.ok())
        {
            let path = entry.path();
            if entry.file_type().is_file() && crate::core::util::is_font_ext(path) {
                let key = path.to_string_lossy().to_ascii_lowercase();
                if seen.insert(key) {
                    files.push(path.to_path_buf());
                }
            }
        }
    }
    for path in registry_font_paths() {
        if path.is_file() && crate::core::util::is_font_ext(&path) {
            let key = path.to_string_lossy().to_ascii_lowercase();
            if seen.insert(key) {
                files.push(path);
            }
        }
    }
    files.sort();
    files
}

/// 扫描所有字体文件，按家族聚合。
pub fn scan_system<F: FnMut(usize, usize, &str)>(mut progress: F) -> (Vec<ScannedFamily>, ScanReport) {
    let candidates = collect_candidates();
    let total = candidates.len();
    let mut families: BTreeMap<String, ScannedFamily> = BTreeMap::new();
    let mut report = ScanReport {
        files: total,
        ..Default::default()
    };
    for (i, path) in candidates.iter().enumerate() {
        progress(i + 1, total, &path.file_name().unwrap_or_default().to_string_lossy());
        let bytes = match std::fs::read(path) {
            Ok(b) => b,
            Err(_) => {
                report.failed += 1;
                continue;
            }
        };
        let faces = match inspect_data(&bytes) {
            Ok(f) => f,
            Err(_) => {
                report.failed += 1;
                continue;
            }
        };
        for (index, face) in faces.into_iter().enumerate() {
            let record = FontFile {
                path: path.to_string_lossy().to_string(),
                original_name: path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default(),
                face: index as u32,
                style: face.style.clone(),
                postscript: face.postscript.clone(),
                registered: true,
                bytes: bytes.len() as u64,
                managed: false,
                hash: String::new(),
                version: face.version.clone(),
                available: Some(true),
                extra: Default::default(),
            };
            let entry = families
                .entry(face.family.clone())
                .or_insert_with(|| ScannedFamily {
                    family: face.family.clone(),
                    files: Vec::new(),
                    infos: Vec::new(),
                    aliases: String::new(),
                    license: LicenseInfo::default(),
                });
            entry.files.push(record);
            entry.infos.push(face);
        }
    }
    report.families = families.len();
    let mut out: Vec<ScannedFamily> = families.into_values().collect();
    for family in &mut out {
        let mut names: Vec<String> = Vec::new();
        let mut license_texts: Vec<String> = Vec::new();
        let mut paths: Vec<String> = Vec::new();
        for face in &family.infos {
            for name in face.aliases.split(" / ") {
                let name = name.trim();
                if !name.is_empty()
                    && !name.eq_ignore_ascii_case(&family.family)
                    && !names.iter().any(|seen| seen.eq_ignore_ascii_case(name))
                {
                    names.push(name.to_string());
                }
            }
            if !face.license_text.trim().is_empty() {
                license_texts.push(face.license_text.clone());
            }
        }
        for file in &family.files {
            if !paths.iter().any(|path| path.eq_ignore_ascii_case(&file.path)) {
                paths.push(file.path.clone());
            }
        }
        family.aliases = names.join(" / ").chars().take(1200).collect();
        family.license = license::infer(
            &family.family,
            &family.aliases,
            &license_texts.join("\n\n"),
            &paths,
            true,
        );
    }
    (out, report)
}
