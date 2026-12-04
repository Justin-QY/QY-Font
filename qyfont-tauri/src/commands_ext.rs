//! 市场、监听、Adobe、贴边收起与窗口命令。
use crate::commands::run_scan;
use crate::state::{snapshot, AppState};
use crate::core::{adobe, market, util, watch};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::atomic::Ordering;
use tauri::{AppHandle, Emitter, Manager, State, Window};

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
    let arr = arg(args, index)
        .and_then(|v| v.as_array())
        .ok_or_else(|| "字体选择无效。".to_string())?;
    let ids: Vec<String> = arr
        .iter()
        .filter_map(|v| v.as_str().map(|s| s.to_string()))
        .collect();
    if ids.is_empty() || ids.len() != arr.len() {
        return Err("字体选择无效。".into());
    }
    Ok(ids)
}

fn market_cache_dir(state: &AppState) -> std::path::PathBuf {
    // 与 Electron 版保持一致：下载缓存和刷新后的 catalog-google.json 都放在
    // `%LOCALAPPDATA%\QYFont\market`，这样旧版已下载的字体会被识别。
    state.root.join("market")
}

/// 记录一次监听文件夹收录结果，供界面判断是否需要刷新字体缓存。
fn record_watch_scan(state: &AppState, checked: usize, added: usize) {
    let report = json!({
        "at": crate::core::model::now_iso(),
        "checked": checked,
        "parsed": checked,
        "failed": 0,
        "duplicateFiles": 0,
        "added": added,
        "failures": []
    });
    let _ = state.with_library(|lib| {
        let mut next = lib.data.clone();
        next.settings.extra.insert("lastWatchScan".into(), report);
        lib.commit(next)
    });
}

/// 把当前监听文件夹写回 catalog.json，重启后可以恢复。
fn persist_watch_folders(state: &AppState) {
    let list = state.watch.lock().map(|w| w.list()).unwrap_or_default();
    let arr: Vec<Value> = list
        .iter()
        .map(|folder| {
            json!({
                "id": folder.id,
                "path": folder.path.to_string_lossy(),
                "enabled": folder.enabled
            })
        })
        .collect();
    let _ = state.with_library(|lib| {
        let mut next = lib.data.clone();
        next.settings
            .extra
            .insert("watchedFolders".into(), Value::Array(arr));
        lib.commit(next)
    });
}

fn ensure_market(state: &AppState) -> Result<market::MarketCatalog, String> {
    if let Ok(guard) = state.market.lock() {
        if let Some(catalog) = guard.as_ref() {
            return Ok(catalog.clone());
        }
    }
    let google_cache = state.root.join("market").join("catalog-google.json");
    let catalog = market::load_with_cache(&market_dir(state), Some(&google_cache));
    if let Ok(mut guard) = state.market.lock() {
        *guard = catalog.as_ref().ok().cloned();
    }
    catalog
}

fn market_dir(state: &AppState) -> std::path::PathBuf {
    let mut candidates = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("market"));
            candidates.push(dir.join("app").join("market"));
        }
    }
    candidates.push(
        std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("assets")
            .join("market"),
    );
    candidates.push(state.root.join("market"));
    candidates
        .into_iter()
        .find(|p| p.is_dir())
        .unwrap_or_else(|| std::path::PathBuf::from("market"))
}

fn installed_matches(lib: &crate::core::library::Library, item: &market::MarketItem) -> Option<String> {
    lib.active()
        .find(|f| {
            f.family == item.family
                || f.family == item.name
                || f.aliases
                    .split(['，', ','])
                    .any(|a| a.trim() == item.name || a.trim() == item.family)
        })
        .map(|f| f.family.clone())
}

