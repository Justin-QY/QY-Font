//! 字体文件夹监听：递归扫描 + notify 文件事件 + 800ms 防抖 + 去重。
//!
//! 这一层只负责“找到哪些字体文件需要重新导入”，不直接修改 [`crate::core::library::Library`]。
//! 主程序在 UI 线程调用 [`FolderWatcher::poll`]，拿到路径后自行决定导入或提示错误。
use crate::core::util::{id_for, is_font_ext};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::mpsc::{self, Receiver, Sender, TryRecvError};
use std::time::{Duration, Instant};

/// 与 Electron 版一致，最多监听 12 个文件夹。
pub const MAX_FOLDERS: usize = 12;
/// 单次递归扫描最多返回的字体文件数量。
pub const MAX_SCAN_FILES: usize = 10_000;

/// 文件事件静默多久后认为一批修改结束。
const DEBOUNCE: Duration = Duration::from_millis(800);
/// 持续有事件时最多等待多久，避免一批文件一直不交付。
const MAX_DEBOUNCE: Duration = Duration::from_secs(3);
/// 监听失败后重试的间隔（例如网络盘暂时断开）。
const RETRY_INTERVAL: Duration = Duration::from_secs(30);

/// 一个被监听的字体文件夹。
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct WatchedFolder {
    pub id: String,
    pub path: PathBuf,
    pub enabled: bool,
}

#[derive(Debug)]
struct PendingPath {
    path: PathBuf,
    first_seen: Instant,
    last_seen: Instant,
}

/// 字体文件夹监听器。
///
/// 内部持有一个 notify watcher 和事件通道；事件先进入待定表，按路径去重，
/// 静默约 800ms 后再由 [`FolderWatcher::poll`] 交给主程序。
pub struct FolderWatcher {
    folders: Vec<WatchedFolder>,
    watcher: Option<RecommendedWatcher>,
    tx: Sender<Vec<PathBuf>>,
    rx: Receiver<Vec<PathBuf>>,
    watched: HashSet<String>,
    pending: HashMap<String, PendingPath>,
    last_retry: Instant,
    last_error: Option<String>,
}

impl FolderWatcher {
    /// 创建监听器。notify 后端会在第一次添加文件夹时惰性启动。
    pub fn new() -> Self {
        let (tx, rx) = mpsc::channel();
        Self {
            folders: Vec::new(),
            watcher: None,
            tx,
            rx,
            watched: HashSet::new(),
            pending: HashMap::new(),
            last_retry: Instant::now(),
            last_error: None,
        }
    }

    /// 添加一个字体文件夹。
    ///
    /// - 路径必须是可访问的目录；
    /// - 已监听同一路径时直接返回已有记录；
    /// - 去掉 Windows canonicalize 产生的 `\\?\` 前缀，便于界面展示和路径比较。
    pub fn add(&mut self, path: PathBuf) -> Result<WatchedFolder, String> {
        if !path.is_absolute() {
            return Err("请选择可访问的字体文件夹。".into());
        }
        let path = canonical_dir(&path)?;

        if let Some(existing) = self.folders.iter().find(|f| same_path(&f.path, &path)) {
            return Ok(existing.clone());
        }
        if self.folders.len() >= MAX_FOLDERS {
            return Err(format!("最多监听 {MAX_FOLDERS} 个字体文件夹。"));
        }

        let folder = WatchedFolder {
            id: id_for(&format!("watch:{}", path_key(&path))),
            path,
            enabled: true,
        };
        self.ensure_watcher()?;
        self.start_watch(&folder)?;
        self.folders.push(folder.clone());
        self.last_error = None;
        Ok(folder)
    }

    /// 移除监听。已收录的字体记录不受影响。
    pub fn remove(&mut self, id: &str) {
        let Some(index) = self.folders.iter().position(|f| f.id == id) else {
            return;
        };
        let folder = self.folders.remove(index);
        self.stop_watch(&folder);
        self.drop_pending_under(&folder.path);
    }

