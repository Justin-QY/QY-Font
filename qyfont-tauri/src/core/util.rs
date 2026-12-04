use sha2::{Digest, Sha256};

pub fn text(value: &str, max: usize) -> String {
    value
        .chars()
        .filter(|c| {
            let n = *c as u32;
            !(n <= 0x08 || n == 0x0b || n == 0x0c || (0x0e..=0x1f).contains(&n))
        })
        .take(max)
        .collect()
}

pub fn id_for(value: &str) -> String {
    let key = value.normalize_lower();
    let hash = Sha256::digest(key.as_bytes());
    let mut s = String::with_capacity(64);
    for b in hash.iter() {
        s.push_str(&format!("{b:02x}"));
    }
    s[..24].to_string()
}

trait Normalize {
    fn normalize_lower(&self) -> String;
}
impl Normalize for str {
    fn normalize_lower(&self) -> String {
        // Rust 标准库没有 NFC 归一化；常见中英文与字体名不受影响。
        self.to_lowercase()
    }
}

pub fn now_iso() -> String {
    chrono::Local::now().format("%Y-%m-%dT%H:%M:%S%.3f").to_string()
}

/// 启动子进程时隐藏控制台窗口，避免 GUI 程序双击运行时闪出终端。
pub fn hidden_command(program: &str) -> std::process::Command {
    let mut command = std::process::Command::new(program);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        command.creation_flags(0x0800_0000);
    }
    command
}

pub fn is_font_ext(path: &std::path::Path) -> bool {
    matches!(
        path.extension()
            .and_then(|e| e.to_str())
            .map(|e| e.to_ascii_lowercase())
            .as_deref(),
        Some("ttf" | "otf" | "ttc" | "otc" | "woff" | "woff2")
    )
}

/// 把文本写入 Windows 剪贴板（通过系统自带 clip.exe，不额外引入依赖）。
pub fn copy_text(value: &str) -> bool {
    use std::io::Write;
    use std::process::Stdio;
    let Ok(mut child) = hidden_command("clip.exe")
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
    else {
        return false;
    };
    if let Some(mut stdin) = child.stdin.take() {
        if stdin.write_all(value.as_bytes()).is_err() {
            return false;
        }
    }
    child.wait().map(|status| status.success()).unwrap_or(false)
}
