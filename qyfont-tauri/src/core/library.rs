//! 字体库存储：读写 catalog.json，原子写 + 备份，兼容旧的 Node 版格式。
use crate::core::font::FaceInfo;
use crate::core::model::{Catalog, Collection, FontEntry, FontFile, Settings};
use crate::core::util::{id_for, now_iso, text};
use sha2::{Digest, Sha256};
use std::fs;
use std::path::{Path, PathBuf};

pub struct Library {
    pub root: PathBuf,
    pub file: PathBuf,
    pub font_dir: PathBuf,
    pub data: Catalog,
    pub warning: String,
}

impl Library {
    pub fn open(root: &Path) -> Result<Self, String> {
        let root = root.to_path_buf();
        let file = root.join("catalog.json");
        let font_dir = root.join("fonts");
        fs::create_dir_all(&font_dir).map_err(|e| format!("无法创建数据目录：{e}"))?;
        let mut lib = Library {
            root,
            file,
            font_dir,
            data: Catalog::default(),
            warning: String::new(),
        };
        if lib.file.exists() {
            match lib.load_catalog(&lib.file) {
                Ok(data) => lib.data = data,
                Err(err) => {
                    let backup = lib.file.with_extension("json.bak");
                    if !backup.exists() {
                        return Err(format!(
                            "字体资料库无法读取（{err}），请先保留数据目录并恢复备份。"
                        ));
                    }
                    let data = lib.load_catalog(&backup)?;
                    lib.warning = "主资料库读取失败，已从上次备份恢复。请尽快导出备份。".into();
                    let corrupt = lib
                        .file
                        .with_extension(format!("json.corrupt-{}", chrono::Local::now().timestamp()));
                    let _ = fs::copy(&lib.file, corrupt);
                    let _ = fs::copy(&backup, &lib.file);
                    lib.data = data;
                }
            }
        }
        Ok(lib)
    }

    fn load_catalog(&self, file: &Path) -> Result<Catalog, String> {
        let raw = fs::read_to_string(file).map_err(|e| e.to_string())?;
        let catalog: Catalog = serde_json::from_str(&raw).map_err(|e| format!("JSON 格式错误：{e}"))?;
        self.validate(&catalog)?;
        Ok(catalog)
    }

    pub fn validate(&self, catalog: &Catalog) -> Result<(), String> {
        if catalog.format != "qyfont" || catalog.version != 1 {
            return Err("不是有效的 QY Font 备份。".into());
        }
        if catalog.fonts.len() > 50_000 {
            return Err("字体数量超出上限。".into());
        }
        let mut ids = std::collections::HashSet::new();
        for f in &catalog.fonts {
            if f.id.len() != 24 || !f.id.chars().all(|c| c.is_ascii_hexdigit()) {
                return Err("备份字体资料格式不正确。".into());
            }
            if !ids.insert(f.id.clone()) {
                return Err("备份中存在重复字体。".into());
            }
            if f.family.trim().is_empty() {
                return Err("备份字体资料格式不正确。".into());
            }
        }
        Ok(())
    }

    pub fn commit(&mut self, next: Catalog) -> Result<(), String> {
        self.validate(&next)?;
        let raw = serde_json::to_vec(&next).map_err(|e| e.to_string())?;
        let temp = self.file.with_extension("json.tmp");
        fs::write(&temp, &raw).map_err(|e| format!("写入失败：{e}"))?;
        if self.file.exists() {
            let _ = fs::copy(&self.file, self.file.with_extension("json.bak"));
        }
        fs::rename(&temp, &self.file).map_err(|e| format!("写入失败：{e}"))?;
        self.data = next;
        Ok(())
    }

    pub fn active(&self) -> impl Iterator<Item = &FontEntry> {
        self.data.fonts.iter().filter(|f| f.removed_at.is_none())
    }
    pub fn trashed(&self) -> impl Iterator<Item = &FontEntry> {
        self.data.fonts.iter().filter(|f| f.removed_at.is_some())
    }
    pub fn get(&self, id: &str) -> Option<&FontEntry> {
        self.data.fonts.iter().find(|f| f.id == id)
    }

