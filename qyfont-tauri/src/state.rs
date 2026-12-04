//! Tauri 命令共享状态与快照序列化。
use crate::core::library::Library;
use crate::core::market::MarketCatalog;
use crate::core::model::{FontEntry, Settings};
use crate::core::watch::FolderWatcher;
use serde_json::{json, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

pub struct AppState {
    pub library: Mutex<Option<Library>>,
    pub root: PathBuf,
    pub watch: Mutex<FolderWatcher>,
    pub market: Mutex<Option<MarketCatalog>>,
    pub scanning: AtomicBool,
    pub busy: AtomicBool,
    pub quitting: AtomicBool,
    pub close_prompt: AtomicBool,
    pub auto_scan_started: AtomicBool,
    pub dock: Mutex<DockInfo>,
}

#[derive(Clone, Debug)]
pub struct DockInfo {
    pub enabled: bool,
    pub side: Option<String>,
    pub collapsed: bool,
    pub restore_pos: Option<(f64, f64)>,
    pub restore_size: Option<(f64, f64)>,
    pub outside_since: Option<std::time::Instant>,
    pub guard_until: std::time::Instant,
    /// 界面里有模态框或正在输入时，暂时不自动收起。
    pub interaction: bool,
}

impl Default for DockInfo {
    fn default() -> Self {
        DockInfo {
            enabled: false,
            side: None,
            collapsed: false,
            restore_pos: None,
            restore_size: None,
            outside_since: None,
            guard_until: std::time::Instant::now(),
            interaction: false,
        }
    }
}

impl AppState {
    pub fn new(root: PathBuf) -> Self {
        let watch = FolderWatcher::new();
        AppState {
            library: Mutex::new(None),
            root,
            watch: Mutex::new(watch),
            market: Mutex::new(None),
            scanning: AtomicBool::new(false),
            busy: AtomicBool::new(false),
            quitting: AtomicBool::new(false),
            close_prompt: AtomicBool::new(false),
            auto_scan_started: AtomicBool::new(false),
            dock: Mutex::new(DockInfo::default()),
        }
    }

    pub fn open_library(&self) -> Result<(), String> {
        let lib = Library::open(&self.root)?;
        let mut guard = self.library.lock().map_err(|_| "资料库锁不可用")?;
        let edge = lib
            .data
            .settings
            .extra
            .get("edgeDock")
            .and_then(|v| v.as_bool())
            .unwrap_or(false);
        if let Ok(mut dock) = self.dock.lock() {
            dock.enabled = edge;
        }
        *guard = Some(lib);
        Ok(())
    }

    pub fn with_library<T>(
        &self,
        f: impl FnOnce(&mut Library) -> Result<T, String>,
    ) -> Result<T, String> {
        let mut guard = self.library.lock().map_err(|_| "资料库锁不可用")?;
        let lib = guard
            .as_mut()
            .ok_or_else(|| "字体资料库未能打开，请检查数据目录。".to_string())?;
        f(lib)
    }

    pub fn busy_guard(&self) -> Result<(), String> {
        if self.busy.swap(true, Ordering::SeqCst) {
            return Err("还有一个文件任务正在进行，请稍后。".into());
        }
        Ok(())
    }

    pub fn busy_release(&self) {
        self.busy.store(false, Ordering::SeqCst);
    }
}

pub fn settings_value(settings: &Settings) -> Value {
    let mut value = serde_json::to_value(settings).unwrap_or_else(|_| json!({}));
    if let Value::Object(map) = &mut value {
        if map.get("edgeDock").is_none() {
            map.insert("edgeDock".into(), json!(false));
        }
        if map.get("autoScanOnLaunch").is_none() {
            map.insert("autoScanOnLaunch".into(), json!(false));
        }
        if map.get("compareFonts").is_none() {
            map.insert("compareFonts".into(), json!([]));
        }
        if map.get("previewPreset").is_none() {
            map.insert("previewPreset".into(), json!("jiang-2026"));
        }
    }
    value
}

pub fn snapshot(state: &AppState) -> Value {
    let guard = match state.library.lock() {
        Ok(g) => g,
        Err(_) => return json!({ "fonts": [], "trash": [], "collections": [], "settings": {}, "scanning": false, "busy": false, "watchedFolders": [], "autoScanOnLaunch": false, "dock": { "enabled": false, "side": null, "collapsed": false }, "root": state.root, "warning": "资料库锁不可用", "version": "2.0.0" }),
    };
    let Some(lib) = guard.as_ref() else {
        return json!({
            "fonts": [], "trash": [], "collections": [],
            "settings": {}, "scanning": false, "busy": false,
            "watchedFolders": [], "autoScanOnLaunch": false,
            "dock": { "enabled": false, "side": null, "collapsed": false },
            "root": state.root, "warning": "字体资料库未能打开",
            "version": "2.0.0"
        });
    };
    let fonts: Vec<&FontEntry> = lib.active().collect();
    let trash: Vec<&FontEntry> = lib.trashed().collect();
    let mut settings = settings_value(&lib.data.settings);
    if let Value::Object(map) = &mut settings {
        map.insert(
            "autoScanOnLaunch".into(),
            json!(lib.data.settings.auto_scan_on_launch.unwrap_or(false)),
        );
        map.insert(
            "edgeDock".into(),
            json!(state.dock.lock().map(|d| d.enabled).unwrap_or(false)),
        );
    }
    let watched: Vec<Value> = state
        .watch
        .lock()
        .map(|w| {
            w.list()
                .into_iter()
                .map(|f| {
                    json!({
                        "id": f.id,
                        "path": f.path.to_string_lossy(),
                        "enabled": f.enabled,
                        "status": if f.enabled { "ready" } else { "paused" },
                        "error": Value::Null
                    })
                })
                .collect()
        })
        .unwrap_or_default();
    let dock = state.dock.lock().map(|d| d.clone()).unwrap_or_default();
    json!({
        "fonts": fonts,
        "trash": trash,
        "collections": lib.data.collections,
        "settings": settings,
        "scanning": state.scanning.load(Ordering::SeqCst),
        "busy": state.busy.load(Ordering::SeqCst),
        "watchedFolders": watched,
        "autoScanOnLaunch": lib.data.settings.auto_scan_on_launch.unwrap_or(false),
        "dock": { "enabled": dock.enabled, "side": dock.side, "collapsed": dock.collapsed },
        "root": lib.root.to_string_lossy(),
        "warning": lib.warning,
        "version": "2.0.0"
    })
}

pub fn simple_snapshot_error(state: &AppState) -> Value {
    json!({
        "fonts": [], "trash": [], "collections": [],
        "settings": {}, "scanning": false, "busy": false,
        "watchedFolders": [], "autoScanOnLaunch": false,
        "dock": { "enabled": false, "side": null, "collapsed": false },
        "root": state.root, "warning": "字体资料库未能打开",
        "version": "2.0.0"
    })
}
