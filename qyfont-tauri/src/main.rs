// QY Font · Tauri 2 外壳
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod commands_ext;
mod core;
mod state;

use state::AppState;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use tauri::{Emitter, Manager, WindowEvent};

fn data_root() -> PathBuf {
    if let Ok(dir) = std::env::var("QYFONT_DATA_DIR") {
        if !dir.trim().is_empty() {
            return PathBuf::from(dir);
        }
    }
    if let Ok(local) = std::env::var("LOCALAPPDATA") {
        return PathBuf::from(local).join("QYFont");
    }
    PathBuf::from("QYFont")
}

fn font_response(request: &tauri::http::Request<Vec<u8>>, app: &tauri::AppHandle) -> tauri::http::Response<Vec<u8>> {
    use std::sync::atomic::Ordering as O;
    let state = app.state::<AppState>();
    let uri = request.uri();
    let host = uri.host().unwrap_or("");
    let path = uri.path().trim_start_matches('/');
    let parts: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
    let (id, index) = if !host.is_empty() && host != "localhost" {
        (host.to_string(), parts.first().and_then(|s| s.parse::<usize>().ok()).unwrap_or(0))
    } else if parts.len() >= 2 {
        (parts[0].to_string(), parts[1].parse::<usize>().unwrap_or(0))
    } else {
        (parts.first().unwrap_or(&"").to_string(), 0)
    };
    let _ = O::Relaxed;
    let file = state.library.lock().ok().and_then(|guard| {
        guard.as_ref().and_then(|lib| {
            lib.get(&id)
                .and_then(|font| font.files.get(index))
                .map(|f| (f.path.clone(), f.face))
        })
    });
    let Some((path, _face)) = file else {
        return tauri::http::Response::builder()
            .status(404)
            .body(b"font not found".to_vec())
            .unwrap();
    };
    let mime = if path.to_ascii_lowercase().ends_with(".otf") {
        "font/otf"
    } else if path.to_ascii_lowercase().ends_with(".woff2") {
        "font/woff2"
    } else if path.to_ascii_lowercase().ends_with(".woff") {
        "font/woff"
    } else {
        "font/ttf"
    };
    match std::fs::read(&path) {
        Ok(bytes) => tauri::http::Response::builder()
            .status(200)
            .header("Content-Type", mime)
            .header("Access-Control-Allow-Origin", "*")
            .header("Cache-Control", "max-age=600")
            .body(bytes)
            .unwrap(),
        Err(_) => tauri::http::Response::builder()
            .status(404)
            .body(b"font file missing".to_vec())
            .unwrap(),
    }
}

fn market_response(request: &tauri::http::Request<Vec<u8>>, app: &tauri::AppHandle) -> tauri::http::Response<Vec<u8>> {
    let state = app.state::<AppState>();
    let uri = request.uri();
    let host = uri.host().unwrap_or("");
    let path = uri.path().trim_start_matches('/');
    let id = if !host.is_empty() && host != "localhost" {
        host.to_string()
    } else {
        path.to_string()
    };
    let file = state.market.lock().ok().and_then(|guard| {
        guard.as_ref().and_then(|catalog| {
            catalog
                .items
                .iter()
                .find(|item| item.id == id)
                .and_then(|item| crate::core::market::cache_path(item, &state.root.join("market")).ok())
        })
    });
    let Some(file) = file else {
        return tauri::http::Response::builder()
            .status(404)
            .body(b"market font not found".to_vec())
            .unwrap();
    };
    let mime = if file.to_string_lossy().to_ascii_lowercase().ends_with(".otf") {
        "font/otf"
    } else {
        "font/ttf"
    };
    match std::fs::read(&file) {
        Ok(bytes) => tauri::http::Response::builder()
            .status(200)
            .header("Content-Type", mime)
            .header("Access-Control-Allow-Origin", "*")
            .header("Cache-Control", "max-age=600")
            .body(bytes)
            .unwrap(),
        Err(_) => tauri::http::Response::builder()
            .status(404)
            .body(b"market font file missing".to_vec())
            .unwrap(),
    }
}

