//! 少量 Windows 原生调用：窗口矩形、显示器工作区、鼠标位置。
#![cfg(windows)]

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct Point {
    pub x: i32,
    pub y: i32,
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
pub struct Rect {
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
}

#[repr(C)]
#[derive(Clone, Copy, Default)]
struct MonitorInfo {
    cb_size: u32,
    rc_monitor: Rect,
    rc_work: Rect,
    flags: u32,
}

extern "system" {
    fn GetCursorPos(point: *mut Point) -> i32;
    fn GetWindowRect(hwnd: isize, rect: *mut Rect) -> i32;
    fn MonitorFromWindow(hwnd: isize, flags: u32) -> isize;
    fn GetMonitorInfoW(monitor: isize, info: *mut MonitorInfo) -> i32;
    fn GetCurrentThread() -> isize;
    fn SetThreadPriority(thread: isize, priority: i32) -> i32;
    fn EnumWindows(callback: extern "system" fn(isize, isize) -> i32, lparam: isize) -> i32;
    fn GetWindowTextW(hwnd: isize, buffer: *mut u16, max: i32) -> i32;
    fn IsWindowVisible(hwnd: isize) -> i32;
    fn ShowWindow(hwnd: isize, command: i32) -> i32;
    fn SetForegroundWindow(hwnd: isize) -> i32;
    fn CreateMutexW(attributes: *const std::ffi::c_void, initial_owner: i32, name: *const u16) -> isize;
    fn GetLastError() -> u32;
}

/// 单实例守卫：首个实例返回 `true`；已有实例时激活它的窗口并返回 `false`。
pub fn ensure_single_instance() -> bool {
    static HANDLE: std::sync::OnceLock<isize> = std::sync::OnceLock::new();
    let name: Vec<u16> = "Local\\QYFontTauriSingleInstance\0".encode_utf16().collect();
    let handle = unsafe { CreateMutexW(std::ptr::null(), 1, name.as_ptr()) };
    let already = handle != 0 && unsafe { GetLastError() } == 183; // ERROR_ALREADY_EXISTS
    let _ = HANDLE.set(handle);
    if already {
        for _ in 0..10 {
            if activate_window("QY Font") {
                break;
            }
            std::thread::sleep(std::time::Duration::from_millis(150));
        }
        return false;
    }
    true
}

static ACTIVATE_NEEDLE: std::sync::Mutex<Option<String>> = std::sync::Mutex::new(None);
static ACTIVATE_FOUND: std::sync::atomic::AtomicIsize =
    std::sync::atomic::AtomicIsize::new(0);

extern "system" fn activate_callback(hwnd: isize, _lparam: isize) -> i32 {
    if unsafe { IsWindowVisible(hwnd) } == 0 {
        return 1;
    }
    let mut buffer = [0u16; 512];
    let len = unsafe { GetWindowTextW(hwnd, buffer.as_mut_ptr(), buffer.len() as i32) };
    if len <= 0 {
        return 1;
    }
    let title = String::from_utf16_lossy(&buffer[..len as usize]).to_lowercase();
    let matched = ACTIVATE_NEEDLE
        .lock()
        .ok()
        .and_then(|needle| needle.as_ref().map(|n| title.contains(&n.to_lowercase())))
        .unwrap_or(false);
    if matched {
        unsafe {
            ShowWindow(hwnd, 9); // SW_RESTORE
            SetForegroundWindow(hwnd);
        }
        ACTIVATE_FOUND.store(hwnd, std::sync::atomic::Ordering::SeqCst);
        return 0;
    }
    1
}

/// 把标题包含 `needle` 的可见窗口切到前台（用于换字后返回 PS / AI）。
pub fn activate_window(needle: &str) -> bool {
    if let Ok(mut guard) = ACTIVATE_NEEDLE.lock() {
        *guard = Some(needle.to_string());
    }
    ACTIVATE_FOUND.store(0, std::sync::atomic::Ordering::SeqCst);
    unsafe {
        EnumWindows(activate_callback, 0);
    }
    if let Ok(mut guard) = ACTIVATE_NEEDLE.lock() {
        *guard = None;
    }
    ACTIVATE_FOUND.load(std::sync::atomic::Ordering::SeqCst) != 0
}

/// 把当前线程降到低于普通优先级，扫描和预览不抢占界面。
pub fn lower_current_thread() {
    unsafe {
        SetThreadPriority(GetCurrentThread(), -1);
    }
}

const MONITOR_DEFAULTTONEAREST: u32 = 2;

pub fn cursor_pos() -> Option<Point> {
    let mut p = Point::default();
    let ok = unsafe { GetCursorPos(&mut p) };
    (ok != 0).then_some(p)
}

pub fn window_rect(hwnd: isize) -> Option<Rect> {
    let mut r = Rect::default();
    let ok = unsafe { GetWindowRect(hwnd, &mut r) };
    (ok != 0).then_some(r)
}

/// 当前窗口所在显示器的工作区（已扣除任务栏）。
pub fn work_area(hwnd: isize) -> Option<Rect> {
    let monitor = unsafe { MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST) };
    if monitor == 0 {
        return None;
    }
    let mut info = MonitorInfo {
        cb_size: std::mem::size_of::<MonitorInfo>() as u32,
        ..Default::default()
    };
    let ok = unsafe { GetMonitorInfoW(monitor, &mut info) };
    (ok != 0).then_some(info.rc_work)
}