    /// 暂停或继续监听某个文件夹。
    ///
    /// 启用时如果文件夹暂时不可访问，会保留启用状态，并在后续 poll 中定期重试。
    pub fn set_enabled(&mut self, id: &str, enabled: bool) {
        let Some(index) = self.folders.iter().position(|f| f.id == id) else {
            return;
        };
        if self.folders[index].enabled == enabled {
            return;
        }

        let folder = self.folders[index].clone();
        if enabled {
            self.folders[index].enabled = true;
            match self.start_watch(&folder) {
                Ok(()) => self.last_error = None,
                Err(err) => self.last_error = Some(err),
            }
        } else {
            self.folders[index].enabled = false;
            self.stop_watch(&folder);
            self.drop_pending_under(&folder.path);
        }
    }

    /// 当前监听列表（保持添加顺序）。
    pub fn list(&self) -> Vec<WatchedFolder> {
        self.folders.clone()
    }

    /// 最近一次监听错误。主程序可用于界面提示。
    pub fn last_error(&self) -> Option<&str> {
        self.last_error.as_deref()
    }

    /// 递归查找字体文件：ttf/otf/ttc/otc/woff/woff2，最多 [`MAX_SCAN_FILES`] 个。
    ///
    /// 该函数只读文件系统，不访问字体库；用于“添加监听后立即收录”或“立即收录”按钮。
    pub fn scan_folder(path: &Path) -> Vec<PathBuf> {
        let mut files = Vec::new();
        let mut seen = HashSet::new();
        for entry in walkdir::WalkDir::new(path)
            .follow_links(false)
            .into_iter()
            .filter_map(|entry| entry.ok())
        {
            if !entry.file_type().is_file() || !is_font_ext(entry.path()) {
                continue;
            }
            let key = path_key(entry.path());
            if !seen.insert(key) {
                continue;
            }
            files.push(entry.path().to_path_buf());
            if files.len() >= MAX_SCAN_FILES {
                break;
            }
        }
        files.sort();
        files
    }

    /// 取出已经完成防抖的字体路径。
    ///
    /// 主程序应在 UI 循环中定期调用；没有到时间的事件会留在内部，下一轮继续检查。
    /// 返回的路径保证在同一个批次内不重复，且仍然位于当前启用的监听文件夹中。
    pub fn poll(&mut self) -> Vec<PathBuf> {
        self.retry_missing_watches();
        self.drain_events();
        self.flush_pending()
    }

    fn ensure_watcher(&mut self) -> Result<(), String> {
        if self.watcher.is_some() {
            return Ok(());
        }
        let tx = self.tx.clone();
        let watcher = notify::recommended_watcher(move |result: notify::Result<Event>| {
            let Ok(event) = result else {
                return;
            };
            if matches!(event.kind, EventKind::Access(_) | EventKind::Remove(_)) {
                return;
            }
            let paths: Vec<PathBuf> = event
                .paths
                .into_iter()
                .filter(|path| is_font_ext(path))
                .collect();
            if !paths.is_empty() {
                let _ = tx.send(paths);
            }
        })
        .map_err(|err| format!("无法启动字体文件夹监听：{err}"))?;
        self.watcher = Some(watcher);
        Ok(())
    }

    fn start_watch(&mut self, folder: &WatchedFolder) -> Result<(), String> {
        self.ensure_watcher()?;
        if !folder.path.is_dir() {
            return Err(format!(
                "文件夹「{}」未连接或无法读取。",
                folder.path.display()
            ));
        }
        let watcher = self
            .watcher
            .as_mut()
            .ok_or_else(|| "字体文件夹监听尚未启动。".to_string())?;
        watcher
            .watch(&folder.path, RecursiveMode::Recursive)
            .map_err(|err| format!("无法监听文件夹「{}」：{err}", folder.path.display()))?;
        self.watched.insert(folder.id.clone());
        Ok(())
    }

    fn stop_watch(&mut self, folder: &WatchedFolder) {
        if let Some(watcher) = self.watcher.as_mut() {
            let _ = watcher.unwatch(&folder.path);
        }
        self.watched.remove(&folder.id);
    }

    fn retry_missing_watches(&mut self) {
        if self.last_retry.elapsed() < RETRY_INTERVAL {
            return;
        }
        self.last_retry = Instant::now();
        let missing: Vec<WatchedFolder> = self
            .folders
            .iter()
            .filter(|folder| folder.enabled && !self.watched.contains(&folder.id))
            .cloned()
            .collect();
        for folder in missing {
            if let Err(err) = self.start_watch(&folder) {
                self.last_error = Some(err);
            }
        }
    }

