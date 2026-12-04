//! Tauri 命令：把 Electron 版 `fonts:*` IPC 完整映射到 Rust 核心库。
use crate::state::{settings_value, snapshot, AppState};
use crate::core::library::{Library, Patch};
use crate::core::model::{Catalog, FontFile, FontEntry, Settings};
use crate::core::{adobe, market, scan, util, watch};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, Manager, State};

fn arg<'a>(args: &'a [Value], index: usize) -> Option<&'a Value> {
    args.get(index)
}

fn str_arg(args: &[Value], index: usize) -> Result<String, String> {
    arg(args, index)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string())
        .ok_or_else(|| "参数格式错误。".to_string())
}

fn ids_arg(args: &[Value], index: usize) -> Result<Vec<String>, String> {
    let Some(value) = arg(args, index) else {
        return Err("字体选择无效。".into());
    };
    let Some(arr) = value.as_array() else {
        return Err("字体选择无效。".into());
    };
    if arr.is_empty() || arr.len() > 10_000 {
        return Err("字体选择无效。".into());
    }
    let ids: Vec<String> = arr
        .iter()
        .filter_map(|v| v.as_str().map(|s| s.to_string()))
        .collect();
    if ids.len() != arr.len() {
        return Err("字体选择无效。".into());
    }
    Ok(ids)
}

fn patch_from(value: &Value) -> Result<Patch, String> {
    let obj = value
        .as_object()
        .ok_or_else(|| "字体资料格式错误。".to_string())?;
    let mut patch = Patch::default();
    if let Some(v) = obj.get("favorite").and_then(|v| v.as_bool()) {
        patch.favorite = Some(v);
    }
    if let Some(v) = obj.get("license").and_then(|v| v.as_str()) {
        patch.license = Some(v.to_string());
    }
    if let Some(v) = obj.get("shape").and_then(|v| v.as_str()) {
        patch.shape = Some(v.to_string());
    }
    if let Some(v) = obj.get("subtype").and_then(|v| v.as_str()) {
        patch.subtype = Some(v.to_string());
    }
    if let Some(arr) = obj.get("tags").and_then(|v| v.as_array()) {
        patch.tags = Some(
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect(),
        );
    }
    if let Some(arr) = obj.get("collections").and_then(|v| v.as_array()) {
        patch.collections = Some(
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect(),
        );
    }
    if let Some(v) = obj.get("note").and_then(|v| v.as_str()) {
        patch.note = Some(v.to_string());
    }
    if let Some(v) = obj.get("licenseSource").and_then(|v| v.as_str()) {
        patch.license_source = Some(v.to_string());
    }
    if let Some(v) = obj.get("licenseNote").and_then(|v| v.as_str()) {
        patch.license_note = Some(v.to_string());
    }
    Ok(patch)
}

fn font_json(font: &FontEntry) -> Value {
    serde_json::to_value(font).unwrap_or(Value::Null)
}

fn progress(app: &AppHandle, stage: &str, current: usize, total: usize, detail: &str) {
    let _ = app.emit(
        "fonts:progress",
        json!({ "stage": stage, "current": current, "total": total, "detail": detail }),
    );
}

pub fn run_scan(app: &AppHandle, state: &AppState) -> Result<Value, String> {
    if state.scanning.swap(true, Ordering::SeqCst) {
        return Err("正在扫描电脑字体，请稍候。".into());
    }
    state.busy.store(true, Ordering::SeqCst);
    state
        .watch
        .lock()
        .map(|_| ())
        .unwrap_or_default();
    let app_for_scan = app.clone();
    progress(app, "查找本机字体", 0, 1, "正在读取系统和当前用户的已安装字体");
    let (families, report) = scan::scan_system(|done, total, name| {
        let _ = app_for_scan.emit(
            "fonts:progress",
            json!({ "stage": "扫描本机字体", "current": done, "total": total, "detail": name }),
        );
    });
    let mut added = 0usize;
    let mut updated = 0usize;
    let result = state.with_library(|lib| {
        for fam in &families {
            let existed = lib.data.fonts.iter().any(|f| f.family == fam.family);
            lib.upsert_scanned(
                &fam.family,
                fam.files.clone(),
                true,
                &fam.infos,
                &fam.aliases,
                &fam.license,
            );
            if existed {
                updated += 1;
            } else {
                added += 1;
            }
        }
        let scan_report = json!({
            "at": crate::core::model::now_iso(),
            "checked": report.files,
            "parsed": report.files,
            "failed": report.failed,
            "failures": [],
            "added": added,
            "duplicateFiles": 0
        });
        lib.data
            .settings
            .extra
            .insert("lastSystemScan".into(), scan_report);
        lib.data
            .settings
            .extra
            .insert("systemScanCompleted".into(), json!(true));
        let data = lib.data.clone();
        lib.commit(data)?;
        Ok(())
    });
    state.scanning.store(false, Ordering::SeqCst);
    state.busy.store(false, Ordering::SeqCst);
    progress(app, "完成", 1, 1, "");
    result?;
    let snap = snapshot(state);
    let _ = app.emit(
        "fonts:libraryChanged",
        json!({
            "snapshot": snap,
            "kind": "system",
            "result": { "checked": report.files, "added": added, "failed": report.failed }
        }),
    );
    Ok(json!({
        "checked": report.files,
        "added": added,
        "updated": updated,
        "failed": report.failed,
        "snapshot": snap
    }))
}