    /// 扫描到字面后写入 / 合并字体记录。
    pub fn upsert_family(
        &mut self,
        family: &str,
        files: Vec<FontFile>,
        registered: bool,
        infos: &[FaceInfo],
    ) -> bool {
        self.upsert_family_with(family, files, registered, infos, None, "")
    }

    /// 扫描系统字体 / 监听文件夹时写入，并携带自动推断的授权与别名。
    pub fn upsert_scanned(
        &mut self,
        family: &str,
        files: Vec<FontFile>,
        registered: bool,
        infos: &[FaceInfo],
        aliases: &str,
        license: &crate::core::license::LicenseInfo,
    ) -> bool {
        self.upsert_family_with(
            family,
            files,
            registered,
            infos,
            Some(license),
            aliases,
        )
    }

    fn upsert_family_with(
        &mut self,
        family: &str,
        files: Vec<FontFile>,
        registered: bool,
        infos: &[FaceInfo],
        auto_license: Option<&crate::core::license::LicenseInfo>,
        aliases: &str,
    ) -> bool {
        let id = id_for(&format!("family:{family}"));
        if let Some(entry) = self.data.fonts.iter_mut().find(|f| f.id == id) {
            let mut changed = false;
            for f in files {
                if !entry
                    .files
                    .iter()
                    .any(|x| x.path.eq_ignore_ascii_case(&f.path) && x.face == f.face)
                {
                    entry.files.push(f);
                    changed = true;
                }
            }
            if entry.aliases.is_empty() && !aliases.trim().is_empty() {
                entry.aliases = text(aliases, 1200);
                changed = true;
            }
            if let Some(info) = auto_license {
                let manual_evidence = entry
                    .extra
                    .get("manualLicenseEvidence")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let auto_tracked = entry
                    .extra
                    .get("scanLicense")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                if !entry.manual_license
                    && !manual_evidence
                    && (entry.license == "unknown" || auto_tracked)
                {
                    apply_license(entry, info, infos);
                    changed = true;
                }
            }
            if !infos.is_empty() {
                let mut coverage = crate::core::font::Coverage::default();
                for info in infos {
                    coverage.verified |= info.coverage.verified;
                    coverage.sample_han_complete |= info.coverage.sample_han_complete;
                    coverage.character_count =
                        coverage.character_count.max(info.coverage.character_count);
                    coverage.basic_latin =
                        coverage.basic_latin.max(info.coverage.basic_latin);
                    coverage.digits = coverage.digits.max(info.coverage.digits);
                    let s = &info.coverage.scripts;
                    let t = &mut coverage.scripts;
                    t.latin = t.latin.max(s.latin);
                    t.han = t.han.max(s.han);
                    t.kana = t.kana.max(s.kana);
                    t.hangul = t.hangul.max(s.hangul);
                    t.cyrillic = t.cyrillic.max(s.cyrillic);
                    t.greek = t.greek.max(s.greek);
                    t.arabic = t.arabic.max(s.arabic);
                    t.hebrew = t.hebrew.max(s.hebrew);
                    t.devanagari = t.devanagari.max(s.devanagari);
                    t.thai = t.thai.max(s.thai);
                    t.other = t.other.max(s.other);
                }
                if entry.coverage.as_ref().map(|c| !c.verified).unwrap_or(true) {
                    entry.coverage = Some(coverage);
                    changed = true;
                }
            }
            entry.removed_at = None;
            return changed;
        }

        let mut coverage = crate::core::font::Coverage::default();
        let mut traits = crate::core::font::TraitFlags::default();
        for info in infos {
            coverage.verified |= info.coverage.verified;
            coverage.sample_han_complete |= info.coverage.sample_han_complete;
            coverage.character_count = coverage.character_count.max(info.coverage.character_count);
            coverage.basic_latin = coverage.basic_latin.max(info.coverage.basic_latin);
            coverage.digits = coverage.digits.max(info.coverage.digits);
            let s = &info.coverage.scripts;
            let t = &mut coverage.scripts;
            t.latin = t.latin.max(s.latin);
            t.han = t.han.max(s.han);
            t.kana = t.kana.max(s.kana);
            t.hangul = t.hangul.max(s.hangul);
            t.cyrillic = t.cyrillic.max(s.cyrillic);
            t.greek = t.greek.max(s.greek);
            t.arabic = t.arabic.max(s.arabic);
            t.hebrew = t.hebrew.max(s.hebrew);
            t.devanagari = t.devanagari.max(s.devanagari);
            t.thai = t.thai.max(s.thai);
            t.other = t.other.max(s.other);
            traits.variable |= info.traits.variable;
            traits.italic |= info.traits.italic;
            traits.narrow |= info.traits.narrow;
            traits.wide |= info.traits.wide;
        }
        let (shape, subtype, basis) = crate::core::font::classify_name(family, &coverage, &traits);
        let mut trait_names = Vec::new();
        if traits.variable {
            trait_names.push("可变字体".to_string());
        }
        if traits.italic {
            trait_names.push("含斜体".to_string());
        }
        if traits.narrow {
            trait_names.push("含窄体".to_string());
        }
        if traits.wide {
            trait_names.push("含宽体".to_string());
        }
        let entry = FontEntry {
            id,
            family: text(family, 200),
            aliases: text(aliases, 1200),
            files,
            license: auto_license
                .map(|info| info.license.clone())
                .unwrap_or_else(|| "unknown".into()),
            original_category: auto_license
                .map(|info| info.category.clone())
                .unwrap_or_else(|| "待核实".into()),
            basis: match auto_license {
                Some(info) if !info.basis.trim().is_empty() => text(&info.basis, 3000),
                _ if registered => "Windows 已安装字体；请补充授权依据".into(),
                _ => "扫描本机字体时自动收录；请补充授权依据".into(),
            },
            license_source: auto_license
                .map(|info| text(&info.source, 4000))
                .unwrap_or_default(),
            license_note: auto_license
                .map(|info| text(&info.note, 4000))
                .unwrap_or_default(),
            license_text: infos
                .iter()
                .map(|info| info.license_text.as_str())
                .filter(|text| !text.trim().is_empty())
                .collect::<Vec<_>>()
                .join("\n\n")
                .chars()
                .take(15000)
                .collect(),
            favorite: false,
            tags: Vec::new(),
            collections: Vec::new(),
            shape,
            subtype,
            note: String::new(),
            origin: "system".into(),
            manual_license: false,
            manual_shape: false,
            manual_subtype: false,
            created_at: now_iso(),
            updated_at: String::new(),
            removed_at: None,
            coverage: Some(coverage),
            traits: trait_names,
            classification_basis: basis,
            file_status: String::new(),
            extra: Default::default(),
        };
        self.data.fonts.push(entry);
        true
    }