    fn drain_events(&mut self) {
        loop {
            match self.rx.try_recv() {
                Ok(paths) => {
                    for path in paths {
                        self.enqueue(path);
                    }
                }
                Err(TryRecvError::Empty | TryRecvError::Disconnected) => break,
            }
        }
    }

    fn enqueue(&mut self, path: PathBuf) {
        if !path.is_file() || !is_font_ext(&path) || !self.is_in_enabled_folder(&path) {
            return;
        }
        let key = path_key(&path);
        let now = Instant::now();
        match self.pending.get_mut(&key) {
            Some(item) => {
                item.path = path;
                item.last_seen = now;
            }
            None => {
                self.pending.insert(
                    key,
                    PendingPath {
                        path,
                        first_seen: now,
                        last_seen: now,
                    },
                );
            }
        }
    }

    fn flush_pending(&mut self) -> Vec<PathBuf> {
        if self.pending.is_empty() {
            return Vec::new();
        }
        let now = Instant::now();
        let mut ready = Vec::new();
        let mut keep = HashMap::new();
        for (key, item) in std::mem::take(&mut self.pending) {
            let quiet = now.saturating_duration_since(item.last_seen) >= DEBOUNCE;
            let overdue = now.saturating_duration_since(item.first_seen) >= MAX_DEBOUNCE;
            if quiet || overdue {
                ready.push(item.path);
            } else {
                keep.insert(key, item);
            }
        }
        self.pending = keep;

        let mut out = Vec::new();
        let mut seen = HashSet::new();
        for path in ready {
            if !path.is_file() || !is_font_ext(&path) || !self.is_in_enabled_folder(&path) {
                continue;
            }
            if seen.insert(path_key(&path)) {
                out.push(path);
            }
        }
        out.sort();
        out
    }

    fn is_in_enabled_folder(&self, path: &Path) -> bool {
        self.folders
            .iter()
            .any(|folder| folder.enabled && path_under(path, &folder.path))
    }

    fn drop_pending_under(&mut self, root: &Path) {
        self.pending
            .retain(|_, item| !path_under(&item.path, root));
    }
}

impl Default for FolderWatcher {
    fn default() -> Self {
        Self::new()
    }
}

fn canonical_dir(path: &Path) -> Result<PathBuf, String> {
    let metadata =
        std::fs::metadata(path).map_err(|_| "请选择可访问的字体文件夹。".to_string())?;
    if !metadata.is_dir() {
        return Err("请选择可访问的字体文件夹。".into());
    }
    let canonical = path
        .canonicalize()
        .map_err(|_| "请选择可访问的字体文件夹。".to_string())?;
    let canonical = strip_verbatim(canonical);
    if canonical.parent().is_none() {
        return Err("请选择具体的字体文件夹，不能监听整个磁盘。".into());
    }
    Ok(canonical)
}

/// 去掉 Windows canonicalize 返回的 `\\?\` 前缀，UNC 路径还原为 `\\server\share`。
fn strip_verbatim(path: PathBuf) -> PathBuf {
    let text = path.to_string_lossy().into_owned();
    let Some(rest) = text.strip_prefix(r"\\?\") else {
        return path;
    };
    if let Some(unc) = rest.strip_prefix(r"UNC\") {
        return PathBuf::from(format!(r"\\{unc}"));
    }
    if rest.as_bytes().get(1) == Some(&b':') {
        return PathBuf::from(rest);
    }
    path
}

/// 用于比较和去重的路径键：Windows 下统一分隔符并忽略大小写。
fn path_key(path: &Path) -> String {
    let text = path.to_string_lossy();
    if cfg!(windows) {
        text.replace('/', "\\").to_lowercase()
    } else {
        text.into_owned()
    }
}

fn same_path(left: &Path, right: &Path) -> bool {
    path_key(left) == path_key(right)
}

fn path_under(path: &Path, root: &Path) -> bool {
    let path = path_key(path);
    let mut root = path_key(root);
    if path == root {
        return true;
    }
    let separator = if cfg!(windows) { '\\' } else { '/' };
    if !root.ends_with(separator) {
        root.push(separator);
    }
    path.starts_with(&root)
}