fn maybe_start_auto_scan(app: &AppHandle, state: &AppState) {
    if state.auto_scan_started.swap(true, Ordering::SeqCst) {
        return;
    }
    let auto = state
        .library
        .lock()
        .ok()
        .and_then(|guard| {
            guard
                .as_ref()
                .map(|lib| lib.data.settings.auto_scan_on_launch.unwrap_or(false))
        })
        .unwrap_or(false);
    if !auto {
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        crate::core::win::lower_current_thread();
        std::thread::sleep(std::time::Duration::from_millis(500));
        let state = handle.state::<AppState>();
        let _ = run_scan(&handle, &state);
    });
}

#[tauri::command]
pub fn fonts_boot(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    maybe_start_auto_scan(&app, &state);
    Ok(snapshot(&state))
}

#[tauri::command]
pub fn fonts_update(
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let id = str_arg(&args, 0)?;
    let patch = patch_from(arg(&args, 1).ok_or_else(|| "字体资料格式错误。".to_string())?)?;
    state.with_library(|lib| {
        lib.update_fields(&id, patch)?;
        let font = lib.get(&id).cloned().ok_or_else(|| "没有找到这款字体。".to_string())?;
        Ok(font_json(&font))
    })
}

#[tauri::command]
pub fn fonts_batch(
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let ids = ids_arg(&args, 0)?;
    let patch = patch_from(arg(&args, 1).ok_or_else(|| "字体资料格式错误。".to_string())?)?;
    state.with_library(|lib| {
        for id in &ids {
            lib.update_fields(id, patch.clone())?;
        }
        Ok(())
    })?;
    Ok(snapshot(&state))
}

#[tauri::command]
pub fn fonts_create_collection(
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let name = str_arg(&args, 0)?;
    state.with_library(|lib| lib.create_collection(&name).map(|_| ()))?;
    Ok(snapshot(&state))
}

#[tauri::command]
pub fn fonts_assign_collection(
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let ids = ids_arg(&args, 0)?;
    let cid = str_arg(&args, 1)?;
    let member = arg(&args, 2)
        .and_then(|v| v.as_bool())
        .ok_or_else(|| "分类或操作无效。".to_string())?;
    let changed = state.with_library(|lib| lib.assign_collection(&ids, &cid, member))?;
    Ok(json!({ "changed": changed, "snapshot": snapshot(&state) }))
}

#[tauri::command]
pub fn fonts_create_collection_for_fonts(
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let name = str_arg(&args, 0)?;
    let ids = ids_arg(&args, 1)?;
    let (collection, created, changed) = state.with_library(|lib| {
        let existed = lib
            .data
            .collections
            .iter()
            .find(|c| c.name.eq_ignore_ascii_case(name.trim()))
            .cloned();
        if let Some(collection) = existed {
            let changed = lib.assign_collection(&ids, &collection.id, true)?;
            return Ok((collection, false, changed));
        }
        let collection = lib.create_collection(&name)?;
        let changed = lib.assign_collection(&ids, &collection.id, true)?;
        Ok((collection, true, changed))
    })?;
    Ok(json!({
        "collection": collection,
        "created": created,
        "changed": changed,
        "snapshot": snapshot(&state)
    }))
}