    pub fn set_favorite(&mut self, id: &str, value: bool) -> Result<(), String> {
        let mut next = self.clone_data();
        if let Some(f) = next.fonts.iter_mut().find(|f| f.id == id) {
            f.favorite = value;
            f.updated_at = now_iso();
        } else {
            return Err("没有找到这款字体。".into());
        }
        self.commit(next)
    }

    pub fn update_fields(&mut self, id: &str, patch: Patch) -> Result<(), String> {
        let mut next = self.clone_data();
        let entry = next
            .fonts
            .iter_mut()
            .find(|f| f.id == id)
            .ok_or("没有找到这款字体。")?;
        if let Some(v) = patch.favorite {
            entry.favorite = v;
        }
        if let Some(license) = patch.license {
            if !crate::core::model::LICENSES.contains(&license.as_str()) {
                return Err("未知的授权标签。".into());
            }
            entry.license = license;
            entry.manual_license = true;
        }
        if let Some(shape) = patch.shape {
            entry.shape = text(&shape, 80);
            entry.manual_shape = true;
        }
        if let Some(subtype) = patch.subtype {
            entry.subtype = text(&subtype, 80);
            entry.manual_subtype = true;
        }
        if let Some(tags) = patch.tags {
            let mut seen = std::collections::HashSet::new();
            entry.tags = tags
                .into_iter()
                .map(|t| text(&t, 40).trim().to_string())
                .filter(|t| !t.is_empty() && seen.insert(t.clone()))
                .take(100)
                .collect();
        }
        if let Some(cols) = patch.collections {
            entry.collections.retain(|c| cols.contains(c));
            for c in cols {
                if next.collections.iter().any(|x| x.id == c) && !entry.collections.contains(&c) {
                    entry.collections.push(c);
                }
            }
        }
        if let Some(v) = patch.note {
            entry.note = text(&v, 5000);
        }
        if let Some(v) = patch.license_source {
            if entry.license_source != text(&v, 5000) {
                entry.manual_license = true;
            }
            entry.license_source = text(&v, 5000);
        }
        if let Some(v) = patch.license_note {
            entry.license_note = text(&v, 5000);
        }
        entry.updated_at = now_iso();
        self.commit(next)
    }