fn main() {
    #[cfg(windows)]
    if !crate::core::win::ensure_single_instance() {
        return;
    }
    let root = data_root();
    let state = AppState::new(root.clone());
    let builder = tauri::Builder::default()
        .manage(state)
        .register_uri_scheme_protocol("qyfont", |ctx, request| {
            font_response(&request, ctx.app_handle())
        })
        .register_uri_scheme_protocol("qyfont-market", |ctx, request| {
            market_response(&request, ctx.app_handle())
        })
        .setup(move |app| {
            let state = app.state::<AppState>();
            state
                .open_library()
                .map_err(|error| -> Box<dyn std::error::Error> { error.into() })?;
            let _ = state.with_library(|lib| {
                crate::core::seed::seed_if_empty(lib).map(|_| ())
            });
            // 恢复已保存的监听文件夹（兼容旧的字符串数组和新的 {id,path,enabled} 数组）
            let folders: Vec<(String, bool)> = state
                .library
                .lock()
                .ok()
                .and_then(|guard| {
                    guard.as_ref().and_then(|lib| {
                        lib.data
                            .settings
                            .extra
                            .get("watchedFolders")
                            .and_then(|value| value.as_array())
                            .map(|arr| {
                                arr.iter()
                                    .filter_map(|item| {
                                        if let Some(path) = item.as_str() {
                                            Some((path.to_string(), true))
                                        } else {
                                            let path = item
                                                .get("path")
                                                .and_then(|v| v.as_str())?
                                                .to_string();
                                            let enabled = item
                                                .get("enabled")
                                                .and_then(|v| v.as_bool())
                                                .unwrap_or(true);
                                            Some((path, enabled))
                                        }
                                    })
                                    .collect()
                            })
                    })
                })
                .unwrap_or_default();
            let mut scan_paths: Vec<PathBuf> = Vec::new();
            for (path, enabled) in folders {
                if let Ok(mut watcher) = state.watch.lock() {
                    if let Ok(folder) = watcher.add(PathBuf::from(path)) {
                        if !enabled {
                            watcher.set_enabled(&folder.id, false);
                        } else {
                            scan_paths.extend(crate::core::watch::FolderWatcher::scan_folder(
                                &folder.path,
                            ));
                        }
                    }
                }
            }
            if !scan_paths.is_empty() {
                let _ = state.with_library(|lib| {
                    lib.import_font_references(&scan_paths, "watched");
                    Ok(())
                });
            }
            let icon = tauri::image::Image::from_bytes(include_bytes!("../ui/icon.png"))
                .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            let window = tauri::WebviewWindowBuilder::new(
                app,
                "main",
                tauri::WebviewUrl::App("index.html".into()),
            )
            .title("QY Font · 我的本地字体库")
            .inner_size(1500.0, 980.0)
            .min_inner_size(1024.0, 700.0)
            .resizable(true)
            .center()
            .icon(icon)
            .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?
            .build()
            .map_err(|e| -> Box<dyn std::error::Error> { e.into() })?;
            let handle = app.handle().clone();
            let close_window = window.clone();
            window.on_window_event(move |event| {
                if let WindowEvent::CloseRequested { api, .. } = event {
                    let state = handle.state::<AppState>();
                    if state.quitting.load(Ordering::SeqCst) {
                        return;
                    }
                    api.prevent_close();
                    if let Ok(mut dock) = state.dock.lock() {
                        if dock.collapsed {
                            dock.collapsed = false;
                            dock.side = None;
                            dock.interaction = false;
                            dock.outside_since = None;
                            dock.guard_until = std::time::Instant::now()
                                + std::time::Duration::from_millis(900);
                            let _ = close_window.set_decorations(true);
                            let _ = close_window.set_resizable(true);
                            let _ = close_window.set_always_on_top(false);
                            if let Some((w, h)) = dock.restore_size {
                                let _ = close_window
                                    .set_size(tauri::PhysicalSize::new(w as u32, h as u32));
                            }
                            if let Some((x, y)) = dock.restore_pos {
                                let _ = close_window.set_position(
                                    tauri::PhysicalPosition::new(x as i32, y as i32),
                                );
                            }
                        }
                    }
                    state.close_prompt.store(true, Ordering::SeqCst);
                    let _ = handle.emit("fonts:closeRequested", ());
                }
            });
            commands_ext::start_background(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::fonts_boot,
            commands::fonts_update,
            commands::fonts_batch,
            commands::fonts_create_collection,
            commands::fonts_assign_collection,
            commands::fonts_create_collection_for_fonts,
            commands::fonts_rename_collection,
            commands::fonts_delete_collection,
            commands::fonts_import_fonts,
            commands::fonts_import_folder,
            commands::fonts_import_paths,
            commands::fonts_export_fonts,
            commands::fonts_backup,
            commands::fonts_restore_backup,
            commands::fonts_remove,
            commands::fonts_restore,
            commands::fonts_recycle_files,
            commands::fonts_reveal,
            commands::fonts_open_font,
            commands::fonts_data_folder,
            commands::fonts_system_fonts,
            commands::fonts_attachment,
            commands::fonts_settings,
            commands::fonts_scan,
            commands::fonts_check_glyphs,
            commands::fonts_outline,
            commands_ext::fonts_market_list,
            commands_ext::fonts_market_install,
            commands_ext::fonts_market_refresh,
            commands_ext::fonts_market_homepage,
            commands_ext::fonts_watch_folders,
            commands_ext::fonts_photoshop_status,
            commands_ext::fonts_photoshop_apply,
            commands_ext::fonts_illustrator_status,
            commands_ext::fonts_illustrator_apply,
            commands_ext::fonts_dock,
            commands_ext::fonts_dock_interaction,
            commands_ext::fonts_path_for_file,
            commands_ext::fonts_close_window,
            commands_ext::fonts_close_window_state
        ]);
    let _ = builder.run(tauri::generate_context!());
}