#[tauri::command]
pub fn fonts_rename_collection(
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let id = str_arg(&args, 0)?;
    let name = str_arg(&args, 1)?;
    state.with_library(|lib| lib.rename_collection(&id, &name))?;
    Ok(snapshot(&state))
}

#[tauri::command]
pub fn fonts_delete_collection(
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let id = str_arg(&args, 0)?;
    let name = state.with_library(|lib| {
        lib.data
            .collections
            .iter()
            .find(|c| c.id == id)
            .map(|c| c.name.clone())
            .ok_or_else(|| "分类不存在。".to_string())
    })?;
    let answer = rfd::MessageDialog::new()
        .set_level(rfd::MessageLevel::Warning)
        .set_title("删除分类")
        .set_description(format!("删除“{name}”分类？\n\n字体和收藏会保留，只移除这个分类。"))
        .set_buttons(rfd::MessageButtons::YesNo)
        .show();
    if answer != rfd::MessageDialogResult::Yes {
        return Ok(snapshot(&state));
    }
    state.with_library(|lib| lib.delete_collection(&id))?;
    Ok(snapshot(&state))
}

fn import_paths_sync(
    app: &AppHandle,
    state: &AppState,
    paths: &[PathBuf],
) -> Result<Value, String> {
    let mut imported = Vec::new();
    let mut duplicates = Vec::new();
    let mut failed = Vec::new();
    state.with_library(|lib| {
        for (index, path) in paths.iter().enumerate() {
            let name = path
                .file_name()
                .map(|n| n.to_string_lossy().to_string())
                .unwrap_or_default();
            progress(app, "导入字体", index + 1, paths.len(), &name);
            match lib.import_font_file(path) {
                Ok(result) => {
                    let item = json!({
                        "duplicate": result.duplicate,
                        "family": result.family,
                        "ids": result.ids
                    });
                    if result.duplicate {
                        duplicates.push(item);
                    } else {
                        imported.push(item);
                    }
                }
                Err(error) => failed.push(json!({
                    "file": path.to_string_lossy(),
                    "error": error
                })),
            }
        }
        progress(app, "完成", paths.len(), paths.len(), "");
        Ok(())
    })?;
    Ok(json!({
        "imported": imported,
        "duplicates": duplicates,
        "failed": failed,
        "snapshot": snapshot(state)
    }))
}

#[tauri::command]
pub fn fonts_import_fonts(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let Some(files) = rfd::FileDialog::new()
        .add_filter("字体文件", &["ttf", "otf", "ttc", "otc", "woff", "woff2"])
        .pick_files()
    else {
        return Ok(Value::Null);
    };
    if state.busy.swap(true, Ordering::SeqCst) {
        return Err("还有一个文件任务正在进行，请稍后。".into());
    }
    let result = import_paths_sync(&app, &state, &files);
    state.busy.store(false, Ordering::SeqCst);
    result
}

#[tauri::command]
pub fn fonts_import_folder(app: AppHandle, state: State<'_, AppState>) -> Result<Value, String> {
    let Some(dir) = rfd::FileDialog::new().pick_folder() else {
        return Ok(Value::Null);
    };
    if state.busy.swap(true, Ordering::SeqCst) {
        return Err("还有一个文件任务正在进行，请稍后。".into());
    }
    let mut paths = Vec::new();
    for entry in walkdir::WalkDir::new(&dir)
        .max_depth(12)
        .follow_links(false)
        .into_iter()
        .filter_map(|e| e.ok())
    {
        if entry.file_type().is_file() && util::is_font_ext(entry.path()) {
            paths.push(entry.path().to_path_buf());
        }
        if paths.len() >= 10_000 {
            break;
        }
    }
    let result = import_paths_sync(&app, &state, &paths);
    state.busy.store(false, Ordering::SeqCst);
    result
}

#[tauri::command]
pub fn fonts_import_paths(
    app: AppHandle,
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let arr = arg(&args, 0)
        .and_then(|v| v.as_array())
        .ok_or_else(|| "导入路径无效。".to_string())?;
    let paths: Vec<PathBuf> = arr
        .iter()
        .filter_map(|v| v.as_str().map(PathBuf::from))
        .collect();
    if paths.is_empty() || paths.len() > 10_000 {
        return Err("导入路径无效。".into());
    }
    if state.busy.swap(true, Ordering::SeqCst) {
        return Err("还有一个文件任务正在进行，请稍后。".into());
    }
    let result = import_paths_sync(&app, &state, &paths);
    state.busy.store(false, Ordering::SeqCst);
    result
}