fn market_payload(state: &AppState) -> Result<Value, String> {
    let catalog = ensure_market(state)?;
    let cache = market_cache_dir(state);
    let library = state.library.lock().map_err(|_| "资料库锁不可用")?;
    let lib = library
        .as_ref()
        .ok_or_else(|| "字体资料库未能打开。".to_string())?;
    let items: Vec<Value> = catalog
        .items
        .iter()
        .map(|item| {
            let file = market::cache_path(item, &cache).ok();
            let downloaded = file
                .as_ref()
                .map(|p| {
                    p.is_file()
                        && (item.size == 0
                            || std::fs::metadata(p).map(|m| m.len()).unwrap_or(0) == item.size)
                })
                .unwrap_or(false);
            let installed = installed_matches(lib, item);
            json!({
                "id": item.id,
                "name": item.name,
                "family": item.family,
                "aliases": item.aliases,
                "publisher": item.publisher,
                "description": item.description,
                "category": item.category,
                "tags": item.tags,
                "license": item.license,
                "licenseUrl": item.license_url,
                "homepage": item.homepage,
                "file": item.file,
                "size": item.size,
                "downloaded": downloaded,
                "installed": installed.is_some(),
                "installedFamily": installed.unwrap_or_default(),
                "source": item.source,
                "sourceId": item.source_id,
                "script": item.script,
                "sample": item.sample
            })
        })
        .collect();
    let sources: Vec<Value> = catalog
        .sources
        .iter()
        .map(|source| {
            let count = catalog
                .items
                .iter()
                .filter(|item| item.source_id == source.id)
                .count();
            json!({
                "id": source.id,
                "label": if source.source.is_empty() { &source.label } else { &source.source },
                "count": count,
                "updatedAt": source.updated_at,
                "error": source.error
            })
        })
        .collect();
    Ok(json!({ "items": items, "sources": sources, "error": "" }))
}

#[tauri::command]
pub fn fonts_market_list(state: State<'_, AppState>) -> Result<Value, String> {
    market_payload(&state)
}

#[tauri::command]
pub async fn fonts_market_install(
    app: AppHandle,
    args: Vec<Value>,
) -> Result<Value, String> {
    let id = str_arg(&args, 0)?;
    let result = tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        if state.busy.swap(true, Ordering::SeqCst) {
            return Err("还有一个文件任务正在进行，请稍后。".to_string());
        }
        let task = (|| -> Result<Value, String> {
            let catalog = ensure_market(&state)?;
            let item = catalog
                .items
                .iter()
                .find(|item| item.id == id)
                .cloned()
                .ok_or_else(|| "没有找到这款字体。".to_string())?;
            let script = state.root.join("native").join("font-install.ps1");
            if let Some(parent) = script.parent() {
                std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
            }
            std::fs::write(&script, include_str!("../assets/font-install.ps1"))
                .map_err(|e| format!("无法准备安装脚本：{e}"))?;
            let cache = market_cache_dir(&state);
            std::fs::create_dir_all(&cache).map_err(|e| e.to_string())?;
            let progress_id = item.id.clone();
            let progress_app = app.clone();
            let installed = market::install(&item, &cache, &script, move |stage, received, total| {
                let _ = progress_app.emit(
                    "fonts:marketProgress",
                    json!({
                        "id": progress_id,
                        "stage": stage,
                        "received": received,
                        "total": total
                    }),
                );
            })?;
            let installed_values: Vec<Value> = installed
                .faces
                .iter()
                .map(|face| {
                    json!({
                        "family": face.family,
                        "style": face.style,
                        "path": face.destination,
                        "registryName": face.registry_name
                    })
                })
                .collect();
            let _ = state.with_library(|lib| {
                let mut paths: Vec<PathBuf> = installed
                    .faces
                    .iter()
                    .map(|face| PathBuf::from(&face.destination))
                    .filter(|path| path.is_file())
                    .collect();
                if paths.is_empty() {
                    paths.push(Path::new(&installed.path).to_path_buf());
                }
                for path in paths {
                    let _ = lib.import_font_reference(&path, "market");
                }
                Ok(())
            });
            let snap = snapshot(&state);
            let _ = app.emit(
                "fonts:libraryChanged",
                json!({ "snapshot": snap, "kind": "market", "result": { "checked": installed.faces.len(), "added": installed.faces.len(), "failed": 0 } }),
            );
            Ok(json!({
                "installed": installed_values,
                "snapshot": snap
            }))
        })();
        state.busy.store(false, Ordering::SeqCst);
        task
    })
    .await
    .map_err(|e| e.to_string())?;
    result
}