    pub fn set_removed(&mut self, ids: &[String], removed: bool) -> Result<(), String> {
        let mut next = self.clone_data();
        for f in next.fonts.iter_mut() {
            if ids.contains(&f.id) {
                f.removed_at = if removed { Some(now_iso()) } else { None };
                f.updated_at = now_iso();
            }
        }
        self.commit(next)
    }

    pub fn create_collection(&mut self, name: &str) -> Result<Collection, String> {
        let name = text(name, 60).trim().to_string();
        if name.is_empty() {
            return Err("请输入分类名称。".into());
        }
        if self.data.collections.iter().any(|c| c.name.eq_ignore_ascii_case(&name)) {
            return Err("这个分类已经存在。".into());
        }
        let mut next = self.clone_data();
        let c = Collection {
            id: random_id(),
            name,
            extra: Default::default(),
        };
        next.collections.push(c.clone());
        self.commit(next)?;
        Ok(c)
    }

    pub fn assign_collection(&mut self, ids: &[String], cid: &str, member: bool) -> Result<usize, String> {
        let mut next = self.clone_data();
        if !next.collections.iter().any(|c| c.id == cid) {
            return Err("分类不存在。".into());
        }
        let mut changed = 0;
        for f in next.fonts.iter_mut() {
            if !ids.contains(&f.id) {
                continue;
            }
            let has = f.collections.iter().any(|x| x == cid);
            if has == member {
                continue;
            }
            if member {
                f.collections.push(cid.to_string());
            } else {
                f.collections.retain(|x| x != cid);
            }
            f.updated_at = now_iso();
            changed += 1;
        }
        if changed > 0 {
            self.commit(next)?;
        }
        Ok(changed)
    }

    pub fn delete_collection(&mut self, cid: &str) -> Result<(), String> {
        let mut next = self.clone_data();
        next.collections.retain(|c| c.id != cid);
        for f in next.fonts.iter_mut() {
            f.collections.retain(|x| x != cid);
        }
        self.commit(next)
    }

    pub fn rename_collection(&mut self, cid: &str, name: &str) -> Result<(), String> {
        let name = text(name, 60).trim().to_string();
        if name.is_empty() {
            return Err("分类名称不能为空。".into());
        }
        let mut next = self.clone_data();
        if next
            .collections
            .iter()
            .any(|c| c.id != cid && c.name.eq_ignore_ascii_case(&name))
        {
            return Err("名称为空或已存在。".into());
        }
        let c = next
            .collections
            .iter_mut()
            .find(|c| c.id == cid)
            .ok_or("分类不存在。")?;
        c.name = name;
        self.commit(next)
    }