#[tauri::command]
pub fn fonts_export_fonts(
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let ids = ids_arg(&args, 0)?;
    let Some(directory) = rfd::FileDialog::new().pick_folder() else {
        return Ok(Value::Null);
    };
    let result = state.with_library(|lib| {
        lib.validate(&lib.data.clone())?;
        lib.export_fonts(&ids, &directory)
    })?;
    let manifest = json!({
        "exportedAt": crate::core::model::now_iso(),
        "fonts": ids.iter().filter_map(|id| state.library.lock().ok().and_then(|g| g.as_ref().and_then(|l| l.get(id).map(|f| json!({
            "family": f.family, "license": f.license, "source": f.license_source,
            "note": f.license_note, "tags": f.tags
        }))))).collect::<Vec<_>>(),
        "result": { "exported": result.exported, "skipped": result.skipped }
    });
    let manifest_path = directory.join(format!(
        "QY Font-字体资料-{}.json",
        chrono::Local::now().timestamp_millis()
    ));
    let _ = std::fs::write(
        &manifest_path,
        serde_json::to_string_pretty(&manifest).unwrap_or_default(),
    );
    Ok(json!({
        "exported": result.exported,
        "skipped": result.skipped,
        "failed": result.failed.iter().map(|(file,error)| json!({"file":file,"error":error})).collect::<Vec<_>>(),
        "directory": directory.to_string_lossy()
    }))
}

#[tauri::command]
pub fn fonts_backup(state: State<'_, AppState>) -> Result<Value, String> {
    let Some(path) = rfd::FileDialog::new()
        .set_file_name(format!(
            "QY Font资料备份-{}.json",
            chrono::Local::now().format("%Y-%m-%d")
        ))
        .add_filter("QY Font 资料备份", &["json"])
        .save_file()
    else {
        return Ok(Value::Null);
    };
    let saved = state.with_library(|lib| {
        let mut value = serde_json::to_value(&lib.data).map_err(|e| e.to_string())?;
        if let Value::Object(map) = &mut value {
            map.insert("exportedAt".into(), json!(crate::core::model::now_iso()));
        }
        std::fs::write(
            &path,
            serde_json::to_string_pretty(&value).map_err(|e| e.to_string())?,
        )
        .map_err(|e| format!("写入备份失败：{e}"))?;
        Ok(path.to_string_lossy().to_string())
    })?;
    Ok(json!(saved))
}

#[tauri::command]
pub fn fonts_restore_backup(state: State<'_, AppState>) -> Result<Value, String> {
    let Some(path) = rfd::FileDialog::new()
        .add_filter("QY Font 资料备份", &["json"])
        .pick_file()
    else {
        return Ok(Value::Null);
    };
    if std::fs::metadata(&path)
        .map(|m| m.len() > 80 * 1024 * 1024)
        .unwrap_or(false)
    {
        return Err("备份过大，超过 80MB。".into());
    }
    let text = std::fs::read_to_string(&path).map_err(|e| format!("读取备份失败：{e}"))?;
    let incoming: Catalog = serde_json::from_str(&text)
        .map_err(|e| format!("不是有效的 QY Font 备份：{e}"))?;
    state.with_library(|lib| lib.validate(&incoming))?;
    let answer = rfd::MessageDialog::new()
        .set_level(rfd::MessageLevel::Info)
        .set_title("导入资料备份")
        .set_description(format!(
            "合并 {} 款字体的资料？\n\n同一字体的收藏、分类和授权会采用备份中的内容。字体文件不会复制或删除。",
            incoming.fonts.len()
        ))
        .set_buttons(rfd::MessageButtons::YesNo)
        .show();
    if answer != rfd::MessageDialogResult::Yes {
        return Ok(Value::Null);
    }
    let (added, total) = state.with_library(|lib| {
        lib.validate(&incoming)?;
        let mut next = lib.data.clone();
        for c in &incoming.collections {
            if !next.collections.iter().any(|x| x.id == c.id) {
                next.collections.push(c.clone());
            }
        }
        let mut added = 0usize;
        for f in &incoming.fonts {
            match next.fonts.iter().position(|x| x.id == f.id) {
                Some(i) => next.fonts[i] = f.clone(),
                None => {
                    next.fonts.push(f.clone());
                    added += 1;
                }
            }
        }
        lib.commit(next)?;
        Ok((added, incoming.fonts.len()))
    })?;
    Ok(json!({ "added": added, "total": total, "snapshot": snapshot(&state) }))
}