#[tauri::command]
pub async fn fonts_market_refresh(app: AppHandle) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        if state.busy.swap(true, Ordering::SeqCst) {
            return Err("还有一个文件任务正在进行，请稍后。".to_string());
        }
        let cache = state.root.join("market").join("catalog-google.json");
        let emitter = app.clone();
        let report = market::refresh_google(&cache, move |message| {
            let _ = emitter.emit(
                "fonts:marketCatalogProgress",
                json!({ "stage": "catalog", "message": message }),
            );
        });
        state.busy.store(false, Ordering::SeqCst);
        let report = report?;
        if let Ok(mut guard) = state.market.lock() {
            *guard = None;
        }
        let payload = market_payload(&state)?;
        let total = payload
            .get("items")
            .and_then(|v| v.as_array())
            .map(|a| a.len())
            .unwrap_or(0);
        let _ = app.emit(
            "fonts:marketCatalogProgress",
            json!({ "stage": "done", "message": format!("目录已更新，共 {total} 款字体") }),
        );
        Ok(json!({
            "market": payload,
            "total": total,
            "count": report.count,
            "treeSha": report.tree_sha,
            "updatedAt": report.updated_at
        }))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn fonts_market_homepage(state: State<'_, AppState>, args: Vec<Value>) -> Result<Value, String> {
    let id = str_arg(&args, 0)?;
    let catalog = ensure_market(&state)?;
    let item = catalog
        .items
        .iter()
        .find(|item| item.id == id)
        .ok_or_else(|| "没有找到这款字体。".to_string())?;
    if item.homepage.trim().is_empty() {
        return Err("这款字体没有官网地址。".into());
    }
    util::hidden_command("cmd")
        .args(["/C", "start", "", &item.homepage])
        .spawn()
        .map_err(|e| e.to_string())?;
    Ok(json!(true))
}

#[tauri::command]
pub fn fonts_watch_folders(
    app: AppHandle,
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let action = str_arg(&args, 0)?;
    let id = arg(&args, 1)
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());
    let enabled = arg(&args, 2).and_then(|v| v.as_bool());
    match action.as_str() {
        "add" => {
            let Some(dir) = rfd::FileDialog::new().pick_folder() else {
                return Ok(Value::Null);
            };
            let target = dir.canonicalize().unwrap_or_else(|_| dir.clone());
            let root = state.root.canonicalize().unwrap_or_else(|_| state.root.clone());
            let target_key = target.to_string_lossy().to_ascii_lowercase();
            let root_key = root.to_string_lossy().to_ascii_lowercase();
            if target.parent().is_none()
                || target_key.starts_with(&format!("{root_key}\\"))
                || root_key.starts_with(&format!("{target_key}\\"))
                || target_key == root_key
            {
                return Err("请选择具体的字体文件夹，不能监听整盘或 QY Font 数据目录。".into());
            }
            let folder = state
                .watch
                .lock()
                .map_err(|_| "监听锁不可用")?
                .add(dir.clone())?;
            persist_watch_folders(&state);
            let paths = watch::FolderWatcher::scan_folder(&folder.path);
            let added = state.with_library(|lib| Ok(lib.import_font_references(&paths, "watched")))?;
            record_watch_scan(&state, paths.len(), added);
            let _ = app.emit(
                "fonts:libraryChanged",
                json!({ "snapshot": snapshot(&state), "kind": "watch", "result": { "checked": paths.len(), "added": added, "failed": 0 } }),
            );
            Ok(json!({ "snapshot": snapshot(&state), "result": { "deferred": false } }))
        }
        "remove" => {
            if let Some(id) = id {
                state
                    .watch
                    .lock()
                    .map_err(|_| "监听锁不可用")?
                    .remove(&id);
            }
            persist_watch_folders(&state);
            Ok(json!({ "snapshot": snapshot(&state) }))
        }
        "toggle" => {
            if let Some(id) = id {
                state
                    .watch
                    .lock()
                    .map_err(|_| "监听锁不可用")?
                    .set_enabled(&id, enabled.unwrap_or(false));
            }
            persist_watch_folders(&state);
            Ok(json!({ "snapshot": snapshot(&state) }))
        }
        "scan" => {
            let paths: Vec<std::path::PathBuf> = state
                .watch
                .lock()
                .map(|w| {
                    w.list()
                        .into_iter()
                        .filter(|f| f.enabled)
                        .flat_map(|f| watch::FolderWatcher::scan_folder(&f.path))
                        .collect()
                })
                .unwrap_or_default();
            let added = state.with_library(|lib| Ok(lib.import_font_references(&paths, "watched")))?;
            record_watch_scan(&state, paths.len(), added);
            let _ = app.emit(
                "fonts:libraryChanged",
                json!({ "snapshot": snapshot(&state), "kind": "watch", "result": { "checked": paths.len(), "added": added, "failed": 0 } }),
            );
            Ok(json!({ "snapshot": snapshot(&state), "result": { "deferred": false } }))
        }
        _ => Err("未知监听文件夹操作。".into()),
    }
}