    pub fn import_font_file(&mut self, path: &Path) -> Result<ImportResult, String> {
        let ext = path
            .extension()
            .and_then(|e| e.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        if !["ttf", "otf", "ttc", "otc", "woff", "woff2"].contains(&ext.as_str()) {
            return Err("只支持 TTF、OTF、TTC、OTC、WOFF、WOFF2 字体。".into());
        }
        let bytes = fs::read(path).map_err(|e| format!("读取失败：{e}"))?;
        if bytes.len() > 150 * 1024 * 1024 {
            return Err("字体文件超过 150MB。".into());
        }
        let hash = hex(&Sha256::digest(&bytes));
        if let Some(existing) = self
            .data
            .fonts
            .iter()
            .find(|f| f.files.iter().any(|x| x.hash == hash))
        {
            let id = existing.id.clone();
            let family = existing.family.clone();
            if self.get(&id).map(|f| f.removed_at.is_some()).unwrap_or(false) {
                self.set_removed(&[id.clone()], false)?;
            }
            return Ok(ImportResult {
                duplicate: true,
                family,
                ids: vec![id],
            });
        }
        let faces = crate::core::font::inspect_data(&bytes)?;
        fs::create_dir_all(&self.font_dir).map_err(|e| e.to_string())?;
        let destination = self.font_dir.join(format!("{hash}.{ext}"));
        if !destination.exists() {
            fs::write(&destination, &bytes).map_err(|e| format!("保存副本失败：{e}"))?;
        }
        let mut ids = Vec::new();
        let mut families = Vec::new();
        for (index, face) in faces.iter().enumerate() {
            let record = FontFile {
                path: destination.to_string_lossy().to_string(),
                original_name: path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default(),
                face: index as u32,
                style: face.style.clone(),
                postscript: face.postscript.clone(),
                registered: false,
                bytes: bytes.len() as u64,
                managed: true,
                hash: hash.clone(),
                version: String::new(),
                available: Some(true),
                extra: Default::default(),
            };
            self.upsert_family(&face.family, vec![record], false, &[face.clone()]);
            ids.push(id_for(&format!("family:{}", face.family)));
            families.push(face.family.clone());
        }
        Ok(ImportResult {
            duplicate: false,
            family: families.join(" / "),
            ids,
        })
    }

    /// 引用原位置的字体文件（不复制），用于监听文件夹。
    pub fn import_font_reference(
        &mut self,
        path: &Path,
        origin: &str,
    ) -> Result<ImportResult, String> {
        let result = self.import_font_reference_inner(path, origin)?;
        if !result.duplicate {
            let data = self.data.clone();
            self.commit(data)?;
        }
        Ok(result)
    }

    /// 批量引用原位置字体，只写一次资料库。
    pub fn import_font_references(&mut self, paths: &[PathBuf], origin: &str) -> usize {
        let mut added = 0;
        for path in paths {
            if let Ok(result) = self.import_font_reference_inner(path, origin) {
                if !result.duplicate {
                    added += 1;
                }
            }
        }
        if added > 0 {
            let data = self.data.clone();
            let _ = self.commit(data);
        }
        added
    }

    fn import_font_reference_inner(
        &mut self,
        path: &Path,
        origin: &str,
    ) -> Result<ImportResult, String> {
        if !crate::core::util::is_font_ext(path) {
            return Err("不是支持的字体文件。".into());
        }
        let bytes = fs::read(path).map_err(|e| format!("读取失败：{e}"))?;
        if bytes.len() > 150 * 1024 * 1024 {
            return Err("字体文件超过 150MB。".into());
        }
        let hash = hex(&Sha256::digest(&bytes));
        if let Some(existing) = self
            .data
            .fonts
            .iter()
            .find(|f| {
                f.files.iter().any(|x| {
                    x.hash == hash && x.path == path.to_string_lossy().to_string()
                })
            })
        {
            return Ok(ImportResult {
                duplicate: true,
                family: existing.family.clone(),
                ids: vec![existing.id.clone()],
            });
        }
        let faces = crate::core::font::inspect_data(&bytes)?;
        let mut ids = Vec::new();
        let mut families = Vec::new();
        for (index, face) in faces.iter().enumerate() {
            let record = FontFile {
                path: path.to_string_lossy().to_string(),
                original_name: path
                    .file_name()
                    .map(|n| n.to_string_lossy().to_string())
                    .unwrap_or_default(),
                face: index as u32,
                style: face.style.clone(),
                postscript: face.postscript.clone(),
                registered: false,
                bytes: bytes.len() as u64,
                managed: false,
                hash: hash.clone(),
                version: String::new(),
                available: Some(true),
                extra: Default::default(),
            };
            let existed = self
                .data
                .fonts
                .iter()
                .any(|f| f.family == face.family);
            let auto = if origin == "imported" {
                None
            } else {
                Some(crate::core::license::infer(
                    &face.family,
                    &face.aliases,
                    &face.license_text,
                    &[path.to_string_lossy().to_string()],
                    false,
                ))
            };
            match &auto {
                Some(info) => {
                    self.upsert_scanned(
                        &face.family,
                        vec![record],
                        false,
                        std::slice::from_ref(face),
                        &face.aliases,
                        info,
                    );
                }
                None => {
                    self.upsert_family(&face.family, vec![record], false, std::slice::from_ref(face));
                }
            }
            let id = id_for(&format!("family:{}", face.family));
            if !existed {
                if let Some(entry) = self.data.fonts.iter_mut().find(|f| f.id == id) {
                    entry.origin = origin.to_string();
                    if origin == "watched" {
                        entry.basis = "监听文件夹自动收录；请补充授权依据".into();
                    }
                }
            }
            ids.push(id);
            families.push(face.family.clone());
        }
        Ok(ImportResult {
            duplicate: false,
            family: families.join(" / "),
            ids,
        })
    }

    fn under_font_dir(&self, path: &str) -> bool {
        let root = self
            .font_dir
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .to_lowercase();
        let candidate = Path::new(path)
            .to_string_lossy()
            .trim_start_matches(r"\\?\")
            .to_lowercase();
        candidate.starts_with(&format!("{root}\\")) && crate::core::util::is_font_ext(Path::new(path))
    }

    /// 选择中由 QY Font 保管且仍在独立库目录内的字体文件。
    pub fn managed_deletion_files(&self, ids: &[String]) -> Vec<PathBuf> {
        let mut seen = std::collections::HashSet::new();
        let mut files = Vec::new();
        for font in self.data.fonts.iter().filter(|f| ids.contains(&f.id)) {
            for file in &font.files {
                if file.managed
                    && self.under_font_dir(&file.path)
                    && seen.insert(file.path.to_ascii_lowercase())
                {
                    files.push(PathBuf::from(&file.path));
                }
            }
        }
        files
    }

    /// 文件移入回收站后同步资料库状态。
    pub fn apply_recycled_files(&mut self, deleted: &[PathBuf]) -> Result<usize, String> {
        let deleted: std::collections::HashSet<String> = deleted
            .iter()
            .map(|p| p.to_string_lossy().to_ascii_lowercase())
            .collect();
        let mut next = self.clone_data();
        let mut affected = 0;
        for font in next.fonts.iter_mut() {
            let mut touched = false;
            for file in font.files.iter_mut() {
                if deleted.contains(&file.path.to_ascii_lowercase()) {
                    file.available = Some(false);
                    touched = true;
                }
            }
            if touched {
                affected += 1;
                font.file_status =
                    "导入副本已移至 Windows 回收站；还原文件后可继续使用。".into();
                if !font.files.iter().any(|f| Path::new(&f.path).exists()) {
                    font.removed_at = Some(crate::core::model::now_iso());
                }
                font.updated_at = crate::core::model::now_iso();
            }
        }
        if affected > 0 {
            self.commit(next)?;
        }
        Ok(affected)
    }

    pub fn export_fonts(&self, ids: &[String], directory: &Path) -> Result<ExportResult, String> {
        let mut result = ExportResult::default();
        let mut seen = std::collections::HashSet::new();
        for id in ids {
            let Some(font) = self.get(id) else { continue };
            for file in &font.files {
                if !seen.insert(file.path.clone()) {
                    continue;
                }
                let src = Path::new(&file.path);
                if !src.exists() {
                    result.failed.push((file.path.clone(), "原文件不存在".into()));
                    continue;
                }
                let name = if file.original_name.is_empty() {
                    src.file_name()
                        .unwrap_or_default()
                        .to_string_lossy()
                        .to_string()
                } else {
                    file.original_name.clone()
                };
                let dest = directory.join(&name);
                if dest.exists() {
                    let same = fs::read(&dest)
                        .map(|b| hex(&Sha256::digest(&b)) == hex(&Sha256::digest(&fs::read(src).unwrap_or_default())))
                        .unwrap_or(false);
                    if same {
                        result.skipped.push(dest.to_string_lossy().to_string());
                        continue;
                    }
                    let stem = Path::new(&name).file_stem().unwrap_or_default().to_string_lossy();
                    let ext = Path::new(&name).extension().unwrap_or_default().to_string_lossy();
                    let mut suffix = 0;
                    let short_hash = &file.hash[..8.min(file.hash.len())];
                    let mut candidate = if ext.is_empty() {
                        directory.join(format!("{stem}-{short_hash}"))
                    } else {
                        directory.join(format!("{stem}-{short_hash}.{ext}"))
                    };
                    while candidate.exists() {
                        suffix += 1;
                        candidate = if ext.is_empty() {
                            directory.join(format!("{stem}-{short_hash}-{suffix}"))
                        } else {
                            directory.join(format!("{stem}-{short_hash}-{suffix}.{ext}"))
                        };
                    }
                    match fs::copy(src, &candidate) {
                        Ok(_) => result.exported.push(candidate.to_string_lossy().to_string()),
                        Err(e) => result.failed.push((file.path.clone(), e.to_string())),
                    }
                    continue;
                }
                match fs::copy(src, &dest) {
                    Ok(_) => result.exported.push(dest.to_string_lossy().to_string()),
                    Err(e) => result.failed.push((file.path.clone(), e.to_string())),
                }
            }
        }
        Ok(result)
    }

    pub fn update_settings(&mut self, s: &Settings) -> Result<(), String> {
        let mut next = self.clone_data();
        next.settings = s.clone();
        self.commit(next)
    }

    fn clone_data(&self) -> Catalog {
        self.data.clone()
    }
}

/// 把自动推断出的授权信息写入字体记录，并标记为“可自动更新”。
fn apply_license(
    entry: &mut FontEntry,
    info: &crate::core::license::LicenseInfo,
    infos: &[FaceInfo],
) {
    entry.license = info.license.clone();
    entry.original_category = info.category.clone();
    entry.basis = text(&info.basis, 3000);
    entry.license_source = text(&info.source, 4000);
    entry.license_note = text(&info.note, 4000);
    let text_value = infos
        .iter()
        .map(|face| face.license_text.as_str())
        .filter(|value| !value.trim().is_empty())
        .collect::<Vec<_>>()
        .join("\n\n");
    if !text_value.is_empty() {
        entry.license_text = text_value.chars().take(15000).collect();
    }
    entry
        .extra
        .insert("scanLicense".into(), serde_json::json!(info.license != "unknown"));
}

fn random_id() -> String {
    use std::time::SystemTime;
    let nanos = SystemTime::now()
        .duration_since(SystemTime::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut hasher = Sha256::new();
    hasher.update(nanos.to_le_bytes());
    hasher.update(std::process::id().to_le_bytes());
    hex(&hasher.finalize())[..24].to_string()
}

fn hex(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        s.push_str(&format!("{b:02x}"));
    }
    s
}

#[derive(Default, Clone, Debug)]
pub struct Patch {
    pub favorite: Option<bool>,
    pub license: Option<String>,
    pub shape: Option<String>,
    pub subtype: Option<String>,
    pub tags: Option<Vec<String>>,
    pub collections: Option<Vec<String>>,
    pub note: Option<String>,
    pub license_source: Option<String>,
    pub license_note: Option<String>,
}

pub struct ImportResult {
    pub duplicate: bool,
    pub family: String,
    pub ids: Vec<String>,
}

#[derive(Default, Clone, Debug)]
pub struct ExportResult {
    pub exported: Vec<String>,
    pub skipped: Vec<String>,
    pub failed: Vec<(String, String)>,
}