#[tauri::command]
pub fn fonts_remove(state: State<'_, AppState>, args: Vec<Value>) -> Result<Value, String> {
    let ids = ids_arg(&args, 0)?;
    let answer = rfd::MessageDialog::new()
        .set_level(rfd::MessageLevel::Warning)
        .set_title("移入 QY Font 回收站")
        .set_description(format!(
            "从字体库移除 {} 款字体？\n\n这不会删除硬盘文件，也不会卸载 Windows 已安装字体。可在“回收站”恢复。",
            ids.len()
        ))
        .set_buttons(rfd::MessageButtons::YesNo)
        .show();
    if answer != rfd::MessageDialogResult::Yes {
        return Ok(snapshot(&state));
    }
    state.with_library(|lib| lib.set_removed(&ids, true))?;
    Ok(snapshot(&state))
}

#[tauri::command]
pub fn fonts_restore(state: State<'_, AppState>, args: Vec<Value>) -> Result<Value, String> {
    let ids = ids_arg(&args, 0)?;
    state.with_library(|lib| lib.set_removed(&ids, false))?;
    Ok(snapshot(&state))
}

#[tauri::command]
pub fn fonts_recycle_files(
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let ids = ids_arg(&args, 0)?;
    let files = state.with_library(|lib| Ok(lib.managed_deletion_files(&ids)))?;
    if files.is_empty() {
        return Err("所选字体没有由 QY Font 保管的文件。".into());
    }
    let answer = rfd::MessageDialog::new()
        .set_level(rfd::MessageLevel::Warning)
        .set_title("删除 QY Font 保管的字体文件")
        .set_description(format!(
            "将 {} 个字体文件放入 Windows 回收站？\n\n只处理 QY Font 独立库中的导入文件，原始导入位置和系统字体不会改动。",
            files.len()
        ))
        .set_buttons(rfd::MessageButtons::YesNo)
        .show();
    if answer != rfd::MessageDialogResult::Yes {
        return Ok(Value::Null);
    }
    let mut deleted = Vec::new();
    let mut failed = Vec::new();
    for path in &files {
        let escaped = path.display().to_string().replace('\'', "''");
        let command = format!(
            "Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('{escaped}','OnlyErrorDialogs','SendToRecycleBin')"
        );
        let ok = util::hidden_command("powershell")
            .args([
                "-NoProfile",
                "-NonInteractive",
                "-ExecutionPolicy",
                "Bypass",
                "-Command",
                &command,
            ])
            .status()
            .map(|s| s.success())
            .unwrap_or(false);
        if ok {
            deleted.push(path.clone());
        } else {
            failed.push(path.to_string_lossy().to_string());
        }
    }
    state.with_library(|lib| lib.apply_recycled_files(&deleted))?;
    Ok(json!({
        "deleted": deleted.iter().map(|p| p.to_string_lossy()).collect::<Vec<_>>(),
        "failed": failed,
        "snapshot": snapshot(&state)
    }))
}

#[tauri::command]
pub fn fonts_reveal(state: State<'_, AppState>, args: Vec<Value>) -> Result<Value, String> {
    let id = str_arg(&args, 0)?;
    let index = arg(&args, 1).and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    let path = state.with_library(|lib| {
        lib.get(&id)
            .and_then(|f| f.files.get(index))
            .map(|f| f.path.clone())
            .ok_or_else(|| "字体文件不存在。".to_string())
    })?;
    util::hidden_command("explorer")
        .arg(format!("/select,{path}"))
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(json!(true))
}

#[tauri::command]
pub fn fonts_open_font(state: State<'_, AppState>, args: Vec<Value>) -> Result<Value, String> {
    let id = str_arg(&args, 0)?;
    let index = arg(&args, 1).and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    let path = state.with_library(|lib| {
        lib.get(&id)
            .and_then(|f| f.files.get(index))
            .map(|f| f.path.clone())
            .ok_or_else(|| "字体文件不存在。".to_string())
    })?;
    util::hidden_command("cmd")
        .args(["/C", "start", "", &path])
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(json!(true))
}

#[tauri::command]
pub fn fonts_data_folder(state: State<'_, AppState>) -> Result<Value, String> {
    util::hidden_command("explorer")
        .arg(state.root.as_os_str())
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(json!(true))
}