fn adobe_status_value(app: adobe::AdobeApp, status: &adobe::AdobeStatus) -> Value {
    json!({
        "connected": status.connected,
        "canApply": status.can_apply,
        "message": status.message,
        "code": status.code,
        "version": status.version,
        "running": status.running,
        "documentName": status.document,
        "targetLabel": status.target_label,
        "layerName": if app == adobe::AdobeApp::Photoshop { status.target_label.clone() } else { String::new() },
        "itemName": if app == adobe::AdobeApp::Illustrator { status.target_label.clone() } else { String::new() },
        "documentId": status.document_id,
        "layerId": if app == adobe::AdobeApp::Photoshop { status.target_id.clone() } else { String::new() },
        "itemId": if app == adobe::AdobeApp::Illustrator { status.target_id.clone() } else { String::new() }
    })
}

fn activate_adobe(app: adobe::AdobeApp) {
    let needle = match app {
        adobe::AdobeApp::Photoshop => "Photoshop",
        adobe::AdobeApp::Illustrator => "Illustrator",
    };
    for _ in 0..4 {
        if crate::core::win::activate_window(needle) {
            return;
        }
        std::thread::sleep(std::time::Duration::from_millis(150));
    }
}

fn adobe_offline(app: adobe::AdobeApp, message: String) -> Value {
    json!({
        "connected": false,
        "canApply": false,
        "message": message,
        "code": "not-running",
        "version": "",
        "running": false,
        "documentName": "",
        "targetLabel": "",
        "layerName": "",
        "itemName": "",
        "documentId": "",
        "layerId": "",
        "itemId": ""
    })
}