#[tauri::command]
pub fn fonts_system_fonts(state: State<'_, AppState>, args: Vec<Value>) -> Result<Value, String> {
    if let Some(id) = arg(&args, 0).and_then(|v| v.as_str()) {
        if let Ok(family) = state.with_library(|lib| {
            lib.get(id)
                .map(|font| font.family.clone())
                .ok_or_else(|| "没有找到这款字体。".to_string())
        }) {
            util::copy_text(&family);
        }
    }
    util::hidden_command("cmd")
        .args(["/C", "start", "", "ms-settings:fonts"])
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(json!(true))
}

#[tauri::command]
pub fn fonts_attachment(state: State<'_, AppState>, args: Vec<Value>) -> Result<Value, String> {
    let id = str_arg(&args, 0)?;
    let Some(src) = rfd::FileDialog::new()
        .add_filter("授权资料", &["pdf", "txt", "md", "png", "jpg", "jpeg", "webp"])
        .pick_file()
    else {
        return Ok(Value::Null);
    };
    if std::fs::metadata(&src)
        .map(|m| m.len() > 30 * 1024 * 1024)
        .unwrap_or(false)
    {
        return Err("附件超过 30MB。".into());
    }
    let destination = state.root.join("licenses").join(&id);
    std::fs::create_dir_all(&destination).map_err(|e| e.to_string())?;
    let file_name = src
        .file_name()
        .map(|n| n.to_string_lossy().to_string())
        .unwrap_or_else(|| "license".into());
    let target = destination.join(format!(
        "{}-{}",
        chrono::Local::now().timestamp_millis(),
        file_name
    ));
    std::fs::copy(&src, &target).map_err(|e| format!("保存附件失败：{e}"))?;
    let font = state.with_library(|lib| {
        let font = lib.get(&id).cloned().ok_or_else(|| "没有找到这款字体。".to_string())?;
        let note = format!("{}\n授权附件：{}", font.note, target.to_string_lossy());
        lib.update_fields(
            &id,
            Patch {
                note: Some(note),
                ..Default::default()
            },
        )?;
        lib.get(&id).cloned().ok_or_else(|| "没有找到这款字体。".to_string())
    })?;
    Ok(font_json(&font))
}

#[tauri::command]
pub fn fonts_settings(state: State<'_, AppState>, args: Vec<Value>) -> Result<Value, String> {
    let patch = arg(&args, 0)
        .and_then(|v| v.as_object())
        .ok_or_else(|| "设置格式错误。".to_string())?
        .clone();
    let settings = state.with_library(|lib| {
        let mut next = lib.data.clone();
        for (key, value) in &patch {
            match key.as_str() {
                "previewText" => {
                    next.settings.preview_text = value.as_str().unwrap_or("").to_string()
                }
                "fontSize" => {
                    next.settings.font_size = value.as_f64().unwrap_or(42.0) as f32
                }
                "previewMode" => {
                    next.settings.preview_mode = value.as_str().unwrap_or("light").to_string()
                }
                "view" => next.settings.view = value.as_str().unwrap_or("grid").to_string(),
                "autoScanOnLaunch" => {
                    next.settings.auto_scan_on_launch = value.as_bool()
                }
                "edgeDock" => {
                    next.settings
                        .extra
                        .insert("edgeDock".into(), value.clone());
                    if let Ok(mut dock) = state.dock.lock() {
                        dock.enabled = value.as_bool().unwrap_or(false);
                    }
                }
                "compareFonts" => {
                    next.settings
                        .extra
                        .insert("compareFonts".into(), value.clone());
                }
                "previewPreset" => {
                    next.settings
                        .extra
                        .insert("previewPreset".into(), value.clone());
                }
                other => {
                    next.settings
                        .extra
                        .insert(other.to_string(), value.clone());
                }
            }
        }
        lib.commit(next)?;
        Ok(settings_value(&lib.data.settings))
    })?;
    Ok(settings)
}

#[tauri::command]
pub async fn fonts_scan(app: AppHandle) -> Result<Value, String> {
    let state = app.state::<AppState>();
    let app_for_task = app.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app_for_task.state::<AppState>();
        run_scan(&app_for_task, &state)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn fonts_check_glyphs(
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let jobs = arg(&args, 0)
        .and_then(|v| v.as_array())
        .ok_or_else(|| "字符核对请求无效。".to_string())?;
    let sample = str_arg(&args, 1)?;
    if jobs.len() > 64 || sample.chars().count() > 500 {
        return Err("字符核对请求无效。".into());
    }
    let mut out = Vec::new();
    state.with_library(|lib| {
        for job in jobs {
            let id = job.get("id").and_then(|v| v.as_str()).unwrap_or("");
            let index = job.get("index").and_then(|v| v.as_u64()).unwrap_or(0) as usize;
            let Some(font) = lib.get(id) else {
                out.push(json!({ "status": "unknown", "missing": [], "error": "字体不存在" }));
                continue;
            };
            let Some(file) = font.files.get(index) else {
                out.push(json!({ "status": "unknown", "missing": [], "error": "字重不存在" }));
                continue;
            };
            let bytes = match std::fs::read(&file.path) {
                Ok(b) => b,
                Err(e) => {
                    out.push(json!({ "status": "unknown", "missing": [], "error": e.to_string() }));
                    continue;
                }
            };
            let face = match ttf_parser::Face::parse(&bytes, file.face) {
                Ok(f) => f,
                Err(e) => {
                    out.push(json!({ "status": "unknown", "missing": [], "error": format!("{e:?}") }));
                    continue;
                }
            };
            let cmap = face.tables().cmap;
            let mut missing = Vec::new();
            for ch in sample.chars() {
                if ch.is_whitespace() {
                    continue;
                }
                let covered = cmap
                    .map(|cm| {
                        cm.subtables
                            .into_iter()
                            .filter(|s| s.is_unicode())
                            .any(|s| s.glyph_index(ch as u32).is_some())
                    })
                    .unwrap_or(false);
                if !covered {
                    missing.push(ch.to_string());
                }
            }
            out.push(json!({
                "status": if missing.is_empty() { "complete" } else { "missing" },
                "missing": missing,
                "error": ""
            }));
        }
        Ok(())
    })?;
    Ok(Value::Array(out))
}

struct SvgPath(String);
impl ttf_parser::OutlineBuilder for SvgPath {
    fn move_to(&mut self, x: f32, y: f32) {
        self.0.push_str(&format!("M{x:.2} {y:.2} "));
    }
    fn line_to(&mut self, x: f32, y: f32) {
        self.0.push_str(&format!("L{x:.2} {y:.2} "));
    }
    fn quad_to(&mut self, x1: f32, y1: f32, x: f32, y: f32) {
        self.0.push_str(&format!("Q{x1:.2} {y1:.2} {x:.2} {y:.2} "));
    }
    fn curve_to(&mut self, x1: f32, y1: f32, x2: f32, y2: f32, x: f32, y: f32) {
        self.0.push_str(&format!(
            "C{x1:.2} {y1:.2} {x2:.2} {y2:.2} {x:.2} {y:.2} "
        ));
    }
    fn close(&mut self) {
        self.0.push_str("Z ");
    }
}

#[tauri::command]
pub fn fonts_outline(state: State<'_, AppState>, args: Vec<Value>) -> Result<Value, String> {
    let id = str_arg(&args, 0)?;
    let index = arg(&args, 1).and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    let sample = arg(&args, 2).and_then(|v| v.as_str()).unwrap_or("").chars().take(100).collect::<String>();
    let file = state.with_library(|lib| {
        lib.get(&id)
            .and_then(|f| f.files.get(index))
            .cloned()
            .ok_or_else(|| "字体样式不存在。".to_string())
    })?;
    let bytes = std::fs::read(&file.path).map_err(|e| e.to_string())?;
    let face = ttf_parser::Face::parse(&bytes, file.face).map_err(|e| format!("{e:?}"))?;
    let mut glyphs = Vec::new();
    let mut x = 0.0f32;
    let mut y = 0.0f32;
    for ch in sample.chars() {
        let Some(gid) = face.glyph_index(ch) else { continue };
        let mut path = SvgPath(String::new());
        if face.outline_glyph(gid, &mut path).is_some() {
            glyphs.push(json!({ "d": path.0, "x": x, "y": y }));
        }
        x += face.glyph_hor_advance(gid).unwrap_or(0) as f32;
    }
    Ok(json!({
        "glyphs": glyphs,
        "width": x.max(1.0),
        "ascent": face.ascender() as f32,
        "descent": face.descender() as f32
    }))
}