fn adobe_status(app: adobe::AdobeApp, options: Option<&Value>) -> Result<Value, String> {
    if options
        .and_then(|o| o.get("launch"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
    {
        let _ = adobe::launch(app);
        std::thread::sleep(std::time::Duration::from_millis(800));
    }
    let launched = options
        .and_then(|o| o.get("launch"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    match adobe::status(app) {
        Ok(status) => {
            if launched {
                activate_adobe(app);
            }
            Ok(adobe_status_value(app, &status))
        }
        Err(error) => Ok(adobe_offline(
            app,
            format!(
                "{}未启动或暂时无法连接。请打开{}后重新检测。\n{error}",
                app.label(),
                app.label()
            ),
        )),
    }
}

#[tauri::command]
pub fn fonts_photoshop_status(args: Vec<Value>) -> Result<Value, String> {
    adobe_status(adobe::AdobeApp::Photoshop, arg(&args, 0))
}

#[tauri::command]
pub fn fonts_illustrator_status(args: Vec<Value>) -> Result<Value, String> {
    adobe_status(adobe::AdobeApp::Illustrator, arg(&args, 0))
}

fn adobe_apply(
    state: &AppState,
    app: adobe::AdobeApp,
    args: &[Value],
) -> Result<Value, String> {
    let id = str_arg(args, 0)?;
    let index = arg(args, 1).and_then(|v| v.as_u64()).unwrap_or(0) as usize;
    let target = arg(args, 2)
        .and_then(|v| v.as_object())
        .ok_or_else(|| "请先连接 Adobe 并选择文字对象。".to_string())?
        .clone();
    let postscript = state.with_library(|lib| {
        lib.get(&id)
            .and_then(|f| f.files.get(index))
            .map(|f| f.postscript.clone())
            .ok_or_else(|| "字体样式不存在。".to_string())
    })?;
    if postscript.is_empty() {
        return Err("这个字重缺少 PostScript 字体标识，请换一个字重。".into());
    }
    let target_js = serde_json::to_string(&Value::Object(target)).map_err(|e| e.to_string())?;
    let return_focus = arg(args, 2)
        .and_then(|v| v.get("returnFocus"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    adobe::apply(app, &postscript, &target_js, return_focus)?;
    let status = adobe::status(app)?;
    if return_focus {
        activate_adobe(app);
    }
    let mut value = adobe_status_value(app, &status);
    if let Value::Object(map) = &mut value {
        map.insert("changed".into(), json!(true));
    }
    Ok(value)
}

#[tauri::command]
pub fn fonts_photoshop_apply(
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    adobe_apply(&state, adobe::AdobeApp::Photoshop, &args)
}

#[tauri::command]
pub fn fonts_illustrator_apply(
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    adobe_apply(&state, adobe::AdobeApp::Illustrator, &args)
}

#[cfg(windows)]
fn float_window(window: &Window, state: &AppState) -> Result<Value, String> {
    let (pos, size) = {
        let mut dock = state.dock.lock().map_err(|_| "贴边状态不可用")?;
        dock.side = None;
        dock.collapsed = false;
        dock.outside_since = None;
        dock.interaction = false;
        dock.guard_until = std::time::Instant::now() + std::time::Duration::from_millis(700);
        (dock.restore_pos, dock.restore_size)
    };
    let _ = window.set_decorations(true);
    let _ = window.set_resizable(true);
    let _ = window.set_always_on_top(false);
    if let Some((w, h)) = size {
        let _ = window.set_size(tauri::PhysicalSize::new(w as u32, h as u32));
    }
    if let Some((x, y)) = pos {
        let _ = window.set_position(tauri::PhysicalPosition::new(x as i32, y as i32));
    }
    let value = dock_state_json(state);
    let _ = window.emit("fonts:dockState", value.clone());
    Ok(value)
}

fn dock_state_json(state: &AppState) -> Value {
    let dock = state.dock.lock().map(|d| d.clone()).unwrap_or_default();
    json!({ "enabled": dock.enabled, "side": dock.side, "collapsed": dock.collapsed })
}

#[tauri::command]
pub fn fonts_dock(
    window: Window,
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let mode = str_arg(&args, 0)?;
    match mode.as_str() {
        "collapse" => {
            #[cfg(windows)]
            {
                let scale = window.scale_factor().unwrap_or(1.0);
                let position = window.outer_position().map_err(|e| e.to_string())?;
                let size = window.outer_size().map_err(|e| e.to_string())?;
                let inner = window.inner_size().map_err(|e| e.to_string())?;
                let hwnd = window.hwnd().map_err(|e| e.to_string())?.0 as isize;
                let work = crate::core::win::work_area(hwnd)
                    .ok_or("无法读取显示器工作区。".to_string())?;
                let left_gap = (position.x - work.left).unsigned_abs();
                let right_gap = ((position.x + size.width as i32) - work.right).unsigned_abs();
                let side = if left_gap <= right_gap { "left" } else { "right" };
                {
                    let mut dock = state.dock.lock().map_err(|_| "贴边状态不可用")?;
                    if !dock.collapsed {
                        dock.restore_pos = Some((position.x as f64, position.y as f64));
                        dock.restore_size = Some((inner.width as f64, inner.height as f64));
                    }
                    dock.enabled = true;
                    dock.side = Some(side.to_string());
                    dock.collapsed = true;
                    dock.outside_since = None;
                    dock.guard_until = std::time::Instant::now()
                        + std::time::Duration::from_millis(900);
                }
                let handle_w = (36.0 * scale) as i32;
                let handle_h = (116.0 * scale) as i32;
                let x = if side == "left" {
                    work.left
                } else {
                    work.right - handle_w
                };
                let y = (position.y + (72.0 * scale) as i32)
                    .clamp(work.top, work.bottom - handle_h);
                let _ = window.set_decorations(false);
                let _ = window.set_resizable(false);
                let _ = window.set_always_on_top(true);
                let _ = window.set_size(tauri::PhysicalSize::new(
                    handle_w as u32,
                    handle_h as u32,
                ));
                let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
                let value = dock_state_json(&state);
                let _ = window.emit("fonts:dockState", value.clone());
                return Ok(value);
            }
            #[cfg(not(windows))]
            {
                let _ = window;
                return Ok(dock_state_json(&state));
            }
        }
        "float" => {
            #[cfg(windows)]
            {
                return float_window(&window, &state);
            }
            #[cfg(not(windows))]
            {
                let _ = window;
                return Ok(dock_state_json(&state));
            }
        }
        "state" => Ok(dock_state_json(&state)),
        _ => Err("未知窗口操作。".into()),
    }
}

#[tauri::command]
pub fn fonts_dock_interaction(state: State<'_, AppState>, active: bool) {
    if let Ok(mut dock) = state.dock.lock() {
        dock.interaction = active;
    }
}

#[tauri::command]
pub fn fonts_path_for_file(
    _name: String,
    _size: f64,
    _last_modified: f64,
) -> Result<String, String> {
    Ok(String::new())
}

#[tauri::command]
pub fn fonts_close_window(
    window: Window,
    state: State<'_, AppState>,
    args: Vec<Value>,
) -> Result<Value, String> {
    let action = str_arg(&args, 0)?;
    match action.as_str() {
        "minimize" => {
            #[cfg(windows)]
            {
                let _ = float_window(&window, &state);
            }
            let _ = window.minimize();
        }
        "quit" => {
            state.quitting.store(true, Ordering::SeqCst);
            let app = window.app_handle().clone();
            app.exit(0);
        }
        "cancel" => {
            state.close_prompt.store(false, Ordering::SeqCst);
        }
        _ => return Err("关闭选项无效。".into()),
    }
    Ok(json!(true))
}

#[tauri::command]
pub fn fonts_close_window_state(state: State<'_, AppState>) -> Result<Value, String> {
    Ok(json!(state.close_prompt.load(Ordering::SeqCst)))
}

/// 启动后的自动扫描、监听轮询。
#[cfg(windows)]
fn collapse_snap(
    window: &tauri::WebviewWindow,
    state: &AppState,
    side: &str,
    position: tauri::PhysicalPosition<i32>,
    size: tauri::PhysicalSize<u32>,
    inner: tauri::PhysicalSize<u32>,
    work: crate::core::win::Rect,
) -> Value {
    let scale = window.scale_factor().unwrap_or(1.0);
    let handle_w = (36.0 * scale) as i32;
    let handle_h = (116.0 * scale) as i32;
    let x = if side == "left" {
        work.left
    } else {
        work.right - handle_w
    };
    let y = (position.y + (72.0 * scale) as i32)
        .clamp(work.top, work.bottom - handle_h);
    if let Ok(mut dock) = state.dock.lock() {
        if !dock.collapsed {
            dock.restore_pos = Some((x as f64, position.y as f64));
            dock.restore_size = Some((inner.width as f64, inner.height as f64));
        }
        dock.enabled = true;
        dock.side = Some(side.to_string());
        dock.collapsed = true;
        dock.outside_since = None;
        dock.guard_until = std::time::Instant::now() + std::time::Duration::from_millis(900);
    }
    let _ = window.set_decorations(false);
    let _ = window.set_resizable(false);
    let _ = window.set_always_on_top(true);
    let _ = window.set_size(tauri::PhysicalSize::new(
        handle_w as u32,
        handle_h as u32,
    ));
    let _ = window.set_position(tauri::PhysicalPosition::new(x, y));
    let value = dock_state_json(state);
    let _ = window.emit("fonts:dockState", value.clone());
    let _ = size;
    value
}

fn start_dock_watcher(app: AppHandle) {
    #[cfg(windows)]
    {
        std::thread::spawn(move || {
            crate::core::win::lower_current_thread();
            loop {
                std::thread::sleep(std::time::Duration::from_millis(300));
                let state = app.state::<AppState>();
                let Some(window) = app.get_webview_window("main") else {
                    continue;
                };
                let (enabled, collapsed, side, guard, interaction) = state
                    .dock
                    .lock()
                    .map(|d| {
                        (
                            d.enabled,
                            d.collapsed,
                            d.side.clone(),
                            d.guard_until,
                            d.interaction,
                        )
                    })
                    .unwrap_or((false, false, None, std::time::Instant::now(), false));
                if collapsed {
                    // 折叠标签上悬停即展开；不依赖 WebView 的 mouseenter。
                    let Ok(position) = window.outer_position() else {
                        continue;
                    };
                    let Ok(size) = window.outer_size() else {
                        continue;
                    };
                    let Some(cursor) = crate::core::win::cursor_pos() else {
                        continue;
                    };
                    let inside = cursor.x >= position.x
                        && cursor.x < position.x + size.width as i32
                        && cursor.y >= position.y
                        && cursor.y < position.y + size.height as i32;
                    if inside {
                        let (pos, restore_size) = state
                            .dock
                            .lock()
                            .map(|mut d| {
                                d.collapsed = false;
                                d.side = None;
                                d.outside_since = None;
                                d.guard_until = std::time::Instant::now()
                                    + std::time::Duration::from_millis(700);
                                (d.restore_pos, d.restore_size)
                            })
                            .unwrap_or((None, None));
                        let _ = window.set_decorations(true);
                        let _ = window.set_resizable(true);
                        let _ = window.set_always_on_top(false);
                        if let Some((w, h)) = restore_size {
                            let _ = window.set_size(tauri::PhysicalSize::new(
                                w as u32, h as u32,
                            ));
                        }
                        if let Some((x, y)) = pos {
                            let _ = window.set_position(tauri::PhysicalPosition::new(
                                x as i32, y as i32,
                            ));
                        }
                        let _ = window.emit("fonts:dockState", dock_state_json(&state));
                    }
                    continue;
                }
                if !enabled {
                    continue;
                }
                if state.quitting.load(Ordering::SeqCst)
                    || state.close_prompt.load(Ordering::SeqCst)
                    || state.busy.load(Ordering::SeqCst)
                    || interaction
                {
                    if let Ok(mut dock) = state.dock.lock() {
                        dock.outside_since = None;
                    }
                    continue;
                }
                let Ok(hwnd) = window.hwnd() else { continue };
                let (Ok(position), Ok(size), Ok(inner)) = (
                    window.outer_position(),
                    window.outer_size(),
                    window.inner_size(),
                ) else {
                    continue;
                };
                let Some(work) = crate::core::win::work_area(hwnd.0 as isize) else {
                    continue;
                };
                let left_gap = (position.x - work.left).abs();
                let right_gap = ((position.x + size.width as i32) - work.right).abs();
                let near = left_gap <= 14 || right_gap <= 14;
                if side.is_none() {
                    if near {
                        let side = if left_gap <= right_gap { "left" } else { "right" };
                        let x = if side == "left" {
                            work.left
                        } else {
                            work.right - size.width as i32
                        };
                        if let Ok(mut dock) = state.dock.lock() {
                            dock.side = Some(side.to_string());
                            dock.restore_pos = Some((x as f64, position.y as f64));
                            dock.restore_size =
                                Some((inner.width as f64, inner.height as f64));
                            dock.guard_until = std::time::Instant::now()
                                + std::time::Duration::from_millis(900);
                            dock.outside_since = None;
                        }
                        let _ = window
                            .set_position(tauri::PhysicalPosition::new(x, position.y));
                        let _ = window.emit(
                            "fonts:dockState",
                            json!({ "enabled": true, "side": side, "collapsed": false }),
                        );
                    }
                    continue;
                }
                let side = side.unwrap_or_else(|| "left".into());
                if !near {
                    if let Ok(mut dock) = state.dock.lock() {
                        dock.side = None;
                        dock.outside_since = None;
                    }
                    continue;
                }
                let inside = crate::core::win::cursor_pos()
                    .map(|cursor| {
                        cursor.x >= position.x
                            && cursor.x < position.x + size.width as i32
                            && cursor.y >= position.y
                            && cursor.y < position.y + size.height as i32
                    })
                    .unwrap_or(true);
                let now = std::time::Instant::now();
                if inside || now < guard {
                    if let Ok(mut dock) = state.dock.lock() {
                        dock.outside_since = None;
                    }
                    continue;
                }
                let should_collapse = {
                    let mut dock = match state.dock.lock() {
                        Ok(d) => d,
                        Err(_) => continue,
                    };
                    match dock.outside_since {
                        Some(since) => since.elapsed() > std::time::Duration::from_millis(900),
                        None => {
                            dock.outside_since = Some(now);
                            false
                        }
                    }
                };
                if should_collapse {
                    let _ = collapse_snap(
                        &window, &state, &side, position, size, inner, work,
                    );
                }
            }
        });
    }
    #[cfg(not(windows))]
    let _ = app;
}

pub fn start_background(app: AppHandle) {
    start_dock_watcher(app.clone());
    let app_watch = app.clone();
    std::thread::spawn(move || {
        crate::core::win::lower_current_thread();
        loop {
            std::thread::sleep(std::time::Duration::from_millis(900));
            let state = app_watch.state::<AppState>();
            let paths = state.watch.lock().map(|mut w| w.poll()).unwrap_or_default();
            if paths.is_empty() {
                continue;
            }
            let added = state
                .with_library(|lib| Ok(lib.import_font_references(&paths, "watched")))
                .unwrap_or(0);
            record_watch_scan(&state, paths.len(), added);
            if added > 0 {
                let _ = app_watch.emit(
                    "fonts:libraryChanged",
                    json!({
                        "snapshot": snapshot(&state),
                        "kind": "watch",
                        "result": { "checked": paths.len(), "added": added, "failed": 0 }
                    }),
                );
            }
        }
    });
}
